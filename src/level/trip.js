import { Euler, Object3D, PointLight, Quaternion, SpotLight, Vector3 } from 'three'
import { CONDITION, FUEL, HAZARDS, HEADLIGHTS, PHYSICS, POTHOLES, STREAM, TERRAIN, TRIP, WORKSHOP } from '../config.js'
import { inputState } from '../input.js'
import { carryPlayer, player, script, setKillFloor } from '../player.js'
import { setEngineDrive, setRoadNoise } from '../audio.js'
import { addCash } from '../economy.js'
import { hasUpgrade, upgrade } from './upgrades.js'
import { run } from './runstats.js'
import { clock } from '../clock.js'
import { runMode } from '../runsetup.js'
import { RAPIER, alpha, onLateTick, world } from '../physics.js'
import { onShift, origin, resetOrigin, shiftOrigin } from '../origin.js'
import { centerX, crossOffset, groundY, lotDrivable, lotZone, onSideRoad, onTarmac, roadEnd, roadNoise, rockAt, sideSolidAt, smoothGroundY } from './routepath.js'
import { railAt } from './roadplan.js'
import { payScale } from './areas.js'
import { obstacleInRect } from './obstacles.js'
import { WHEEL_A, WHEEL_S, createSuspension } from './suspension.js'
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
// Checkpoint pay per prisoner at the first and last gantry (hazard pay rises along the road).
const CP_PAY = [TRIP.checkpoints[0], TRIP.checkpoints.at(-1)].map((f) => Math.round(TRIP.checkpointCash * payScale(G.z + f * TRIP.length)))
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
const approach = (x, to, rate) => (x < to ? Math.min(to, x + rate) : Math.max(to, x - rate))
const GB = D.gears
const SU = D.susp
const HD = D.head
// A wheel is round: over a hole it rests on whichever of these points along it is
// highest (minus how far the tyre's curve sits above the road there), so small holes
// are bridged and a big one is felt as a drop and a climb out.
const ROLL_R = BUS.wheel.r
const ENV = [0.45, 0.8].map((d) => [d, ROLL_R - Math.sqrt(ROLL_R * ROLL_R - d * d)])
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
  if (pz > roadBlockZ) return false // a bandit roadblock not cleared yet (hazards.js)
  if (pz > roadEnd - 1) return false // the prison gate
  // Off the road the bus may go anywhere on the land (grass, fields, sand, snow, up the
  // hills) out to the valley walls; a stop's lot keeps its buildings solid, so do the
  // side roads' buildings, and a rockslide blocks its lane (routepath.js rockAt).
  // Guard rails, trees, rocks and poles are checked for the whole body in valid().
  if (Math.abs(crossOffset(px, pz)) > OFF_LIMIT) return false
  if (rockAt(px, pz)) return false
  if (lotZone(px, pz)) return lotDrivable(px, pz)
  return !sideSolidAt(px, pz)
}
const OFF_LIMIT = TERRAIN.cols[TERRAIN.cols.length - 1] - 30 // m from the centreline: the edge of the land
// Route z the bus may not pass (a bandit roadblock not cleared yet), or Infinity.
let roadBlockZ = Infinity

