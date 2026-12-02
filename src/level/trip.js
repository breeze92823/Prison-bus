import { Euler, Object3D, PointLight, Quaternion, SpotLight, Vector3 } from 'three'
import { CONDITION, FINALE, FUEL, HAZARDS, HEADLIGHTS, NG_LEVEL, PHYSICS, STREAM, TRIP, WORKSHOP } from '../config.js'
import { inputState } from '../input.js'
import { carryPlayer, player, script, setKillFloor } from '../player.js'
import { setEngineDrive } from '../audio.js'
import { addCash } from '../economy.js'
import { hasUpgrade, upgrade } from './upgrades.js'
import { run } from './runstats.js'
import { clock } from '../clock.js'
import { RAPIER, alpha, onLateTick, world } from '../physics.js'
import { onShift, origin, resetOrigin, shiftOrigin } from '../origin.js'
import { centerX, groundY, lotDrivable, onSideRoad, roadEnd, rockAt } from './routepath.js'
import { BUS } from '../lobby/bus.js'
import { DOOR_SOLID, FUEL_CAP, SEATS, SOLIDS } from './ridebus.js'
import { createFuel } from './fuel.js'
import { createGroundPatch } from './groundpatch.js'

// The ride to prison, after the repair. The trip's phase:
//   off      the wreck is still in the yard (repair not finished)
//   parked   the repaired bus waits in the yard, door open: walk in (no steps,
//            the floor is one step up), wander the cabin, hold E at any seat (prompt())
//   trip     the order was accepted: the door is shut and the bus is on the road
//   arrived  at the prison gate: reward, then deps.onArrive() takes the player home
// Independently, the player is either on foot or in a seat (`spot`, pinned through
// player.js `script.pin`, drawn seated by the animator). Taking the driver's seat
// of the parked bus brings up the ACCEPT / DECLINE order card (`ordering`); on the
// road the driver's seat drives (W/S or the stick: throttle/brake, A/D: steer,
// Space / JUMP: horn; first person from the driver's seat, mouse / right-thumb drag
// looks round and eases back to the road at speed). Any seat can be left and taken
// again at any time, even on the move: with nobody at the wheel the bus brakes to
// a stop, and walking riders are carried along by the moving cabin. (Multiplayer
// later: one driver, everyone else sits or walks.)
// The bus is moved here (not by Rapier's solver): the cabin colliders (ridebus.js
// SOLIDS) are moved to the bus pose every physics tick,
// after the player has stepped (physics.js onLateTick), and carryPlayer() moves the
// player (and their view) with it, so the render interpolation stays in step.
//   deps: { sfx, hud, sensitivity(), timeScale(), onArrive(), onExit(spot), onWarp(busZ) }
// Scene coords are O + bus - origin (floating origin, origin.js); `bus` stays in
// route space. recenter() shifts the origin by whole chunks once the bus is past
// STREAM.shiftAt; reset() puts it back to 0.
const O = WORKSHOP.origin
const D = TRIP.drive
const G = TRIP.gate
const F = WORKSHOP.fence
const GR = WORKSHOP.garage
// Body sample points (along, across) in metres: hood tip to tail, both sides.
const HW = BUS.W / 2
const NOSE = BUS.hood.z1 + 0.3 // bumper, ahead of the bus origin
const SAMPLES = []
for (const a of [NOSE, 9, 5, 0, -5, -9, BUS.z0 - 0.3]) for (const s of [-HW - 0.05, HW + 0.05]) SAMPLES.push([a, s])
// Wheel contact points (the road's slope sets pitch and roll).
const AXLE_F = BUS.wheel.front
const AXLE_R = BUS.wheel.rear
const TRACK = BUS.wheel.x
const LOOK = TRIP.look

const damp = (k, dt) => 1 - Math.exp(-k * dt)
const MAX_STEP = 1 / 30 // s, longest single driving step
const AUTO_LOOK = 60 // m, dev autopilot aim point ahead of the bus

// Is a body point (workshop-local) somewhere the bus may be?
function pointOk(px, pz) {
  // Near the fence line only the gate opening lets the bus through.
  if (Math.abs(pz - G.z) < 3 && Math.abs(px - G.x) > G.halfWidth - 0.2) return false
  if (pz <= G.z) {
    if (px < F.minX + 0.5 || px > F.maxX - 0.5 || pz < F.minZ + 0.5) return false
    // Inside the garage: the bay corridor, short of the racks at the back.
    const front = GR.z + GR.d / 2
    if (pz < front + 0.3) return Math.abs(px - GR.bayX) < GR.bayW / 2 - 0.35 && pz > GR.z - GR.d / 2 + 3
    return true
  }
  if (pz > roadBlockZ) return false // the depot tutorial's washed-out road (tutorial.js)
  // A rockslide blocks its lane (routepath.js rockAt): steer round it.
  return (Math.abs(px - centerX(pz)) < TRIP.rail - 0.35 || lotDrivable(px, pz) || onSideRoad(px, pz)) && pz < roadEnd - 1 && !rockAt(px, pz)
}
// Route z the bus may not pass (a tutorial road task not done yet), or Infinity.
let roadBlockZ = Infinity
let tutorialBlockZ = Infinity
let hazardBlockZ = Infinity