export function createTrip(workshop, ride, deps) {
  const { sfx } = deps
  const toast = (text, kind) => deps.hud?.toast(text, kind) // the HUD is created after the trip
  const bus = { x: 0, z: 0, h: 0, y: 0, pitch: 0, roll: 0, grade: 0, speed: 0, steer: 0, angle: 0, ax: 0, ay: 0, yawRate: 0 }
  // Drivetrain and tyres: pedals (0..1, eased), the automatic gearbox, how far past
  // the tyres' grip a bend is (`slip`), and the sprung body (suspension.js).
  const dt_ = { thr: 0, brk: 0, gear: 0, shift: 0, rpm: GB.idle, slip: 0, reverse: false, stopped: true, moved: 0 }
  const susp = createSuspension()
  const wheelG = [0, 0, 0, 0]
  let suspX = NaN
  let suspZ = NaN
  const tyreHitAt = [0, 0, 0, 0]
  let holeToast = false
  // The driver's head on the seat: sways against the bus's accelerations (bus-frame metres).
  const head = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 }
  let buzz = 0 // road noise level in the cab (audio only), 0..1
  let vertA = 0 // smoothed vertical acceleration at the driver's seat
  // Things that swing in the cab (straps: a pendulum; the bobblehead: a spring), and the
  // camera's lean into a turn.
  const swing = { f: 0, vf: 0, s: 0, vs: 0, nx: 0, vnx: 0, nz: 0, vnz: 0 }
  let turnLook = 0
  // What the bus effects read (busfx.js): counters tick on each event.
  const fx = { shiftSeq: 0, hitSeq: 0, hitWheel: 0, hitK: 0, crashSeq: 0, crashK: 0, crashSide: 1, slip: 0, thr: 0, rpm: 0, launch: 0 }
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
  // The shared team ride (crew.js): `crew.following` = a teammate's client drives this bus, and
  // changes made here (fuel, repairs) are sent to it as well.
  const crew = deps.crew
  const following = () => !!crew?.following && onRoad()
  const share = (op, a, b) => following() && crew.sendOp(op, a, b)
  const sharedFuel = {
    get gallons() {
      return fuel.gallons
    },
    get frac() {
      return fuel.frac
    },
    get empty() {
      return fuel.empty
    },
    get reserve() {
      return fuel.reserve
    },
    get unlimited() {
      return fuel.unlimited
    },
    get space() {
      return fuel.space
    },
    add(g) {
      share('fuelAdd', g)
      return fuel.add(g)
    },
    set(g) {
      share('fuelSet', g)
      fuel.set(g)
    },
    setUnlimited() {
      share('fuelUnlimited')
      fuel.setUnlimited()
    },
  }
  let simT = 0 // s of physics, stamped on the snapshots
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
    <div class="to-title"></div>
    <div class="to-body">Drive the bus to the <b>State Prison</b>.</div>
    <div class="to-row"><span>Distance</span><b>${TRIP.displayMiles} mi</b></div>
    <div class="to-row"><span>Pay</span><b>Big payout at the prison: per prisoner + stars</b></div>
    <div class="to-row"><span>Checkpoints</span><b>${TRIP.checkpoints.length} × $${CP_PAY[0]}–$${CP_PAY[1]} per prisoner (more further on)</b></div>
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

  const vignette = document.createElement('div')
  vignette.className = 'speed-vignette'
  vignette.style.opacity = '0'
  document.body.appendChild(vignette)
  let lastVig = 0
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
    if (ordering) {
      // The mode can change between trips (the Create Lobby panel) without a reload.
      const tag = runMode().tag
      const title = `NEW ORDER${tag ? ` · ${tag}` : ''}`
      const el = order.querySelector('.to-title')
      if (el.textContent !== title) el.textContent = title
    }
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
  // The road's own slope under the bus (no potholes): the grade that pulls it back on a
  // climb, and the rest pose; the sprung body (suspension.js) rides on top of it.
  function settle() {
    const fx = Math.sin(bus.h)
    const fz = Math.cos(bus.h)
    const yf = smoothGroundY(bus.x + fx * AXLE_F, bus.z + fz * AXLE_F)
    const yr = smoothGroundY(bus.x + fx * AXLE_R, bus.z + fz * AXLE_R)
    // Bus-local +X (the driver's side) in route space is (cos h, -sin h).
    const yl = smoothGroundY(bus.x + fz * TRACK, bus.z - fx * TRACK)
    const yd = smoothGroundY(bus.x - fz * TRACK, bus.z + fx * TRACK)
    bus.grade = (yf - yr) / (AXLE_F - AXLE_R)
    bus.y = yr - AXLE_R * bus.grade + BUS.lift // the line between the axles, at the bus origin, plus the body's ride height
    bus.pitch = -Math.atan(bus.grade) // nose up = negative turn about the bus's x
    bus.roll = Math.atan((yl - yd) / (2 * TRACK)) // +X side up = positive turn about z
  }
  // Ground under each wheel (into out): the road (potholes and all, bridged by the
  // tyre's curve) plus the surface's roughness: fine on tarmac, coarse on gravel and dirt.
  function wheelGround(out) {
    const fx = Math.sin(bus.h)
    const fz = Math.cos(bus.h)
    for (let i = 0; i < 4; i++) {
      const a = WHEEL_A[i]
      const sx = WHEEL_S[i]
      const px = bus.x + fx * a + fz * sx
      const pz = bus.z + fz * a - fx * sx
      let g = groundY(px, pz)
      for (const [d, lift] of ENV) {
        g = Math.max(g, groundY(px + fx * d, pz + fz * d) - lift, groundY(px - fx * d, pz - fz * d) - lift)
      }
      const amp = pz <= G.z || onTarmac(px, pz) ? SU.rough[0] : onSideRoad(px, pz) ? SU.rough[2] : SU.rough[1]
      const k = 1 / SU.roughW
      if (amp > 0) g += amp * roadNoise(px * k, pz * k)
      out[i] = g
    }
    return out
  }
  // Steps the sprung body dt s (resets it at rest when the bus was moved, not driven).
  function stepBody(dt) {
    wheelGround(wheelG)
    if (!susp.ready || Math.hypot(bus.x - suspX, bus.z - suspZ) > 6) susp.reset(wheelG)
    else susp.step(dt, wheelG, bus.ax, bus.ay)
    suspX = bus.x
    suspZ = bus.z
  }
  // Recomputes the pose (busQ, bus.y) and the seat pin from bus.x / z / h.
  function place() {
    settle()
    if (!susp.ready || Math.hypot(bus.x - suspX, bus.z - suspZ) > 6) {
      // Placed, not driven (parked, warped): the body sits at rest on its wheels.
      wheelGround(wheelG)
      susp.reset(wheelG)
      suspX = bus.x
      suspZ = bus.z
    }
    const sb = susp.body
    bus.y = sb.y
    bus.pitch = -Math.atan(sb.p)
    bus.roll = Math.atan(sb.r)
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
    if (z <= G.z) return true
    // Guard rails: the body may not straddle a railed stretch (no part of it on the other
    // side of the rail from its middle).
    const inside = Math.abs(crossOffset(x, z)) < TRIP.rail
    for (const [a, s] of SAMPLES) {
      const pz = z + fz * a - fx * s
      const u = crossOffset(x + fx * a + fz * s, pz)
      if (Math.abs(u) < TRIP.rail !== inside && pz > G.z + 6 && railAt(pz, Math.sign(u))) return false
    }
    // Trees, cacti, big rocks and poles under the body.
    return !obstacleInRect(x, z, h, BUS.z0 - 0.3, NOSE, HW + 0.05, null)
  }

  function park() {
    bus.x = WORKSHOP.bus.x
    bus.z = WORKSHOP.bus.z
    bus.h = 0
    bus.speed = bus.steer = bus.angle = bus.ax = bus.ay = bus.yawRate = 0
    dt_.thr = dt_.brk = dt_.gear = dt_.shift = dt_.slip = 0
    dt_.rpm = GB.idle
    susp.invalidate()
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
      // Checkpoint pay: TRIP.checkpointCash for each prisoner aboard (an empty bus gets none),
      // x the hazard pay there (areas.js payScale: the harder road further on pays more).
      const pay = Math.round(TRIP.checkpointCash * payScale(G.z + TRIP.checkpoints[passed - 1] * TRIP.length)) * occupied.size
      if (pay) deps.earn ? deps.earn(pay) : addCash(pay)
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
      crew?.claimWheel(true)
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
    if (spot.driver) crew?.claimWheel(false)
    spot = null
    ordering = false
    setUi()
    deps.onExit({ x: tmp.x, y: tmp.y, z: tmp.z, facing: bus.h })
  }
  function accept() {
    if (!ordering) return
    const notYet = deps.canAccept?.() || crew?.blocker() // the depot tutorial; a team: all aboard
    if (notYet) {
      sfx.error()
      toast(notYet, 'bad')
      return
    }
    sfx.click()
    ordering = false
    setOff()
  }
  // The order is taken (here, or by the teammate at the wheel): the bus is on the road.
  function setOff() {
    sfx.engineStart()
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
    toast('Drive the bus to the prison!', 'good')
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
    const v0 = bus.speed
    let v = v0
    const grip = deps.grip?.() ?? 1 // weather.js: a slick road
    const offRoad = bus.z < G.z ? true : Math.abs(bus.x - centerX(bus.z)) > TRIP.roadHalf + TRIP.shoulder * 0.5

    // --- Pedals: the stick asks, the feet ease onto the pedals ---
    // W: throttle (brakes first while rolling back), S: brakes (reverse once stopped).
    let wantT = 0
    let wantB = 0
    let reverse = false
    if (!driver) wantB = 0.6 // nobody driving (or arrived): brake to a stop
    else if (throttle > 0.1) {
      if (v < -0.3) wantB = throttle
      else wantT = throttle
    } else if (throttle < -0.1) {
      if (v > 0.3) wantB = -throttle
      else {
        wantT = -throttle
        reverse = true
      }
    } else if (Math.abs(v) < 0.6) wantB = 1 // stopped with the pedals off: the bus-stop brake holds it (even on a hill)
    if (!running) {
      // No engine (out of fuel): the brakes still work, nothing drives the wheels.
      wantT = 0
    } else if (fuel.reserve && wantT > 0) {
      // Nearly dry: the engine coughs, the power cuts in and out.
      sputter += dt
      if (Math.sin(sputter * 4.6) + Math.sin(sputter * 11.3) < -0.4) wantT *= 0.1
    }
    const P = D.pedal
    dt_.thr = approach(dt_.thr, wantT, (wantT > dt_.thr ? P.up : P.down) * dt)
    dt_.brk = approach(dt_.brk, wantB, (wantB > dt_.brk ? P.brakeUp : P.down) * dt)
    dt_.reverse = reverse

    // --- Gearbox: an automatic, shifting on the rpm; a shift cuts the power for a beat ---
    const fwd = Math.max(0, v)
    if (dt_.shift > 0) dt_.shift -= dt
    else if (!reverse) {
      const rpmNow = (fwd / GB.top[dt_.gear]) * GB.redline
      if (dt_.gear < GB.top.length - 1 && (rpmNow > GB.redline * 0.99 || (rpmNow > GB.up && dt_.thr > 0.05))) {
        dt_.gear++
        dt_.shift = GB.shift
        if (driver && dt_.thr > 0.3) {
          sfx.shift?.(dt_.thr)
          fx.shiftSeq++
          head.vz += 0.06 * dt_.thr // the shift nudges you forward as the power drops
        }
      } else if (dt_.gear > 0 && rpmNow < GB.down) {
        dt_.gear--
        dt_.shift = GB.shift * 0.4
      }
    }
    if (reverse || v < 0) dt_.gear = 0
    const g = dt_.gear
    // Engine speed: from the wheels in gear, or revving against the torque converter pulling away.
    const wheelRpm = (Math.abs(v) / GB.top[g]) * GB.redline
    const launch = GB.idle + dt_.thr * (GB.up - GB.idle) * 0.55
    const rpmT = Math.max(GB.idle, wheelRpm, Math.abs(v) < GB.top[0] * 0.6 ? launch : 0)
    dt_.rpm += (Math.min(GB.redline * 1.04, rpmT) - dt_.rpm) * damp(dt_.shift > 0 ? 6 : 14, dt)
    const r01 = Math.min(1, Math.max(0, (dt_.rpm - GB.idle) / (GB.redline - GB.idle)))
    // Torque: fullest in the middle of the rev range, tailing off near the redline.
    const torque = (0.8 + 0.2 * Math.sin(Math.PI * Math.min(1, r01 * 1.15))) * (r01 > 0.96 ? 0.55 : 1)
    const power = dt_.shift > 0 ? GB.cut : 1

    // --- Longitudinal forces ---
    if (reverse) v = Math.max(-D.reverseSpeed, v - D.accel * 0.6 * dt_.thr * dt)
    else v += D.accel * GB.pull[g] * torque * power * dt_.thr * dt
    // Brakes, as strong as the tyres can grip.
    const brakeA = D.brake * dt_.brk * (0.45 + 0.55 * grip) * (offRoad ? 0.8 : 1)
    v -= Math.sign(v) * Math.min(Math.abs(v), brakeA * dt)
    // Rolling drag, air drag and engine braking off the throttle.
    const engineBrake = running && dt_.thr < 0.05 && v > 1 ? D.engineBrake * r01 : 0
    const drag = (offRoad ? D.coast * 3 : D.coast) + D.aero * v * v + engineBrake
    v -= Math.sign(v) * Math.min(Math.abs(v), drag * dt)
    // Hills: gravity along the slope (the held brake keeps a stopped bus where it is).
    const held = dt_.brk > 0.5 && Math.abs(v) < 0.4
    if (!held) v -= 9.8 * D.gradePull * bus.grade * dt
    // Caps: off the tarmac, a steep climb, a worn bus, flats, the weather.
    const climb = v > 0 ? Math.max(0, bus.grade) : Math.max(0, -bus.grade)
    const flatN = (cond.tyres[0] <= 0) + (cond.tyres[1] <= 0) + (cond.tyres[2] <= 0) + (cond.tyres[3] <= 0)
    const cap = (offRoad ? D.offRoadSpeed : D.maxSpeed) * (1 - D.climbSlow * climb) * condCap() * Math.max(0.3, 1 - HAZARDS.flatSlow * flatN) * grip
    if (v > cap) v = Math.max(cap, v - D.brake * 0.4 * dt)
    // A tutorial road task ahead: the bus brakes by itself so it stops just short of it.
    if (v > 0 && roadBlockZ < Infinity) {
      const room = roadBlockZ - (bus.z + Math.cos(bus.h) * NOSE) - 0.3
      const vmax = Math.sqrt(2 * D.brake * 0.7 * Math.max(0, room))
      if (v > vmax) v = vmax
    }
    bus.speed = v
    // Coming to a stop after a run: the air brakes sigh.
    if (Math.abs(v) > 4) dt_.stopped = false
    else if (!dt_.stopped && Math.abs(v) < 0.15) {
      dt_.stopped = true
      if (phase === 'trip') sfx.airBrake?.()
    }

    // --- Steering and grip ---
    // Less lock at speed; the wheel eases toward the stick and springs back to centre when let go.
    // A flat on one side pulls the bus that way (tyres 0 / 2 on the driver's side, +X: a left pull).
    const pull = ((cond.tyres[1] <= 0) + (cond.tyres[3] <= 0) - (cond.tyres[0] <= 0) - (cond.tyres[2] <= 0)) * HAZARDS.flatPull * Math.min(1, Math.abs(v) / 8)
    const target = Math.max(-1, Math.min(1, steerIn + (driver ? pull : 0))) * (1 - 0.45 * Math.min(1, Math.abs(v) / D.maxSpeed))
    const rate = Math.abs(steerIn) < 0.05 ? D.centerRate : D.steerRate
    bus.steer += (target - bus.steer) * Math.min(1, rate * dt)
    bus.angle = bus.steer * D.maxSteer
    // The turn the wheels ask for, limited by the tyres' sideways grip: past it the
    // bus washes wide (understeer) and the tyres squeal. The heavy body follows the
    // wheels into the turn a beat late.
    const curve = Math.tan(bus.angle) / D.wheelBase
    const gripLat = D.grip * grip * (offRoad ? D.offRoadGrip : 1) * (0.55 + 0.45 * Math.min(1, tyreAvg() / 60))
    const want = v * v * Math.abs(curve)
    let curveEff = curve
    dt_.slip = 0
    if (want > gripLat && v * v > 1) {
      curveEff = (Math.sign(curve) * (gripLat + (want - gripLat) * D.slide)) / (v * v)
      dt_.slip = Math.min(1.5, (want - gripLat) / gripLat)
    }
    bus.yawRate += (v * curveEff - bus.yawRate) * Math.min(1, dt / D.yawLag)
    // Right steer turns the heading clockwise from above (facing decreases).
    const nh = bus.h - bus.yawRate * dt
    const nx = bus.x + Math.sin(nh) * v * dt
    const nz = bus.z + Math.cos(nh) * v * dt
    let crash = 0
    if (v > 0 && nz + Math.cos(nh) * NOSE > roadBlockZ) {
      // A tutorial road task ahead (tutorial.js): the bus stops dead in front of it.
      if (v > 3) {
        sfx.bump(Math.min(1, v / 18))
        shake = Math.min(1, v / 14)
      }
      knock(v)
      crash = v
      bus.speed = 0
    } else if (Math.abs(v) > 0.5 && inRocks(nx, nz, nh) && !inRocks(bus.x, bus.z, bus.h)) {
      // Into a rockslide: a crash, the bus bounces back.
      sfx.bump(Math.min(1, Math.abs(v) / 14))
      shake = Math.min(1, Math.abs(v) / 10)
      knock(Math.abs(v))
      crash = v
      bus.speed = -v * 0.15
    } else if (valid(nx, nz, nh)) {
      bus.x = nx
      bus.z = nz
      bus.h = nh
    } else if (valid(bus.x, bus.z, nh)) {
      // Blocked ahead but free to turn: a glancing blow (a rail at a shallow angle, a
      // tree off one corner). The bus scrapes, loses most of its speed and can steer away.
      bus.h = nh
      if (Math.abs(v) > 1.5) {
        sfx.bump(Math.min(1, Math.abs(v) / 22))
        shake = Math.max(shake, Math.min(0.7, Math.abs(v) / 20))
        knock(v * 0.7)
        crash = v * 0.6
      }
      bus.speed = v * 0.35
    } else if (!valid(bus.x, bus.z, bus.h)) {
      // Already somewhere it may not be (placed on a tree, a warp, a respawn): let it drive out.
      bus.x = nx
      bus.z = nz
      bus.h = nh
    } else {
      if (Math.abs(v) > 3) {
        sfx.bump(Math.min(1, Math.abs(v) / 18))
        shake = Math.min(1, Math.abs(v) / 14)
      }
      knock(v)
      crash = v
      bus.speed = -v * 0.2
      bus.yawRate *= 0.3
    }
    if (crash && Math.abs(crash) > 2) {
      // The body lurches on its springs: nose down, rocked to one side; the driver is thrown forward.
      const k = Math.min(1, Math.abs(crash) / 20)
      susp.kick(0.25 * k, -Math.sign(crash) * 0.05 * k, (Math.random() - 0.5) * 0.08 * k)
      head.vz += Math.sign(crash) * 0.9 * k
      head.vy += 0.5 * k
      fx.crashSeq++
      fx.crashK = k
      fx.crashSide = bus.x > centerX(bus.z) ? 1 : -1
    }
    fx.slip = dt_.slip
    fx.thr = dt_.thr
    fx.launch = driver && dt_.thr > 0.6 && Math.abs(v) < 4 ? 1 : 0
    // Forward and sideways acceleration for the sprung body and the driver's head.
    // Smoothed (a step's raw speed change is jumpy: pedals, caps, gear shifts), so the
    // body, the head and the FOV move smoothly and never vibrate.
    const axRaw = Math.max(-30, Math.min(30, (bus.speed - v0) / dt))
    bus.ax += (axRaw - bus.ax) * (crash ? 1 : damp(6, dt))
    bus.ay = -bus.speed * bus.yawRate // + toward +X: a right turn throws the body out to +X
    // Tyres wear with the distance (faster when they slide).
    const worn = (Math.abs(bus.speed) * dt * CD.tyreWearPerKm * (1 + dt_.slip * 3)) / 1000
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
  // After the body has moved: a wheel punched up hard (out of a pothole, over a rock
  // edge) thumps through the cab, and at speed it wears that tyre.
  function bodyHits() {
    let worst = 0
    let wi = 0
    for (let i = 0; i < 4; i++) {
      if (susp.hit[i] > worst) {
        worst = susp.hit[i]
        wi = i
      }
    }
    if (worst < SU.hit) return
    const k = Math.min(1, (worst - SU.hit) / 3.5 + 0.25)
    sfx.thud?.(k)
    head.vy -= 0.35 * k // the seat drops away and comes back up
    swing.vnx += (Math.random() - 0.5) * 6 * k
    swing.vnz += (Math.random() - 0.5) * 6 * k
    fx.hitSeq++
    fx.hitWheel = wi
    fx.hitK = k
    const v = Math.abs(bus.speed)
    const now = performance.now() / 1000
    if (v > POTHOLES.wearFrom && now - tyreHitAt[wi] > 0.4) {
      tyreHitAt[wi] = now
      cond.tyres[wi] = Math.max(0, cond.tyres[wi] - POTHOLES.wear * (v - POTHOLES.wearFrom) * 0.25)
      if (tyreAvg() < CD.low && !condWarned.tyres) checkCondition()
      if (!holeToast && atWheel()) {
        holeToast = true
        toast('Pothole! Hitting them fast wears the tyres. Slow down or steer round them.', 'bad')
      }
    }
  }
  // The driver's head sways against the cab's accelerations (a spring on the seat),
  // and the road and engine buzz through the cab.
  // Per physics tick: what the driver's head and the swinging things feel (bus frame).
  // The springs themselves run per drawn frame (feelFrame), so they never stair-step.
  const feelIn = { hx: 0, hy: 0, hz: 0, g: 9.8, fwd: 0, side: 0, ap: 0, ar: 0 }
  function cabFeel(dt) {
    const sb = susp.body
    const C0 = TRIP.cockpit.pos
    // Accelerations at the driver's seat: forward, sideways and up (smoothed: the road's
    // texture never reaches the eyes as a buzz).
    const az = bus.ax + sb.ap * C0[1] * 0.6
    const axs = bus.ay - sb.ar * C0[1] * 0.6
    vertA += (sb.ay + sb.ap * C0[2] + sb.ar * C0[0] - vertA) * damp(8, dt)
    const k = damp(10, dt)
    feelIn.hx += (-HD.k * axs - feelIn.hx) * k
    feelIn.hy += (-HD.k * 0.6 * vertA - feelIn.hy) * k
    feelIn.hz += (-HD.k * az - feelIn.hz) * k
    // Swinging things feel the bus's acceleration and the tilt of the cab (gravity leans them
    // back on a climb, out on a banked road) and the bumps (heavier, lighter gravity).
    feelIn.g += (Math.max(2, 9.8 + sb.ay) - feelIn.g) * k
    feelIn.fwd += (bus.ax + 9.8 * Math.sin(-bus.pitch) - feelIn.fwd) * k
    feelIn.side += (bus.ay + 9.8 * Math.sin(bus.roll) - feelIn.side) * k
    feelIn.ap += (sb.ap - feelIn.ap) * k
    feelIn.ar += (sb.ar - feelIn.ar) * k
    const v = Math.abs(bus.speed)
    const offRoad = bus.z < G.z || !onTarmac(bus.x, bus.z)
    buzz = Math.min(1, (v / D.maxSpeed) * (offRoad ? 1.8 : 1))
  }
  // Per drawn frame: the driver's head on its spring, the straps and the bobblehead.
  function feelFrame(frameDt) {
    const n = Math.max(1, Math.ceil(frameDt / (1 / 120)))
    const dt = Math.min(0.1, frameDt) / n
    const w = Math.PI * 2 * HD.hz
    const c = 2 * HD.damp * w
    const L = 0.42 // strap length (m)
    const wb = Math.PI * 2 * 2.6
    const f = feelIn
    for (let i = 0; i < n; i++) {
      head.vx += (w * w * (f.hx - head.x) - c * head.vx) * dt
      head.vy += (w * w * (f.hy - head.y) - c * head.vy) * dt
      head.vz += (w * w * (f.hz - head.z) - c * head.vz) * dt
      head.x = Math.max(-HD.max, Math.min(HD.max, head.x + head.vx * dt))
      head.y = Math.max(-HD.max, Math.min(HD.max, head.y + head.vy * dt))
      head.z = Math.max(-HD.max, Math.min(HD.max, head.z + head.vz * dt))
      swing.vf += ((-f.g * Math.sin(swing.f) + f.fwd * Math.cos(swing.f)) / L - 1.1 * swing.vf) * dt
      swing.vs += ((-f.g * Math.sin(swing.s) - f.side * Math.cos(swing.s)) / L - 1.1 * swing.vs) * dt
      swing.f += swing.vf * dt
      swing.s += swing.vs * dt
      // The bobblehead: a stiff, bouncy spring (tilts back as the bus pulls away).
      swing.vnx += (-wb * wb * swing.nx - 1.6 * swing.vnx - f.fwd * 2.2 + f.ap * 30) * dt
      swing.vnz += (-wb * wb * swing.nz - 1.6 * swing.vnz + f.side * 2.2 + f.ar * 30) * dt
      swing.nx = Math.max(-0.7, Math.min(0.7, swing.nx + swing.vnx * dt))
      swing.nz = Math.max(-0.7, Math.min(0.7, swing.nz + swing.vnz * dt))
    }
    ride.setSwing?.(swing.f, swing.s, swing.nx, swing.nz)
  }
  function stall() {
    running = false
    sfx.stall?.()
    toast('Out of fuel! Refill at a fuel station, or pour a jerry can into the fuel cap (door side).', 'bad')
  }

  // --- Following a teammate's bus (crew.js) --------------------------------
  // One step of the owner's bus: its pose and drivetrain; the body, the cab and the carried
  // riders then work exactly as when driving.
  function follow(s, dt) {
    if (!s) {
      bus.speed = bus.ax = bus.ay = bus.yawRate = 0
      return
    }
    const v0 = bus.speed
    bus.x = s.x
    bus.z = s.z
    bus.h += Math.atan2(Math.sin(s.h - bus.h), Math.cos(s.h - bus.h))
    bus.speed = s.v
    bus.yawRate = s.yr
    bus.steer = s.st
    bus.angle = bus.steer * D.maxSteer
    dt_.thr = s.thr
    dt_.rpm = s.rpm
    dt_.brk = dt_.slip = 0
    bus.ax += (Math.max(-30, Math.min(30, (bus.speed - v0) / dt)) - bus.ax) * damp(6, dt)
    bus.ay = -bus.speed * bus.yawRate
    ride.roll(bus.speed * dt)
    mph = Math.abs(bus.speed) * D.mphPerMs
    ride.setControls(bus.steer, -bus.angle, mph)
  }
  // What the owner's snapshot says about the shared bus: door, engine, fuel, condition, time.
  function adopt(s) {
    running = s.run
    if (s.door !== doorShut) {
      setDoor(s.door)
      sfx.door()
    }
    if (s.unl) fuel.setUnlimited()
    else fuel.set(s.fuel)
    cond.engine = s.eng
    for (let i = 0; i < 4; i++) cond.tyres[i] = s.tyres[i]
    if (cond.cage !== s.cage) setCage(s.cage)
    if (Math.abs((s.day - clock.day) * 24 + s.hours - clock.hours) > 0.05) {
      clock.day = s.day
      clock.hours = s.hours
    }
    checkCondition()
  }
  // The teammate at the wheel took the order: our bus leaves with theirs.
  function joinRide() {
    const s = crew?.following ? crew.busLatest : null
    if (!s || s.ph === 'parked' || (phase !== 'off' && phase !== 'parked')) return
    if (phase === 'off') deps.onTeamDrive?.() // still in the depot job: it is left behind
    if (phase !== 'parked') return
    if (spot?.driver) standUp()
    ordering = false
    setOff()
  }
  // A teammate changed the shared bus; we own it.
  crew?.onOp((op, a, b) => {
    if (!onRoad()) return
    if (op === 'fuelAdd') fuel.add(Math.max(0, a))
    else if (op === 'fuelSet') fuel.set(Math.max(0, a))
    else if (op === 'fuelUnlimited') fuel.setUnlimited()
    else if (op === 'cage') setCage(a)
    else if (op === 'fix') {
      if (a === 10) cond.engine = b
      else if (a >= 0 && a < 4) cond.tyres[a] = b
    }
    fuelShown = ''
    checkCondition()
  })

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
    simT += step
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
      const theirs = following()
      const s = theirs ? crew.sample(step) : null
      for (let left = theirs ? step : dt; left > 1e-6; left -= MAX_STEP) {
        const h = Math.min(MAX_STEP, left)
        if (theirs) follow(s, h)
        else drive(h)
        settle()
        stepBody(h)
        bodyHits()
        cabFeel(h)
        if (phase === 'trip' && (theirs ? s && s.ph === 'arrived' : bus.z + NOSE > roadEnd - 4)) arrive()
      }
      if (s) adopt(s)
      place()
      ride.setWheelDrop?.(susp.drop)
      if (riding) carryPlayer(carry, bus.h - h0)
      syncBody()
      // Get off anywhere: once the bus has stood still a moment the door opens; it shuts as it moves off.
      if (phase === 'trip' && !theirs) {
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
  const headPos = [0, 0, 0]
  function cockpitLook() {
    const yaw = baseYaw + view.yaw + turnLook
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
    // Drivers look into a bend: the view leads the turn a little (right turn = yaw right).
    const lead = phase === 'trip' ? Math.max(-0.16, Math.min(0.16, -bus.yawRate * 0.9)) : 0
    turnLook += (lead - turnLook) * damp(2.5, dt)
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
      // First person from the driver's seat, riding the sprung body (it turns, pitches and
      // rolls with it), the head swaying on the seat against the bus's accelerations.
      headPos[0] = C.pos[0] + head.x
      headPos[1] = C.pos[1] + head.y
      headPos[2] = C.pos[2] + head.z
      toView(headPos, camPos)
      const lk = cockpitLook()
      lk[0] += head.x
      lk[1] += head.y
      lk[2] += head.z
      toView(lk, camLook)
      // Wider with speed, and a kick as the bus surges forward (a shrink as it brakes hard).
      const sp = Math.min(1, Math.abs(bus.speed) / D.maxSpeed)
      fov = 72 + 7 * sp * sp + Math.max(-1.5, Math.min(2, bus.ax * 0.25))
    }
    camera.position.copy(camPos)
    const tNow = performance.now()
    if (shake > 0) {
      shake = Math.max(0, shake - dt * 2.5)
      camera.position.y += Math.sin(tNow * 0.022) * shake * 0.035 // a slow lurch, not a rattle
    }
    // The head leans with its sway (a little roll as the body throws it sideways).
    camera.up.set(ordering ? 0 : head.x * HD.tilt, 1, 0).applyQuaternion(viewQ)
    camera.lookAt(camLook)
    camera.up.set(0, 1, 0)
    // Speed vignette (level.css .speed-vignette): the edges close in at speed.
    const vig = !ordering && phase === 'trip' ? Math.max(0, Math.min(1, (Math.abs(bus.speed) - 12) / 16)) : 0
    if (Math.abs(vig - lastVig) > 0.02) {
      lastVig = vig
      vignette.style.opacity = (vig * 0.55).toFixed(3)
    }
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
    // Bus effects (busfx.js): event counters, slip, pedals.
    get fx() {
      return fx
    },
    // Dev: the sprung body and the driver's head (smoothness checks).
    get debugRide() {
      return { y: susp.body.y, p: susp.body.p, r: susp.body.r, hy: head.y, hz: head.z, hx: head.x, ax: bus.ax, vy: viewP.y }
    },
    // How the bus is going (busfx.js): speed m/s, the engine running.
    get running() {
      return running && onRoad()
    },
    // Wheel i (suspension.js order) where it meets the ground, in scene coords (into v).
    wheelWorld(i, v) {
      return toWorld([WHEEL_S[i], -BUS.lift + 0.15 - susp.drop[i], WHEEL_A[i]], v)
    },
    // Is route-space point under wheel i on the tarmac? (+ its route x / z into out)
    wheelRoute(i, out) {
      const fx_ = Math.sin(bus.h)
      const fz_ = Math.cos(bus.h)
      out.x = bus.x + fx_ * WHEEL_A[i] + fz_ * WHEEL_S[i]
      out.z = bus.z + fz_ * WHEEL_A[i] - fx_ * WHEEL_S[i]
      return out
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
    fuel: sharedFuel,
    // The shared ride (crew.js): a teammate drives this bus.
    get following() {
      return following()
    },
    // The bus as its owner sends it to the team (null while it is still in the depot).
    snapshot() {
      if (phase !== 'trip' && phase !== 'arrived' && phase !== 'done') return null
      return {
        t: simT, ph: phase === 'trip' ? 'trip' : 'arrived', x: bus.x, z: bus.z, h: bus.h, v: bus.speed, yr: bus.yawRate, st: bus.steer,
        thr: dt_.thr, rpm: dt_.rpm, door: doorShut, run: running, fuel: fuel.unlimited ? 0 : fuel.gallons, unl: fuel.unlimited,
        eng: cond.engine, tyres: cond.tyres, cage: cond.cage, day: clock.day, hours: clock.hours,
      }
    },
    // The seat this player is in (SEATS index, -1 on foot), and this frame's drawn bus pose.
    get seatIndex() {
      return spot ? SEATS.indexOf(spot) : -1
    },
    viewQuat: viewQ,
    toView(p, v) {
      return toView([p.x, p.y, p.z], v)
    },
    // The cabin's group (bus frame) and seat i's spot, for prisoners breaking free (combat.js).
    get rideRoot() {
      return ride.root
    },
    // A teammate sits there (crew.js).
    seatBusy(i) {
      return !!crew?.seatTaken(i)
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
    setCage(v) {
      share('cage', v)
      setCage(v)
    },
    // A bandit roadblock ahead (hazards.js): the bus stops short of route z (null = none).
    setHazardBlock(z) {
      roadBlockZ = z ?? Infinity
    },
    // Tyre i (0 FL, 1 FR, 2 RL, 3 RR) goes flat (a spike strip, thieves).
    // Spikes (or thieves, `take`) on tyre i: 'flat', 'runflat' (a Run-Flat Tyre holds at
    // UPGRADES runflat.tyre) or false (nothing more to lose).
    puncture(i, take = false) {
      const rf = !take && hasUpgrade('runflat') ? upgrade('runflat').tyre : 0
      if (following() || cond.tyres[i] <= rf) return false // the owner's wheels do the hitting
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
      if (part === 'cage') share('cage', to)
      else share('fix', part === 'engine' ? 10 : part, to)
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
      if (following()) return // not ours to move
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
      setRoadNoise(0, 0) // leaving mid-drive must not carry the tyre roar into the lobby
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
          if (occupied.has(si) || crew?.seatTaken(si) || (st.driver && crew?.wheelTaken)) continue // taken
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
      joinRide()
      if (spot?.driver && crew?.wheelTaken) {
        toast('A teammate got to the wheel first.', 'bad')
        standUp()
      }
      if (spot?.driver) crew?.claimWheel(true)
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
        if (!running && !fuel.empty && phase === 'trip' && !following()) {
          running = true
          sfx.engineStart()
        }
        if (running && !lowWarned && fuel.frac < FUEL.low) {
          lowWarned = true
          toast('Fuel low! Look out for a fuel station (or use a jerry can).', 'bad')
        } else if (fuel.frac > FUEL.low + 0.05) lowWarned = false
        updateFuelUi()
      }
      if (onRoad()) feelFrame(dt)
      // Something to stand on beside the road once the player is off the bus (or about to step off).
      patch.update(onRoad() && !spot && (!aboard() || Math.abs(bus.speed) < 2), player.position.x + origin.x - O.x, player.position.z + origin.z - O.z)
      if (phase === 'arrived' && (arriveTimer += dt) > 3) {
        phase = 'done'
        deps.onArrive()
      }
      // Engine note: idling once the order is taken, rising with speed (silent when out of fuel).
      // The note follows the rpm (it climbs through each gear and drops at every shift),
      // and the throttle loads it.
      if (onRoad() && running) {
        engineOn = true
        setEngineDrive(Math.min(1, Math.max(0, (dt_.rpm - GB.idle) / (GB.redline - GB.idle))), dt_.thr)
      } else if (engineOn) {
        engineOn = false
        setEngineDrive(null)
      }
      // Tyre roar from the road under you (louder off the tarmac) and a squeal when they slide.
      const inside = onRoad() && (!!spot || aboard())
      const squeal = Math.min(1, dt_.slip * 1.4) + (dt_.brk > 0.85 && Math.abs(bus.speed) > 7 ? 0.25 : 0)
      setRoadNoise(inside ? buzz : 0, inside ? Math.min(1, squeal) : 0)
      // The gate boom lifts as the bus comes up to it.
      workshop.setGate?.(phase === 'trip' && bus.z + NOSE > G.z - 30 && bus.z + BUS.z0 < G.z + 10 ? 1 : 0, dt)
      if (!this.seated) return false
      updateCam(camera, dt)
      return true
    },
  }
}