export function createTrip(workshop, ride, deps) {
  const { sfx } = deps
  const toast = (text, kind) => deps.hud?.toast(text, kind) // the HUD is created after the trip
  const bus = { x: 0, z: 0, h: 0, y: 0, pitch: 0, roll: 0, grade: 0, speed: 0, steer: 0, angle: 0 }
  const busQ = new Quaternion() // heading, then pitch, then roll (the model's rotation)
  const busE = new Euler(0, 0, 0, 'YXZ')
  // Pose at the last two ticks (route space) and this frame's blend of them.
  const prevP = new Vector3()
  const prevQ = new Quaternion()
  const currP = new Vector3()
  const currQ = new Quaternion()
  const viewP = new Vector3()
  const viewQ = new Quaternion()
  let phase = 'off'
  let ordering = false // the order card is up (driver's seat of the parked bus)
  let spot = null // the seat the player is in, or null on foot
  let passed = 0
  let arriveTimer = 0
  let shake = 0
  const view = { yaw: 0, pitch: 0 } // cockpit mouse look, relative to straight ahead
  let mph = 0
  let lastMilesText = ''
  let autopilot = false // dev: trip.autopilot = true drives itself
  const camPos = new Vector3()
  const camLook = new Vector3()
  const tmp = new Vector3()
  const tmpSeat = new Vector3()
  const seat = { x: 0, y: 0, z: 0, facing: 0 } // the seat pin (physics pose)
  const seatView = { x: 0, y: 0, z: 0, facing: 0 } // the seat as drawn this frame
  let camFrom = null // the camera to blend from when taking the driver's seat
  let hold = 0 // seat prompt hold progress
  let holdKey = ''
  let latch = false
  let engineOn = false
  // Fuel: the tank, whether the engine is running (on the road with fuel in it), and
  // the warnings already given this dip.
  const fuel = createFuel()
  let running = false
  let lowWarned = false
  let sputter = 0
  // Getting off anywhere: how long the bus has stood still on the road (the door opens).
  let stillFor = 0
  // Ground under the player's feet once they are off the bus on the road.
  const patch = createGroundPatch()
  // Falling out of the world is measured from the road's ground there, not a fixed y.
  setKillFloor((x, z) => (onRoad() ? groundY(x + origin.x - O.x, z + origin.z - O.z) - TRIP.ground.killDepth : PHYSICS.killY))

  ride.root.visible = false
  ride.root.rotation.order = 'YXZ'
  workshop.root.add(ride.root)
  // Headlights: one spot on the nose, always in the scene (so the light count never
  // changes and no shader recompiles), brought up as night falls (deps.night()).
  const H = HEADLIGHTS
  const beams = new SpotLight('#fff1d6', 0, H.distance, H.angle, H.penumbra, 2)
  beams.position.set(0, H.y, BUS.hood.z1 + 0.2)
  const beamAim = new Object3D()
  beamAim.position.set(0, 0, BUS.hood.z1 + 40)
  beams.target = beamAim
  // The cabin's ceiling strip lights the inside after dark (same always-present rule).
  const cabinLight = new PointLight('#fff1d8', 0, 22, 2)
  cabinLight.position.set(0, BUS.ceil - 0.4, -1)
  ride.root.add(beams, beamAim, cabinLight)

  // The cabin colliders: every SOLIDS box (+ the shut door), as body-less fixed
  // colliders moved to the bus pose each tick (syncBody). Rapier's character
  // controller sticks to the floor of a kinematic body, so there is no body.
  const parts = []
  const cuboid = ([w, h, d, x, y0, z]) => {
    const c = world.createCollider(RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2).setFriction(0.8))
    parts.push({ c, local: new Vector3(x, y0 + h / 2, z) })
    return c
  }
  const solids = SOLIDS.map(cuboid)
  const doorSolid = cuboid(DOOR_SOLID)
  let doorShut = false
  function setSolid(on) {
    for (const c of solids) c.setEnabled(on)
    doorSolid.setEnabled(on && doorShut)
  }
  function setDoor(shut) {
    doorShut = shut
    doorSolid.setEnabled(phase !== 'off' && shut)
    ride.setDoor(shut)
  }
  // The wreck's own block collider goes with the wreck.
  const setWreck = (on) => {
    workshop.wreck.root.visible = on
    workshop.wreckCollider?.setEnabled(on)
  }
  setSolid(false)

  // Floating origin: the camera's smoothing state is scene space, and the seat is
  // rebuilt from the new origin (place() also feeds script.pin).
  onShift((dx, dz) => {
    camPos.x -= dx
    camPos.z -= dz
    camLook.x -= dx
    camLook.z -= dz
    place()
    syncBody()
  })
  // Past STREAM.shiftAt from the scene origin: shift by whole chunks (keeps seams aligned).
  // Only once the bus has left with the player in it (the yard stays at origin 0).
  function recenter() {
    if (phase !== 'trip' && phase !== 'arrived') return
    if (!spot && !aboard()) return
    const z = O.z - origin.z + bus.z
    if (Math.abs(z) > STREAM.shiftAt) shiftOrigin(0, STREAM.chunk * Math.round(z / STREAM.chunk))
  }

  // --- DOM: order card, trip bar, speedometer, controls hint ---
  const order = document.createElement('div')
  order.className = 'trip-order'
  order.innerHTML = `
    <div class="to-title">NEW ORDER${NG_LEVEL ? ` · ROUTE ${NG_LEVEL + 1}` : ''}</div>
    <div class="to-body">Drive the bus to the <b>State Prison</b>.</div>
    <div class="to-row"><span>Distance</span><b>${TRIP.displayMiles} mi</b></div>
    <div class="to-row"><span>Pay</span><b>Big payout at the prison: per prisoner + stars</b></div>${NG_LEVEL ? `<div class="to-row"><span>New Game+</span><b>Tougher road, +${Math.round(FINALE.ng.pay * NG_LEVEL * 100)}% pay</b></div>` : ''}
    <div class="to-row"><span>Checkpoints</span><b>${TRIP.checkpoints.length} × $${TRIP.checkpointCash} per prisoner</b></div>
    <div class="to-btns">
      <button class="to-btn to-accept" type="button">ACCEPT <kbd>E</kbd></button>
      <button class="to-btn to-decline" type="button">DECLINE <kbd>Q</kbd></button>
    </div>`
  document.body.appendChild(order)
  order.querySelector('.to-accept').addEventListener('click', () => accept())
  order.querySelector('.to-decline').addEventListener('click', () => decline())

  const bar = document.createElement('div')
  bar.className = 'trip-bar'
  bar.innerHTML = `
    <div class="tb-label"><b>${TRIP.displayMiles}</b> Miles Left</div>
    <div class="tb-track${TRIP.checkpoints.length > 8 ? ' many' : ''}"><div class="tb-fill"></div><div class="tb-bus"></div>${TRIP.checkpoints.map((f) => `<i class="tb-cp" style="left:${f * 100}%"></i>`).join('')}</div>
    <div class="tb-end">Prison</div>`
  document.body.appendChild(bar)
  const milesEl = bar.querySelector('.tb-label b')
  const fillEl = bar.querySelector('.tb-fill')
  const busEl = bar.querySelector('.tb-bus')
  const cpEls = [...bar.querySelectorAll('.tb-cp')]

  const speedo = document.createElement('div')
  speedo.className = 'trip-speedo'
  speedo.innerHTML = '<b>0</b><span>mph</span>'
  document.body.appendChild(speedo)
  const mphEl = speedo.querySelector('b')

  // Fuel bar beside the speedometer (the cockpit gauge is small).
  const fuelBox = document.createElement('div')
  fuelBox.className = 'trip-fuel'
  fuelBox.innerHTML = '<span class="tf-label">FUEL</span><div class="tf-track"><div class="tf-fill"></div></div><span class="tf-gal"></span><span class="tf-cond tf-eng" title="Engine">⚙ <b></b></span><span class="tf-cond tf-tyre" title="Tyres">◎ <b></b></span>'
  document.body.appendChild(fuelBox)
  const fuelFill = fuelBox.querySelector('.tf-fill')
  const fuelGal = fuelBox.querySelector('.tf-gal')
  const engEl = fuelBox.querySelector('.tf-eng')
  const tyreEl = fuelBox.querySelector('.tf-tyre')
  let fuelShown = ''
  function updateFuelUi() {
    const f = fuel.frac
    const eng = Math.round(cond.engine)
    const tyre = Math.round(tyreAvg())
    const text = `${fuel.unlimited ? '∞' : `${fuel.gallons.toFixed(1)} gal`}|${eng}|${tyre}`
    if (text === fuelShown) return
    fuelShown = text
    fuelGal.textContent = fuel.unlimited ? '∞' : `${fuel.gallons.toFixed(1)} gal`
    fuelFill.style.transform = `scaleX(${f})`
    fuelBox.classList.toggle('low', !fuel.unlimited && f < FUEL.low)
    fuelBox.classList.toggle('empty', fuel.empty)
    engEl.querySelector('b').textContent = `${eng}%`
    tyreEl.querySelector('b').textContent = `${tyre}%`
    engEl.classList.toggle('low', eng < CONDITION.low)
    tyreEl.classList.toggle('low', tyre < CONDITION.low)
    ride.setFuel(f)
  }

  // Bench seats taken by riders (prisoners.js), by SEATS index.
  const occupied = new Set()
  let spares = HAZARDS.sparesPerTrip

  // --- Bus condition (CONDITION): engine, four tyres, the cage, 0..100 ---
  const cond = { engine: 100, tyres: [100, 100, 100, 100], cage: 100 }
  const CD = CONDITION
  const tyreAvg = () => (cond.tyres[0] + cond.tyres[1] + cond.tyres[2] + cond.tyres[3]) / 4
  let condWarned = { engine: false, tyres: false, cage: false }
  function setCage(v) {
    cond.cage = Math.max(0, Math.min(100, v))
    ride.setCageFixed(cond.cage >= 60) // bent and gapped bars below 60
  }
  // A knock at v m/s (a rail, a road block): engine, tyres and cage take damage.
  let lastKnock = -Infinity
  function knock(v) {
    const k = Math.abs(v) - CD.hitFrom
    if (k <= 0) return
    const now = performance.now() / 1000
    if (now - lastKnock < CD.hitGap) return
    lastKnock = now
    deps.onKnock?.(Math.abs(v)) // prisoners get agitated (combat.js)
    // Armor Plating takes some of every knock; the Reinforced Cage some of the cage's share.
    const armor = hasUpgrade('armor') ? upgrade('armor').k : 1
    cond.engine = Math.max(0, cond.engine - k * armor * CD.hit.engine)
    for (let i = 0; i < 4; i++) cond.tyres[i] = Math.max(0, cond.tyres[i] - k * armor * CD.hit.tyres * (0.6 + 0.2 * i))
    setCage(cond.cage - k * armor * (hasUpgrade('cage') ? upgrade('cage').k : 1) * CD.hit.cage)
    checkCondition()
  }
  function checkCondition() {
    const warn = (key, low, text) => {
      if (low && !condWarned[key]) {
        condWarned[key] = true
        toast(text, 'bad')
      } else if (!low) condWarned[key] = false
    }
    warn('engine', cond.engine < CD.low, 'Engine damaged! The bus is losing power. Get it to a mechanic garage.')
    warn('tyres', tyreAvg() < CD.low, 'Tyres worn out! Replace them at a mechanic garage.')
    warn('cage', cond.cage < 60, 'The cage is bent open! Weld it (Welder) or get it fixed at a garage.')
  }
  // Share of top speed the engine and tyres still give (1 = all of it).
  function condCap() {
    const e = 1 - cond.engine / 100
    const t = 1 - tyreAvg() / 100
    return (1 - CD.slow.engine * e * Math.sqrt(e)) * (1 - CD.slow.tyres * t * t)
  }

  const hint = document.createElement('div')
  hint.className = 'trip-hint'
  hint.innerHTML = '<kbd>W</kbd><kbd>S</kbd> drive · <kbd>A</kbd><kbd>D</kbd> steer · <kbd>Space</kbd> horn · mouse to look · hold <kbd>E</kbd> to stand up'
  document.body.appendChild(hint)

  const atWheel = () => !!spot?.driver && (phase === 'trip' || phase === 'arrived')
  const onRoad = () => phase === 'trip' || phase === 'arrived'
  const ui = { order: null, bar: null, speedo: null, hint: null, driving: null, hands: null }
  const toggle = (key, el, cls, on) => {
    if (ui[key] === on) return
    ui[key] = on
    el.classList.toggle(cls, on)
  }
  function setUi() {
    toggle('order', order, 'on', ordering)
    toggle('bar', bar, 'on', onRoad())
    toggle('speedo', speedo, 'on', atWheel())
    toggle('fuel', fuelBox, 'on', atWheel())
    toggle('hint', hint, 'on', atWheel() && phase === 'trip')
    toggle('driving', document.body, 'driving', ordering || atWheel())
    document.body.classList.toggle('ordering', ordering)
    toggle('onTrip', document.body, 'on-trip', onRoad())
    if (ui.hands !== atWheel()) {
      ui.hands = atWheel()
      ride.setHands(ui.hands)
    }
  }

  // --- Bus pose ---
  function settle() {
    const fx = Math.sin(bus.h)
    const fz = Math.cos(bus.h)
    const yf = groundY(bus.x + fx * AXLE_F, bus.z + fz * AXLE_F)
    const yr = groundY(bus.x + fx * AXLE_R, bus.z + fz * AXLE_R)
    // Bus-local +X (the driver's side) in route space is (cos h, -sin h).
    const yl = groundY(bus.x + fz * TRACK, bus.z - fx * TRACK)
    const yd = groundY(bus.x - fz * TRACK, bus.z + fx * TRACK)
    bus.grade = (yf - yr) / (AXLE_F - AXLE_R)
    bus.y = yr - AXLE_R * bus.grade // the line between the axles, at the bus origin
    bus.pitch = -Math.atan(bus.grade) // nose up = negative turn about the bus's x
    bus.roll = Math.atan((yl - yd) / (2 * TRACK)) // +X side up = positive turn about z
  }
  // Recomputes the pose (busQ, bus.y) and the seat pin from bus.x / z / h.
  function place() {
    settle()
    busE.set(bus.pitch, bus.h, bus.roll)
    busQ.setFromEuler(busE)
    if (spot) {
      toWorld([spot.x, spot.y, spot.z], tmpSeat)
      seat.x = tmpSeat.x
      seat.y = tmpSeat.y
      seat.z = tmpSeat.z
      seat.facing = bus.h
    }
  }
  // Bus-local point -> scene (into v), at the physics pose.
  function toWorld([lx, ly, lz], v) {
    v.set(lx, ly, lz).applyQuaternion(busQ)
    v.x += O.x - origin.x + bus.x
    v.y += bus.y
    v.z += O.z - origin.z + bus.z
    return v
  }
  // Bus-local point -> scene at this frame's drawn pose.
  function toView([lx, ly, lz], v) {
    v.set(lx, ly, lz).applyQuaternion(viewQ)
    v.x += O.x - origin.x + viewP.x
    v.y += viewP.y
    v.z += O.z - origin.z + viewP.z
    return v
  }
  // Scene point -> bus-local (into v), at the physics pose.
  const invQ = new Quaternion()
  function toLocal(p, v) {
    v.set(p.x + origin.x - O.x - bus.x, p.y - bus.y, p.z + origin.z - O.z - bus.z)
    return v.applyQuaternion(invQ.copy(busQ).invert())
  }
  // Is the player's feet point inside the cabin (on the floor, in the doorway, on the platform)?
  const local = new Vector3()
  function aboard() {
    if (phase === 'off') return false
    toLocal(player.position, local)
    return Math.abs(local.x) < HW && local.z > BUS.z0 && local.z < BUS.z1 && local.y > -0.3 && local.y < BUS.ceil
  }
  function snapshot() {
    currP.set(bus.x, bus.y, bus.z)
    currQ.copy(busQ)
  }
  // The cabin colliders follow the pose (the world step that follows updates the queries).
  const partP = new Vector3()
  const partQ = { x: 0, y: 0, z: 0, w: 1 }
  function syncBody() {
    partQ.x = busQ.x
    partQ.y = busQ.y
    partQ.z = busQ.z
    partQ.w = busQ.w
    for (const { c, local: l } of parts) {
      toWorld([l.x, l.y, l.z], partP)
      c.setTranslation(partP)
      c.setRotation(partQ)
    }
  }
  // Would the bus at (x, z, h) be into a rockslide's boulders (routepath.js rockAt)?
  function inRocks(x, z, h) {
    const fx = Math.sin(h)
    const fz = Math.cos(h)
    for (const [a, s] of SAMPLES) if (rockAt(x + fx * a + fz * s, z + fz * a - fx * s)) return true
    return false
  }
  function valid(x, z, h) {
    const fx = Math.sin(h)
    const fz = Math.cos(h)
    for (const [a, s] of SAMPLES) if (!pointOk(x + fx * a + fz * s, z + fz * a - fx * s)) return false
    return true
  }

  function park() {
    bus.x = WORKSHOP.bus.x
    bus.z = WORKSHOP.bus.z
    bus.h = 0
    bus.speed = bus.steer = bus.angle = 0
    mph = 0
    place()
    snapshot()
    prevP.copy(currP)
    prevQ.copy(currQ)
    viewP.copy(currP)
    viewQ.copy(currQ)
    syncBody()
    ride.setControls(0, 0, 0)
  }

  function updateBar() {
    const d = Math.min(1, Math.max(0, (bus.z - G.z) / TRIP.length))
    const miles = (TRIP.displayMiles * (1 - d)).toFixed(1)
    if (miles !== lastMilesText) {
      lastMilesText = miles
      milesEl.textContent = miles
      fillEl.style.width = `${d * 100}%`
      busEl.style.left = `${d * 100}%`
    }
    // Checkpoints pay once each.
    while (passed < TRIP.checkpoints.length && d >= TRIP.checkpoints[passed]) {
      cpEls[passed].classList.add('done')
      passed++
      // Checkpoint pay: TRIP.checkpointCash for each prisoner aboard (an empty bus gets none).
      const pay = TRIP.checkpointCash * occupied.size
      if (pay) addCash(pay)
      sfx.checkpoint()
      toast(`Checkpoint ${passed}/${TRIP.checkpoints.length}!${pay ? ` +$${pay} for ${occupied.size} prisoner${occupied.size > 1 ? 's' : ''} aboard` : ' (no prisoners aboard: no pay)'}`, pay ? 'good' : undefined)
      deps.onCheckpoint?.(G.z + TRIP.checkpoints[passed - 1] * TRIP.length) // prisoners' per-mile pay
    }
  }

  // --- Seats ---
  // Sit in any seat. The driver's seat of the parked bus brings up the order card;
  // on the road it takes the wheel again.
  function sitIn(s, camera = null) {
    if (phase === 'off' || phase === 'done') return
    spot = s
    place()
    script.pin = seat
    if (s.driver) {
      if (phase === 'parked') {
        ordering = true
        document.exitPointerLock?.()
      }
      view.yaw = view.pitch = 0
      camFrom = camera
    }
    sfx.click()
    setUi()
  }
  // Dev helper: straight into the driver's seat at the order view.
  function board() {
    if (phase !== 'parked') return
    sitIn(SEATS[0])
    toWorld(TRIP.orderView.pos, camPos)
    toWorld(TRIP.orderView.look, camLook)
    camFrom = null
  }
  // Get up and stand beside the seat (in the aisle, or behind the driver's seat).
  function standUp() {
    if (!spot) return
    const B = spot.stand
    toWorld([B.x, B.y + 0.03, B.z], tmp)
    script.pin = null
    spot = null
    ordering = false
    setUi()
    deps.onExit({ x: tmp.x, y: tmp.y, z: tmp.z, facing: bus.h })
  }
  function accept() {
    if (!ordering) return
    const notYet = deps.canAccept?.() // the depot tutorial: weld + fuel first
    if (notYet) {
      sfx.error()
      toast(notYet, 'bad')
      return
    }
    sfx.click()
    sfx.engineStart()
    ordering = false
    phase = 'trip'
    setDoor(true) // the door shuts before the bus moves off
    stillFor = 0
    spares = HAZARDS.sparesPerTrip + (hasUpgrade('roof') ? upgrade('roof').spares : 0)
    running = !fuel.empty // the tank was filled in the depot (tutorial.js) or by reset()
    lowWarned = false
    fuelShown = ''
    updateFuelUi()
    passed = 0
    for (const el of cpEls) el.classList.remove('done')
    lastMilesText = ''
    setUi()
    toast(NG_LEVEL ? `Route ${NG_LEVEL + 1} (New Game+): a new highway, tougher bandits, better pay. Drive to the prison!` : 'Drive the bus to the prison!', 'good')
    run.reset((clock.day - 1) * 24 + clock.hours) // this trip's stats for the stars (finale.js)
  }
  // Decline the order: get up from the driver's seat (the bus stays parked).
  function decline() {
    if (!ordering) return
    sfx.click()
    standUp()
  }
  function arrive() {
    phase = 'arrived'
    arriveTimer = 0
    sfx.fixed()
    toast('You made it to the State Prison!', 'good') // the payout and stars: finale.js, from deps.onArrive
    deps.onDeliver?.() // the prisoners' delivery bonuses
    setUi()
  }

  // --- Driving ---
  function drive(dt) {
    const driver = atWheel() && phase === 'trip'
    let throttle = driver ? inputState.move.z : 0
    let steerIn = driver ? inputState.move.x : 0
    if (autopilot && driver) {
      // Dev: full throttle, steer at the centreline AUTO_LOOK m ahead (right steer lowers the heading).
      throttle = 1
      const want = Math.atan2(centerX(bus.z + AUTO_LOOK) - bus.x, AUTO_LOOK)
      steerIn = Math.max(-1, Math.min(1, (bus.h - want) * 4))
    }
    let v = bus.speed
    if (!running) {
      // No engine (out of fuel): the brakes still work, nothing drives the wheels.
      if (throttle > 0 && v >= -0.3) throttle = 0
      if (throttle < 0 && v <= 0.3) throttle = 0
    } else if (fuel.reserve && throttle > 0) {
      // Nearly dry: the engine coughs, the power cuts in and out.
      sputter += dt
      if (Math.sin(sputter * 4.6) + Math.sin(sputter * 11.3) < -0.4) throttle *= 0.1
    }
    if (!driver) v -= Math.sign(v) * Math.min(Math.abs(v), D.brake * 0.6 * dt) // nobody driving (or arrived): brake to a stop
    else if (throttle > 0.1) {
      if (v < -0.3) v += D.brake * throttle * dt
      else v += D.accel * throttle * (1 - 0.55 * Math.max(0, v) / D.maxSpeed) * dt
    } else if (throttle < -0.1) {
      if (v > 0.3) v += D.brake * throttle * dt
      else v = Math.max(-D.reverseSpeed, v + D.accel * 0.6 * throttle * dt)
    } else v -= Math.sign(v) * Math.min(Math.abs(v), D.coast * dt)
    // Hills: gravity along the slope (the parking brake holds a stopped, driverless bus),
    // and a lower top speed climbing.
    if (driver || Math.abs(v) > 0.05) v -= 9.8 * D.gradePull * bus.grade * dt
    // Off the tarmac (or in the yard) the bus is slower.
    const offRoad = bus.z < G.z ? true : Math.abs(bus.x - centerX(bus.z)) > TRIP.roadHalf + TRIP.shoulder * 0.5
    const climb = v > 0 ? Math.max(0, bus.grade) : Math.max(0, -bus.grade)
    const flatN = (cond.tyres[0] <= 0) + (cond.tyres[1] <= 0) + (cond.tyres[2] <= 0) + (cond.tyres[3] <= 0)
    const cap = (offRoad ? D.offRoadSpeed : D.maxSpeed) * (1 - D.climbSlow * climb) * condCap() * Math.max(0.3, 1 - HAZARDS.flatSlow * flatN) * (deps.grip?.() ?? 1) // weather.js: a slick road
    if (v > cap) v = Math.max(cap, v - D.brake * 0.5 * dt)
    // A tutorial road task ahead: the bus brakes by itself so it stops just short of it.
    if (v > 0 && roadBlockZ < Infinity) {
      const room = roadBlockZ - (bus.z + Math.cos(bus.h) * NOSE) - 0.3
      const vmax = Math.sqrt(2 * D.brake * 0.7 * Math.max(0, room))
      if (v > vmax) v = vmax
    }
    bus.speed = v

    // Steering: less lock at speed, the wheel eases toward the stick.
    // A flat on one side pulls the bus that way (tyres 0 / 2 on the driver's side, +X: a left pull).
    const pull = ((cond.tyres[1] <= 0) + (cond.tyres[3] <= 0) - (cond.tyres[0] <= 0) - (cond.tyres[2] <= 0)) * HAZARDS.flatPull * Math.min(1, Math.abs(v) / 8)
    const target = Math.max(-1, Math.min(1, steerIn + (driver ? pull : 0))) * (1 - 0.45 * Math.min(1, Math.abs(v) / D.maxSpeed))
    bus.steer += (target - bus.steer) * Math.min(1, D.steerRate * dt)
    bus.angle = bus.steer * D.maxSteer
    // Right steer turns the heading clockwise from above (facing decreases).
    const nh = bus.h - (v / D.wheelBase) * Math.tan(bus.angle) * dt
    const nx = bus.x + Math.sin(nh) * v * dt
    const nz = bus.z + Math.cos(nh) * v * dt
    if (v > 0 && nz + Math.cos(nh) * NOSE > roadBlockZ) {
      // A tutorial road task ahead (tutorial.js): the bus stops dead in front of it.
      if (v > 3) {
        sfx.bump(Math.min(1, v / 18))
        shake = Math.min(1, v / 14)
      }
      knock(v)
      bus.speed = 0
    } else if (Math.abs(v) > 0.5 && inRocks(nx, nz, nh) && !inRocks(bus.x, bus.z, bus.h)) {
      // Into a rockslide: a crash, the bus bounces back.
      sfx.bump(Math.min(1, Math.abs(v) / 14))
      shake = Math.min(1, Math.abs(v) / 10)
      knock(Math.abs(v))
      bus.speed = -v * 0.15
    } else if (valid(nx, nz, nh)) {
      bus.x = nx
      bus.z = nz
      bus.h = nh
    } else if (valid(bus.x, bus.z, nh)) bus.h = nh
    else {
      if (Math.abs(v) > 3) {
        sfx.bump(Math.min(1, Math.abs(v) / 18))
        shake = Math.min(1, Math.abs(v) / 14)
      }
      knock(v)
      bus.speed = -v * 0.2
    }
    // Tyres wear with the distance.
    const worn = (Math.abs(bus.speed) * dt * CD.tyreWearPerKm) / 1000
    if (worn > 0) {
      for (let i = 0; i < 4; i++) cond.tyres[i] = Math.max(0, cond.tyres[i] - worn * (0.85 + 0.1 * i))
      if (tyreAvg() < CD.low && !condWarned.tyres) checkCondition()
    }
    ride.roll(bus.speed * dt)
    mph = Math.abs(bus.speed) * D.mphPerMs
    ride.setControls(bus.steer, -bus.angle, mph)
    // Fuel: distance, speed and the climb, plus idling.
    if (running) {
      fuel.burn(Math.abs(bus.speed) * dt, bus.speed, bus.grade, dt)
      if (fuel.empty) stall()
    }
  }
  function stall() {
    running = false
    sfx.stall?.()
    toast('Out of fuel! Refill at a fuel station, or pour a jerry can into the fuel cap (door side).', 'bad')
  }

  // One physics tick, after the player has stepped: move the bus, carry whoever is
  // aboard (seated or on foot) with it, move the cabin colliders to the new pose.
  const oldP = new Vector3()
  const oldInv = new Quaternion()
  const carryV = new Vector3()
  function carry(p) {
    // Scene -> old bus-local -> new pose -> scene.
    carryV.set(p.x + origin.x - O.x - oldP.x, p.y - oldP.y, p.z + origin.z - O.z - oldP.z).applyQuaternion(oldInv)
    carryV.applyQuaternion(busQ)
    p.x = carryV.x + O.x - origin.x + bus.x
    p.y = carryV.y + bus.y
    p.z = carryV.z + O.z - origin.z + bus.z
  }
  onLateTick((step) => {
    if (phase === 'off' || phase === 'done') return
    prevP.copy(currP)
    prevQ.copy(currQ)
    if (onRoad()) {
      const riding = !!spot || aboard()
      oldP.set(bus.x, bus.y, bus.z)
      oldInv.copy(busQ).invert()
      const h0 = bus.h
      const dt = step * (deps.timeScale?.() ?? 1)
      // Sub-step the driving so a big dt (dev timeScale) still checks the rails.
      for (let left = dt; left > 1e-6; left -= MAX_STEP) {
        drive(Math.min(MAX_STEP, left))
        settle()
        if (phase === 'trip' && bus.z + NOSE > roadEnd - 4) arrive()
      }
      place()
      if (riding) carryPlayer(carry, bus.h - h0)
      syncBody()
      // Get off anywhere: once the bus has stood still a moment the door opens; it shuts as it moves off.
      if (phase === 'trip') {
        stillFor = Math.abs(bus.speed) < TRIP.door.stopBelow ? stillFor + step : 0
        const shut = stillFor < TRIP.door.openAfter
        if (shut !== doorShut) {
          setDoor(shut)
          sfx.door()
        }
      }
    }
    snapshot()
  })

  // The cockpit look direction (bus frame) for the current mouse-look offsets.
  const C = TRIP.cockpit
  const baseYaw = Math.atan2(C.look[0] - C.pos[0], C.look[2] - C.pos[2])
  const basePitch = Math.atan2(C.pos[1] - C.look[1], Math.hypot(C.look[0] - C.pos[0], C.look[2] - C.pos[2]))
  const lookLocal = [0, 0, 0]
  function cockpitLook() {
    const yaw = baseYaw + view.yaw
    const pitch = basePitch + view.pitch
    const cp = Math.cos(pitch)
    lookLocal[0] = C.pos[0] + Math.sin(yaw) * cp * 10
    lookLocal[1] = C.pos[1] - Math.sin(pitch) * 10
    lookLocal[2] = C.pos[2] + Math.cos(yaw) * cp * 10
    return lookLocal
  }

  function updateCam(camera, dt) {
    // Mouse / right-thumb drag looks round the cab (same feel as on foot); at speed the
    // view eases back to the road.
    const look = inputState.look
    const sens = 0.0026 * (deps.sensitivity?.() ?? 1)
    view.yaw = Math.max(-LOOK.yaw, Math.min(LOOK.yaw, view.yaw - look.dx * sens))
    view.pitch = Math.max(-LOOK.pitch, Math.min(LOOK.pitch, view.pitch + look.dy * sens))
    const moved = look.dx !== 0 || look.dy !== 0
    look.dx = look.dy = 0
    if (!moved && phase === 'trip' && Math.abs(bus.speed) > 3) {
      const k = damp(LOOK.back, dt)
      view.yaw -= view.yaw * k
      view.pitch -= view.pitch * k
    }
    let fov = 72
    if (camFrom) {
      // Just sat at the wheel: blend from wherever the player's camera was.
      camPos.copy(camFrom.position)
      camLook.copy(camFrom.getWorldDirection(tmp)).multiplyScalar(6).add(camPos)
      camFrom = null
    }
    if (ordering) {
      toView(TRIP.orderView.pos, tmp)
      camPos.lerp(tmp, damp(5, dt))
      toView(TRIP.orderView.look, tmp)
      camLook.lerp(tmp, damp(5, dt))
      fov = 60
    } else {
      // First person from the driver's seat, fixed to the bus (it turns, pitches and rolls with it).
      toView(C.pos, camPos)
      toView(cockpitLook(), camLook)
      fov = 72 + 4 * Math.min(1, Math.abs(bus.speed) / D.maxSpeed)
    }
    camera.position.copy(camPos)
    if (shake > 0) {
      shake = Math.max(0, shake - dt * 2.5)
      camera.position.y += Math.sin(performance.now() * 0.06) * shake * 0.06
    }
    camera.up.set(0, 1, 0).applyQuaternion(viewQ)
    camera.lookAt(camLook)
    camera.up.set(0, 1, 0)
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov += (fov - camera.fov) * damp(4, dt)
      camera.updateProjectionMatrix()
    }
  }

  return {
    get state() {
      return ordering ? 'order' : phase
    },
    // At the wheel or looking at the order card (the trip owns the camera).
    get seated() {
      return ordering || atWheel()
    },
    // Pinned to any seat: the driver's or a passenger bench.
    get pinned() {
      return !!spot
    },
    // On foot inside the cabin.
    get aboard() {
      return !spot && aboard()
    },
    get steer() {
      return bus.steer
    },
    get speed() {
      return bus.speed
    },
    // Route-space z of the bus (debug overlay, later the chunk streamer).
    get busZ() {
      return bus.z
    },
    // Route-space x and heading of the bus (the map).
    get busX() {
      return bus.x
    },
    get heading() {
      return bus.h
    },
    // Route-space z the road streams around: the bus while riding it, else the player on foot.
    get focusZ() {
      return spot || (onRoad() && aboard()) ? bus.z : player.position.z + origin.z - O.z
    },
    get autopilot() {
      return autopilot
    },
    set autopilot(on) {
      autopilot = !!on
    },
    // Hide the avatar when the camera sits in its head (always, at the wheel).
    get showAvatar() {
      return !this.seated
    },
    seat: seatView,
    // The tank (fuel.js): station.js pumps / pours into it.
    fuel,
    // The cabin's group (bus frame) and seat i's spot, for prisoners breaking free (combat.js).
    get rideRoot() {
      return ride.root
    },
    seatPoint(i) {
      return SEATS[i]
    },
    // Scene point -> bus frame (into v), at the physics pose.
    localOf(p, v) {
      return toLocal(p, v)
    },
    // Riders on the benches (prisoners.js): a model sat in seat i (SEATS index), or taken out.
    addRider(i, obj) {
      const s = SEATS[i]
      obj.position.set(s.x, s.y + 0.41, s.z) // SEATS y is the seated-feet spot; the floor is 0.41 above it
      ride.root.add(obj)
      occupied.add(i)
    },
    removeRider(i, obj) {
      ride.root.remove(obj)
      occupied.delete(i)
      obj.traverse((o) => o.isMesh && o.geometry.dispose())
    },
    // Bus condition { engine, tyres[4], cage } (0..100): the garage and the Welder fix it.
    condition: cond,
    get tyreAvg() {
      return tyreAvg()
    },
    setCage,
    // A bandit roadblock ahead (hazards.js): the bus stops short of route z (null = none).
    setHazardBlock(z) {
      hazardBlockZ = z ?? Infinity
      roadBlockZ = Math.min(tutorialBlockZ, hazardBlockZ)
    },
    // Tyre i (0 FL, 1 FR, 2 RL, 3 RR) goes flat (a spike strip, thieves).
    // Spikes (or thieves, `take`) on tyre i: 'flat', 'runflat' (a Run-Flat Tyre holds at
    // UPGRADES runflat.tyre) or false (nothing more to lose).
    puncture(i, take = false) {
      const rf = !take && hasUpgrade('runflat') ? upgrade('runflat').tyre : 0
      if (cond.tyres[i] <= rf) return false
      cond.tyres[i] = rf
      fuelShown = ''
      checkCondition()
      return rf ? 'runflat' : 'flat'
    },
    get flats() {
      return cond.tyres.filter((t) => t <= 0).length
    },
    // Spare tyres carried in the bus (HAZARDS.sparesPerTrip a trip, more from garages).
    get spares() {
      return spares
    },
    set spares(n) {
      spares = Math.max(0, n)
    },
    // The bus's route-space pose (hazards.js: wheels over spike strips).
    get pose() {
      return bus
    },
    // Fix: 'engine' / 'cage' to `to`, or tyre i (0..3) to 100; refreshes the warnings.
    fix(part, to = 100) {
      if (part === 'engine') cond.engine = to
      else if (part === 'cage') setCage(to)
      else if (typeof part === 'number') cond.tyres[part] = to
      fuelShown = ''
      checkCondition()
    },
    // Where the bus is (route space): the garage checks it is on its lot.
    get busRoute() {
      return { x: bus.x, z: bus.z }
    },
    get onRoad() {
      return onRoad()
    },
    // The fuel cap can be used: the bus is parked in the yard or on the road.
    get fuelable() {
      return phase === 'parked' || onRoad()
    },
    // The bus's route-space nose z and speed (the tutorial's road blocks).
    get noseZ() {
      return bus.z + NOSE
    },
    // Bus-frame point -> scene (into v), at the physics pose.
    toWorld(p, v) {
      return toWorld(p, v)
    },
    // The bus may not pass route z (Infinity = no block).
    setRoadBlock(z) {
      tutorialBlockZ = z ?? Infinity
      roadBlockZ = Math.min(tutorialBlockZ, hazardBlockZ)
    },
    get doorOpen() {
      return !doorShut
    },
    // The fuel cap (door side) as a scene point, into v.
    capWorld(v) {
      return toWorld([FUEL_CAP.x, FUEL_CAP.y, FUEL_CAP.z], v)
    },
    board,
    accept,
    decline,
    standUp,
    // Dev / testing: put the stopped bus at route (x, z) heading h (seated riders come along).
    parkAt(x, z, h) {
      bus.x = x
      bus.z = z
      bus.h = h
      bus.speed = 0
      place()
      snapshot()
      prevP.copy(currP)
      prevQ.copy(currQ)
      syncBody()
      recenter()
      deps.onWarp?.(bus.z)
    },
    // Dev / testing: jump the bus to a fraction of the road (keeps speed and phase);
    // a rider on foot comes along.
    warp(frac) {
      const walker = !spot && aboard()
      if (walker) toLocal(player.position, tmp)
      const h0 = bus.h
      bus.z = G.z + frac * TRIP.length
      bus.x = centerX(bus.z)
      bus.h = 0
      place()
      snapshot()
      prevP.copy(currP)
      prevQ.copy(currQ)
      syncBody()
      if (walker) {
        toWorld([tmp.x, tmp.y + 0.05, tmp.z], tmp)
        deps.onExit({ x: tmp.x, y: tmp.y, z: tmp.z, facing: player.facing + bus.h - h0 })
      }
      recenter()
      deps.onWarp?.(bus.z)
    },
    // The repair is done: the ride bus replaces the wreck in the yard.
    show() {
      phase = 'parked'
      park()
      ride.root.visible = true
      setWreck(false)
      setSolid(true)
      setDoor(false)
      setUi()
    },
    recenter,
    reset() {
      resetOrigin()
      patch.clear()
      fuel.reset()
      cond.engine = 100
      cond.tyres.fill(100)
      setCage(100)
      condWarned = { engine: false, tyres: false, cage: false }
      running = false
      stillFor = 0
      phase = 'off'
      ordering = false
      spot = null
      script.pin = null
      setSolid(false)
      setDoor(false)
      park()
      ride.root.visible = false
      setWreck(true)
      setUi()
      if (engineOn) {
        engineOn = false
        setEngineDrive(null)
      }
    },
    horn() {
      if (atWheel()) sfx.horn()
    },
    // Seat prompt for a player walking in the bus (or sitting in it).
    // pos: feet (world), facing: yaw, holding: E / prompt button down.
    // Returns { text, progress } or null.
    prompt(dt, pos, facing, holding, camera) {
      let text = null
      let key = ''
      let act = null
      if (spot && !ordering) {
        text = 'Stand Up'
        key = 'stand'
        act = standUp
      } else if (!spot && (phase === 'parked' || onRoad()) && aboard()) {
        // Bus-local player position and a point ahead of them: the seat nearest
        // that point wins, so walking up to the window picks the window seat.
        toLocal(pos, local)
        const lx = local.x
        const lz = local.z
        const fh = facing - bus.h
        const ax = lx + Math.sin(fh) * TRIP.seatLook
        const az = lz + Math.cos(fh) * TRIP.seatLook
        let best = null
        let bestD = Infinity
        for (let si = 0; si < SEATS.length; si++) {
          const st = SEATS[si]
          if (occupied.has(si)) continue // a prisoner sits there
          // Within reach, and on the same level (the driver's seat is up on its platform).
          if (Math.hypot(st.x - lx, st.z - lz) > TRIP.seatReach || Math.abs(st.stand.y - local.y) > 0.5) continue
          const d = Math.hypot(st.x - ax, st.z - az)
          if (d < bestD) {
            bestD = d
            best = st
          }
        }
        if (best) {
          text = best.driver ? (phase === 'parked' ? 'Drive Bus' : 'Take the Wheel') : 'Sit'
          key = `seat:${SEATS.indexOf(best)}`
          act = () => sitIn(best, camera)
        }
      }
      if (!text) {
        hold = 0
        holdKey = ''
        latch = false
        return null
      }
      if (key !== holdKey) {
        hold = 0
        holdKey = key
        latch = holding // a press that just sat you down must be released first
      }
      if (!holding) latch = false
      if (holding && !latch) {
        hold += dt / TRIP.boardHold
        if (hold >= 1) {
          hold = 0
          latch = true
          act()
          return null
        }
      } else hold = Math.max(0, hold - dt * 3)
      return { text, progress: hold }
    },
    // Per frame while in the workshop: draws the bus at this frame's pose, runs the
    // trip UI, and the cockpit camera. Returns true when the trip owns the camera.
    update(dt, camera) {
      if (phase === 'off') return false
      // Headlights with the dark (and the engine running, or parked in the depot).
      const dark = deps.night?.() ?? 0
      const lamps = hasUpgrade('spotlights') ? upgrade('spotlights') : null // (not `spot`: that is the seat you sit in)
      beams.intensity = (running || phase === 'parked' ? 1 : 0) * Math.max(0, dark - 0.15) * H.intensity * (lamps ? lamps.k : 1)
      beams.distance = H.distance * (lamps ? lamps.reach : 1)
      cabinLight.intensity = dark * H.cabin
      viewP.lerpVectors(prevP, currP, alpha)
      viewQ.slerpQuaternions(prevQ, currQ, alpha)
      ride.root.position.copy(viewP)
      ride.root.quaternion.copy(viewQ)
      if (spot) {
        toView([spot.x, spot.y, spot.z], tmpSeat)
        seatView.x = tmpSeat.x
        seatView.y = tmpSeat.y
        seatView.z = tmpSeat.z
        seatView.facing = bus.h
      }
      if (onRoad()) {
        updateBar()
        mphEl.textContent = Math.round(mph)
        setUi()
        // Refilled after running dry: the engine turns over again.
        if (!running && !fuel.empty && phase === 'trip') {
          running = true
          sfx.engineStart()
        }
        if (running && !lowWarned && fuel.frac < FUEL.low) {
          lowWarned = true
          toast('Fuel low! Look out for a fuel station (or use a jerry can).', 'bad')
        } else if (fuel.frac > FUEL.low + 0.05) lowWarned = false
        updateFuelUi()
      }
      // Something to stand on beside the road once the player is off the bus (or about to step off).
      patch.update(onRoad() && !spot && (!aboard() || Math.abs(bus.speed) < 2), player.position.x + origin.x - O.x, player.position.z + origin.z - O.z)
      if (phase === 'arrived' && (arriveTimer += dt) > 3) {
        phase = 'done'
        deps.onArrive()
      }
      // Engine note: idling once the order is taken, rising with speed (silent when out of fuel).
      if (onRoad() && running) {
        engineOn = true
        setEngineDrive(Math.min(1, Math.abs(bus.speed) / D.maxSpeed))
      } else if (engineOn) {
        engineOn = false
        setEngineDrive(null)
      }
      // The gate boom lifts as the bus comes up to it.
      workshop.setGate?.(phase === 'trip' && bus.z + NOSE > G.z - 30 && bus.z + BUS.z0 < G.z + 10 ? 1 : 0, dt)
      if (!this.seated) return false
      updateCam(camera, dt)
      return true
    },
  }
}
