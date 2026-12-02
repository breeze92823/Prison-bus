import { BoxGeometry, CircleGeometry, ConeGeometry, Group, Mesh, MeshStandardMaterial, PlaneGeometry, Vector3 } from 'three'
import { FUEL, TOOLS, TRIP, TUTORIAL, WORKSHOP } from '../config.js'
import { bake } from '../bake.js'
import { solidBox } from '../propkit.js'
import { block, box, cyl, mat } from '../lobby/kit.js'
import { createEmitter } from '../lobby/particles.js'
import { addCash, addItem, grantTool, ownsTool } from '../economy.js'
import { origin } from '../origin.js'
import { centerX } from './routepath.js'
import { CAGE_WELD } from './ridebus.js'
import { createGuide } from './guide.js'
import { toolModel } from './repair.js'

// The depot tutorial's second half (GAME_DESIGN.md section 1), once repair.js has
// the bus back on its wheels. Each task teaches a tool that stays in the hotbar:
//   cage     take the Welder from the tool cart, walk into the bus and, with it
//            selected, hold E at the broken bars behind the driver's seat.
//   fuel     take the jerry can from the cart and pour it into the fuel cap (door
//            side; station.js does the pouring): the depot then tops the tank off.
//   road     the way out is washed out (the bus cannot pass a task until it is done;
//            trip.setRoadBlock): fill 3 potholes (Shovel: scoop gravel from the pile,
//            hold E at a hole), rebuild the bridge (carry 4 bundles of planks from the
//            stack to the gaps) and cut the fallen tree twice (Axe) so the middle rolls
//            off the road. Then the road is open (TUTORIAL.reward).
// ACCEPT on the order card is held back (deps.canAccept in trip.js) until the cage
// and the fuel are done; the road tasks are done on the way out (the door opens
// whenever the bus stands still). Props are set-local in the workshop root (route
// space = set-local, so road points are centerX(z) + u); the player's set-local
// position adds the floating origin back.
//   deps: { scene, workshop, trip, ride, cart (repair.js cart tools), sfx, hud, held(), selectTool(id) }
const O = WORKSHOP.origin
const T = TUTORIAL
const rx = (z, u) => centerX(z) + u
// Emitters are scene children the floating origin moves: fire at a scene point.
const fireAt = (em, x, y, z) => em.fire(x - em.points.position.x, y, z - em.points.position.z)

export function createTutorial(deps) {
  const { workshop, trip, ride, cart, sfx, hud } = deps
  const root = workshop.root
  const statics = new Group()

  // --- Potholes, gravel pile, shovel ---
  const P = T.potholes
  const holeMat = new MeshStandardMaterial({ color: '#2b211a', roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })
  const fillMat = new MeshStandardMaterial({ color: '#8d877c', roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })
  const rimMat = new MeshStandardMaterial({ color: '#4a3e33', roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  const holes = P.holes.map((h) => {
    const x = rx(h.z, h.u)
    const g = new Group()
    const rim = new Mesh(new CircleGeometry(1.7, 14), rimMat)
    const pit = new Mesh(new CircleGeometry(1.35, 12), holeMat)
    const fill = new Mesh(new CircleGeometry(1.4, 12), fillMat)
    for (const m of [rim, pit, fill]) {
      m.rotation.x = -Math.PI / 2
      m.receiveShadow = true
      g.add(m)
    }
    rim.position.y = 0.035
    pit.position.y = 0.04
    fill.position.y = 0.045
    g.position.set(x, 0, h.z)
    g.rotation.y = h.z * 1.7
    root.add(g)
    return { x, z: h.z, pit, fill, done: false }
  })
  const gravel = { x: rx(P.gravel.z, P.gravel.u), z: P.gravel.z }
  cyl(statics, 0.4, 2.6, 1.5, mat('#8d877c', { roughness: 1 }), gravel.x, 0.72, gravel.z, { seg: 9 })
  const shovel = toolModel('shovel')
  shovel.position.set(gravel.x + 1.2, 0.5, gravel.z - 0.3)
  shovel.rotation.set(0.25, 0.4, -0.35)
  root.add(shovel)

  // --- Creek and bridge, plank stack ---
  const B = T.bridge
  const water = new Mesh(new PlaneGeometry(220, B.z1 - B.z0 + 2), new MeshStandardMaterial({ color: '#3f7fae', roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }))
  water.rotation.x = -Math.PI / 2
  water.position.set(rx((B.z0 + B.z1) / 2, 0), 0.07, (B.z0 + B.z1) / 2) // over the road and its paint
  root.add(water)
  const mud = new MeshStandardMaterial({ color: '#5a4a38', roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 })
  for (const z of [B.z0 - 1.8, B.z1 + 1.8]) {
    const bank = new Mesh(new PlaneGeometry(220, 2.4), mud)
    bank.rotation.x = -Math.PI / 2
    bank.position.set(rx(z, 0), 0.06, z)
    root.add(bank)
  }
  const deckW = (TRIP.roadHalf + 1) * 2
  const wood = mat('#7a5a3c', { roughness: 0.85 })
  const woodDark = mat('#5e4430', { roughness: 0.9 })
  const bx = rx((B.z0 + B.z1) / 2, 0)
  // Two long beams under the edges, posts + a rail each side, cross planks except the gaps.
  for (const s of [-1, 1]) {
    block(statics, 0.5, 0.3, B.z1 - B.z0 + 3, woodDark, bx + s * (deckW / 2 - 0.25), (B.z0 + B.z1) / 2, -0.2)
    for (let z = B.z0 - 1; z <= B.z1 + 1; z += 2.5) block(statics, 0.25, 1.4, 0.25, woodDark, bx + s * (deckW / 2 + 0.1), z, 0)
    block(statics, 0.18, 0.18, B.z1 - B.z0 + 2.5, wood, bx + s * (deckW / 2 + 0.1), (B.z0 + B.z1) / 2, 1.25)
  }
  const gapW = deckW / 2 - 0.2
  const gapAt = (z, u) => B.gaps.some((g) => Math.abs(g.z - z) < 1.01 && Math.sign(g.u) === Math.sign(u))
  for (let z = B.z0 - 1 + 0.5; z < B.z1 + 1; z += 1) {
    for (const s of [-1, 1]) {
      if (gapAt(z, s)) continue
      block(statics, gapW, 0.1, 0.9, (Math.floor(z) % 2 ? wood : woodDark), bx + s * (gapW / 2 + 0.1), z, 0.08)
    }
  }
  // The gaps: two planks each, shown once laid.
  const gaps = B.gaps.map((gp) => {
    const g = new Group()
    for (const dz of [-0.5, 0.5]) block(g, gapW, 0.1, 0.9, wood, 0, dz, 0.08)
    const laid = bake(g, true)
    const x = bx + Math.sign(gp.u) * (gapW / 2 + 0.1)
    laid.position.set(x, 0, gp.z)
    laid.visible = false
    root.add(laid)
    const ghost = new Mesh(new BoxGeometry(gapW, 0.1, 1.9), new MeshStandardMaterial({ color: '#ffd23a', transparent: true, opacity: 0.35, depthWrite: false, emissive: '#ffb000', emissiveIntensity: 0.6 }))
    ghost.position.set(x, 0.14, gp.z)
    ghost.visible = false
    root.add(ghost)
    return { x, z: gp.z, laid, ghost, done: false }
  })
  const stack = { x: rx(B.planks.z, B.planks.u), z: B.planks.z }
  for (let i = 0; i < 6; i++) block(statics, 0.5, 0.14, 2.6, i % 2 ? wood : woodDark, stack.x - 0.6 + (i % 3) * 0.6, stack.z, Math.floor(i / 3) * 0.14, { ry: (i % 2) * 0.05 })

  // --- Fallen tree across the road, the axe by a stump ---
  const TR = T.tree
  const tx = rx(TR.z, 0)
  const bark = mat('#5b4332', { roughness: 0.9 })
  const leaf = mat('#3f6a33', { roughness: 0.8 })
  const ends = new Group()
  const [c0, c1] = TR.cuts
  const L0 = -15
  const L1 = 15
  // Outer pieces (past the cuts) stay; the root plate on one end, the crown on the other.
  for (const [a, b] of [[L0, c0], [c1, L1]]) cyl(ends, 0.75, 0.75, b - a, bark, tx + (a + b) / 2, 0.75, TR.z, { rz: Math.PI / 2, seg: 12 })
  cyl(ends, 1.6, 1.6, 0.5, mat('#4a3a2c', { roughness: 1 }), tx + L0 - 0.2, 1.1, TR.z, { rz: Math.PI / 2, seg: 10 })
  for (const [dx, dy, dz, r] of [[1.5, 1.6, 0.8, 2.2], [3.2, 1.2, -1.1, 1.9], [0.6, 0.8, -1.8, 1.6], [2.6, 2.4, 0.2, 1.7]]) {
    const crown = new Mesh(new ConeGeometry(r, r * 1.6, 7), leaf)
    crown.position.set(tx + L1 + dx, dy, TR.z + dz)
    crown.rotation.z = -1.2
    crown.castShadow = true
    ends.add(crown)
  }
  root.add(bake(ends, true))
  const middle = new Group()
  cyl(middle, 0.75, 0.75, c1 - c0, bark, 0, 0, 0, { rz: Math.PI / 2, seg: 12 })
  const midMesh = bake(middle, true)
  root.add(midMesh)
  const cutRings = TR.cuts.map((u) => {
    const ring = new Mesh(new BoxGeometry(0.12, 1.7, 1.7), new MeshStandardMaterial({ color: '#ffd23a', transparent: true, opacity: 0.45, depthWrite: false, emissive: '#ffb000', emissiveIntensity: 0.7 }))
    ring.position.set(tx + u, 0.75, TR.z)
    root.add(ring)
    return { x: tx + u, z: TR.z, ring, done: false }
  })
  // Colliders: the outer pieces always, the middle until it has been cut away.
  for (const [a, b] of [[L0, c0], [c1, L1]]) solidBox((b - a) / 2, 0.75, 0.75, O.x + tx + (a + b) / 2, 0.75, O.z + TR.z)
  const midCollider = solidBox((c1 - c0) / 2, 0.75, 0.75, O.x + tx + (c0 + c1) / 2, 0.75, O.z + TR.z)
  const axe = { x: rx(TR.axe.z, TR.axe.u), z: TR.axe.z }
  cyl(statics, 0.6, 0.7, 0.7, bark, axe.x, 0.35, axe.z, { seg: 10 })
  const axeMesh = toolModel('axe')
  axeMesh.position.set(axe.x + 0.55, 0.05, axe.z + 0.1)
  axeMesh.rotation.set(0, 0, 0.35)
  root.add(axeMesh)

  root.add(bake(statics, true))

  // --- Carried loads (gravel on the shovel, a bundle of planks) ---
  const load = new Mesh(new ConeGeometry(0.32, 0.28, 8), mat('#8d877c', { roughness: 1 }))
  load.visible = false
  root.add(load)
  const bundle = new Group()
  for (let i = 0; i < 3; i++) block(bundle, 0.22, 0.08, 2.4, wood, (i - 1) * 0.24, 0, 0)
  const bundleMesh = bake(bundle, true)
  bundleMesh.visible = false
  root.add(bundleMesh)

  // --- Effects ---
  const sparks = createEmitter(deps.scene, {
    count: 60, life: 0.5, origin: { x: 0, y: 0, z: 0 }, spread: [0.15, 0.15, 0.15], vel: [0, 1.2, 0], velRand: [2.2, 1.6, 2.2], gravity: -9, size: 0.06, colorA: '#ffffff', colorB: '#ffb02b', glow: 4, burst: true, map: 'sparkle',
  })
  const chips = createEmitter(deps.scene, {
    count: 50, life: 0.7, origin: { x: 0, y: 0, z: 0 }, spread: [0.3, 0.3, 0.3], vel: [0, 2, 0], velRand: [1.6, 1.2, 1.6], gravity: -9, size: 0.09, colorA: '#c8a26e', colorB: '#7a5a3c', glow: 0.6, burst: true,
  })
  const dust = createEmitter(deps.scene, {
    count: 40, life: 1.0, origin: { x: 0, y: 0, z: 0 }, spread: [1.2, 0.4, 1.2], vel: [0, 0.8, 0], velRand: [0.8, 0.4, 0.8], gravity: -1, size: 0.25, colorA: '#d8cdb8', colorB: '#a89a84', glow: 0.4, burst: true,
  })

  // --- Objective card ---
  const card = document.createElement('div')
  card.className = 'rp road'
  card.innerHTML = `<div class="rp-title">GET ON THE ROAD</div>
    <div class="rp-row" data-k="cage"><i class="rp-ico weld"></i><span>Weld the cage</span><b></b></div>
    <div class="rp-row" data-k="fuel"><i class="rp-ico fuel"></i><span>Fuel up</span><b></b></div>
    <div class="rp-row" data-k="holes"><i class="rp-ico gravel"></i><span>Potholes</span><b></b></div>
    <div class="rp-row" data-k="bridge"><i class="rp-ico plank"></i><span>Bridge</span><b></b></div>
    <div class="rp-row" data-k="tree"><i class="rp-ico tree"></i><span>Fallen tree</span><b></b></div>
    <div class="rp-tip"></div>`
  document.body.appendChild(card)
  const rows = {}
  for (const k of ['cage', 'fuel', 'holes', 'bridge', 'tree']) rows[k] = card.querySelector(`[data-k=${k}]`)
  const tipEl = card.querySelector('.rp-tip')
  const guide = createGuide(root)

  // --- State ---
  let active = false
  let welded = false
  let canTaken = false
  let fueled = false
  let carrying = null // 'gravel' | 'planks'
  let roadDone = false
  let warnedAt = -1
  let mid = null // the cut tree's middle rolling off: { t }
  let progress = 0
  let latch = false
  let lastKey = ''
  let sparkT = 0
  let tipShown = ''
  const local = { x: 0, z: 0 }
  const v = new Vector3()
  const doorStand = { x: WORKSHOP.bus.x + TRIP.board.x, z: WORKSHOP.bus.z + TRIP.board.z }

  const has = (id) => ownsTool(id)
  const holesDone = () => holes.every((h) => h.done)
  const bridgeDone = () => gaps.every((g) => g.done)
  const treeDone = () => cutRings.every((c) => c.done)
  // The next road task the bus must stop for (z of its block), or null.
  function blockZ() {
    if (!holesDone()) return Math.min(...holes.map((h) => h.z)) - 6
    if (!bridgeDone()) return B.z0 - 3
    if (!treeDone()) return TR.z - 2.5
    return null
  }
  const stage = () => (!welded || !fueled ? 'yard' : roadDone ? 'done' : 'road')

  function setRow(k, text, ok) {
    rows[k].querySelector('b').textContent = text
    rows[k].classList.toggle('done', ok)
  }
  function refreshCard() {
    setRow('cage', welded ? '1/1' : '0/1', welded)
    setRow('fuel', fueled ? '1/1' : '0/1', fueled)
    setRow('holes', `${holes.filter((h) => h.done).length}/${holes.length}`, holesDone())
    setRow('bridge', `${gaps.filter((g) => g.done).length}/${gaps.length}`, bridgeDone())
    setRow('tree', `${cutRings.filter((c) => c.done).length}/${cutRings.length}`, treeDone())
    const held = deps.held?.()
    let tip
    if (!welded && !has('welder')) tip = 'Grab the <b>Welder</b> from the tool cart (hold <kbd>E</kbd>).'
    else if (!welded) tip = 'Walk into the bus. With the <b>Welder</b> selected, hold <kbd>E</kbd> at the broken cage bars behind the driver’s seat.'
    else if (!fueled && !canTaken) tip = 'The tank is empty. Grab the <b>jerry can</b> from the tool cart (hold <kbd>E</kbd>).'
    else if (!fueled) tip = held === 'jerrycan' ? 'Pour it into the <b>fuel cap</b> on the door side, behind the door (hold <kbd>E</kbd>).' : 'Select the <b>jerry can</b> in the hotbar, then pour it into the fuel cap (door side).'
    else if (!holesDone()) {
      if (carrying === 'gravel') tip = 'Tip the gravel into a pothole (hold <kbd>E</kbd>).'
      else if (!has('shovel')) tip = 'Drive out of the gate. The road is washed out: get off and take the <b>Shovel</b> from the gravel pile.'
      else tip = 'With the <b>Shovel</b> selected, scoop gravel from the pile (hold <kbd>E</kbd>), then fill a pothole.'
    } else if (!bridgeDone()) tip = carrying === 'planks' ? 'Lay the planks in a gap in the bridge (hold <kbd>E</kbd>).' : 'The bridge is broken! Carry planks from the stack by the creek to the gaps (hold <kbd>E</kbd>).'
    else if (!treeDone()) tip = has('axe') ? 'With the <b>Axe</b> selected, chop the fallen tree at the glowing marks (hold <kbd>E</kbd>).' : 'A tree blocks the road! Take the <b>Axe</b> from the stump.'
    else tip = 'The road is clear. Drive on to the prison!'
    if (tip !== tipShown) {
      tipShown = tip
      tipEl.innerHTML = tip
    }
  }

  // The guide's target for the current task.
  function pickTarget() {
    const aboard = trip.aboard || trip.pinned
    const s = stage()
    if (s === 'yard') {
      if (!welded && !has('welder')) return guide.set(cart.welder.position.x - 1.6, cart.welder.position.z, cart.welder.position.x, 2.0, cart.welder.position.z)
      if (!welded) {
        if (!aboard) return guide.set(doorStand.x, doorStand.z, doorStand.x + 1.2, 2.6, doorStand.z)
        trip.toWorld([CAGE_WELD.x, CAGE_WELD.y + 0.9, CAGE_WELD.z], v)
        return guide.set(v.x - O.x + origin.x, v.z - O.z + origin.z, v.x - O.x + origin.x, v.y, v.z - O.z + origin.z)
      }
      if (!canTaken) return guide.set(cart.can.position.x - 1.6, cart.can.position.z, cart.can.position.x, 2.0, cart.can.position.z)
      trip.capWorld(v)
      const cx = v.x - O.x + origin.x
      const cz = v.z - O.z + origin.z
      return guide.set(cx - 1.4, cz, cx, v.y + 0.9, cz)
    }
    if (s !== 'road' || trip.pinned) return guide.clear()
    if (!holesDone()) {
      if (!has('shovel') || (carrying !== 'gravel')) return guide.set(gravel.x + 2.4, gravel.z, gravel.x, 2.6, gravel.z)
      const h = nearest(holes.filter((x) => !x.done))
      return guide.set(h.x, h.z - 2.2, h.x, 1.4, h.z)
    }
    if (!bridgeDone()) {
      if (carrying !== 'planks') return guide.set(stack.x + 2.0, stack.z, stack.x, 1.8, stack.z)
      const g = nearest(gaps.filter((x) => !x.done))
      return guide.set(g.x, g.z - 1.6, g.x, 1.2, g.z)
    }
    if (!treeDone()) {
      if (!has('axe')) return guide.set(axe.x + 1.8, axe.z, axe.x, 2.0, axe.z)
      const c = nearest(cutRings.filter((x) => !x.done))
      return guide.set(c.x, c.z - 1.8, c.x, 2.4, c.z)
    }
    guide.clear()
  }
  function nearest(list) {
    let best = list[0]
    let bd = Infinity
    for (const p of list) {
      const d = Math.hypot(p.x - local.x, p.z - local.z)
      if (d < bd) {
        bd = d
        best = p
      }
    }
    return best
  }

  function updateBlock() {
    const z = active ? blockZ() : null
    trip.setRoadBlock(z)
  }
  function take(id, mesh, msg) {
    mesh.visible = false
    grantTool(id)
    deps.selectTool?.(id)
    sfx.pickup()
    hud.toast(`Got the ${TOOLS[id].name}! ${msg}`, 'good')
  }
  function roadCleared() {
    roadDone = true
    addCash(T.reward.cash, T.reward.wins)
    sfx.fixed()
    hud.toast(`The road is open! +$${T.reward.cash} and +${T.reward.wins} Win`, 'good')
    card.classList.remove('on')
    guide.hide()
  }

  function setActiveCard(on) {
    card.classList.toggle('on', on)
    if (!on) guide.hide()
  }

  function resetProps() {
    for (const h of holes) {
      h.done = false
      h.pit.visible = true
      h.fill.visible = false
    }
    for (const g of gaps) {
      g.done = false
      g.laid.visible = false
      g.ghost.visible = false
    }
    for (const c of cutRings) {
      c.done = false
      c.ring.visible = true
    }
    midMesh.visible = true
    midMesh.position.set(tx + (c0 + c1) / 2, 0.75, TR.z)
    midMesh.rotation.set(0, 0, 0)
    midCollider.setEnabled(true)
    shovel.visible = !ownsTool('shovel')
    axeMesh.visible = !ownsTool('axe')
    load.visible = bundleMesh.visible = false
    mid = null
  }

  // A hold-to-act prompt: returns { text, progress } and runs act() once the hold completes.
  function holdPrompt(dt, key, text, secs, holding, act, fx) {
    if (key !== lastKey) {
      progress = 0
      lastKey = key
    }
    if (!holding) latch = false
    if (holding && !latch) {
      progress += dt / secs
      fx?.()
      if (progress >= 1) {
        progress = 0
        latch = true
        act()
        refreshCard()
        return null
      }
    } else progress = Math.max(0, progress - dt * 3)
    return { text, progress }
  }
  const near = (x, z, r = T.reach) => Math.hypot(x - local.x, z - local.z) < r

  return {
    get active() {
      return active
    },
    // The repair is done: the bus starts empty and with its cage broken.
    start() {
      active = true
      welded = false
      fueled = false
      canTaken = false
      carrying = null
      roadDone = false
      warnedAt = -1
      trip.setCage(0) // the cage starts bent open (trip.js condition)
      trip.fuel.set(0)
      cart.welder.visible = !ownsTool('welder')
      cart.can.visible = true
      resetProps()
      setActiveCard(true)
      updateBlock()
      refreshCard()
    },
    reset() {
      active = false
      carrying = null
      resetProps()
      setActiveCard(false)
      trip.setRoadBlock(null)
    },
    // Dev: everything done (cage welded, tank full, the road open), as after the tutorial.
    finish() {
      active = false
      welded = fueled = canTaken = roadDone = true
      carrying = null
      trip.setCage(100)
      trip.fuel.set(FUEL.capacity)
      for (const id of ['welder', 'shovel', 'axe']) grantTool(id)
      cart.welder.visible = cart.can.visible = false
      for (const h of holes) {
        h.done = true
        h.pit.visible = false
        h.fill.visible = true
      }
      for (const g of gaps) {
        g.done = true
        g.laid.visible = true
        g.ghost.visible = false
      }
      for (const c of cutRings) {
        c.done = true
        c.ring.visible = false
      }
      midMesh.visible = false
      midCollider.setEnabled(false)
      shovel.visible = axeMesh.visible = false
      setActiveCard(false)
      trip.setRoadBlock(null)
    },
    // Dev: the yard half done (cage welded, tank full), the road tasks still to do.
    skipYard() {
      welded = fueled = canTaken = true
      trip.setCage(100)
      trip.fuel.set(FUEL.capacity)
      grantTool('welder')
      cart.welder.visible = cart.can.visible = false
      refreshCard()
    },
    // trip.js deps.canAccept: why the order cannot be taken yet, or null.
    canAccept() {
      if (!active) return null
      if (!welded) return 'Weld the broken cage first (Welder from the tool cart).'
      if (!fueled) return 'The tank is empty! Fuel up from the jerry can first.'
      return null
    },
    // Per frame. pos = feet (world), facing, holding = E / button held, free = on foot and not in a cutscene.
    update(dt, time, pos, facing, holding, free) {
      local.x = pos.x - O.x + origin.x
      local.z = pos.z - O.z + origin.z
      // The cut middle of the tree rolls off to the roadside.
      if (mid) {
        mid.t = Math.min(1, mid.t + dt / 1.4)
        const k = mid.t * mid.t * (3 - 2 * mid.t)
        midMesh.position.set(tx + (c0 + c1) / 2 + k * (TRIP.roadHalf + 9), 0.75 + Math.sin(mid.t * Math.PI) * 0.8, TR.z + k * 4)
        midMesh.rotation.set(0, k * Math.PI / 2, -k * 6)
        if (mid.t >= 1) mid = null
      }
      if (!active) return null
      updateBlock()
      // Fuel: the first can in the yard's tank, and the depot tops it off.
      if (!fueled && trip.state === 'parked' && trip.fuel.gallons > 0.01) {
        fueled = true
        setTimeout(() => {
          trip.fuel.set(FUEL.capacity)
          hud.toast('Nice pour! The depot tops off the rest of the tank. Full!', 'good')
          sfx.fit()
        }, 700)
        refreshCard()
      }
      // A friendly stop sign ahead of each blocked task.
      const bz = blockZ()
      if (bz !== null && trip.pinned && trip.state === 'trip' && trip.noseZ > bz - T.warnAhead && warnedAt !== bz) {
        warnedAt = bz
        hud.toast(!holesDone() ? 'The road is washed out ahead! Stop and get out to fix it.' : !bridgeDone() ? 'The bridge is broken! Stop and get out.' : 'A fallen tree blocks the road! Stop and get out.', 'bad')
      }
      // Carried loads in front of you.
      const fx = Math.sin(facing)
      const fz = Math.cos(facing)
      load.visible = carrying === 'gravel'
      bundleMesh.visible = carrying === 'planks'
      if (load.visible) load.position.set(local.x + fx * 0.9 - fz * 0.35, 0.95, local.z + fz * 0.9 + fx * 0.35)
      if (bundleMesh.visible) {
        bundleMesh.position.set(local.x + fx * 0.6 - fz * 0.55, 1.25, local.z + fz * 0.6 + fx * 0.55)
        bundleMesh.rotation.set(0, facing, 0)
      }
      for (const g of gaps) g.ghost.visible = !g.done && carrying === 'planks'
      for (const c of cutRings) c.ring.material.opacity = 0.3 + 0.25 * Math.sin(time * 4)

      pickTarget()
      const aboard = trip.aboard || trip.pinned
      guide.update(dt, time, local.x, local.z, free || trip.pinned, !aboard)
      refreshCard()
      if (!free) {
        progress = 0
        return null
      }

      const held = deps.held?.()
      // --- Yard: welder, the cage, the jerry can ---
      if (!welded && !has('welder') && cart.welder.visible && near(cart.welder.position.x, cart.welder.position.z, T.reach + 0.6)) {
        return holdPrompt(dt, 'welder', 'Take Welder', 0.5, holding, () => take('welder', cart.welder, 'Weld the cage in the bus.'))
      }
      if (!welded && trip.aboard) {
        trip.toWorld([CAGE_WELD.stand.x, 0, CAGE_WELD.stand.z], v)
        if (Math.hypot(v.x - pos.x, v.z - pos.z) < 1.6) {
          if (held !== 'welder') return { text: has('welder') ? 'Select the Welder (hotbar) to weld' : 'Get the Welder from the tool cart', progress: null }
          return holdPrompt(dt, 'weld', 'Weld Cage', T.weldHold, holding, () => {
            welded = true
            trip.setCage(100)
            sfx.fixed()
            hud.toast('Cage welded! The Welder fixes it after crashes and fights too.', 'good')
          }, () => {
            if ((sparkT -= dt) <= 0) {
              sparkT = 0.12
              trip.toWorld([CAGE_WELD.x, CAGE_WELD.y, CAGE_WELD.z - 0.05], v)
              fireAt(sparks, v.x, v.y, v.z)
              sfx.ratchet()
            }
          })
        }
      }
      if (welded && !canTaken && cart.can.visible && near(cart.can.position.x, cart.can.position.z, T.reach + 0.6)) {
        return holdPrompt(dt, 'can', 'Take Jerry Can', 0.5, holding, () => {
          canTaken = true
          cart.can.visible = false
          addItem('jerrycan')
          deps.selectTool?.('jerrycan')
          sfx.pickup()
          hud.toast('Got a jerry can! Pour it into the fuel cap (door side).', 'good')
        })
      }
      if (stage() !== 'road') return null

      // --- The road out ---
      if (!holesDone()) {
        if (!has('shovel') && shovel.visible && near(gravel.x, gravel.z, T.reach + 2)) {
          return holdPrompt(dt, 'shovel', 'Take Shovel', 0.5, holding, () => take('shovel', shovel, 'Fill the potholes.'))
        }
        if (carrying !== 'gravel' && near(gravel.x, gravel.z, T.reach + 2.2)) {
          if (held !== 'shovel') return { text: has('shovel') ? 'Select the Shovel (hotbar) to scoop gravel' : 'Take the Shovel first', progress: null }
          return holdPrompt(dt, 'scoop', 'Scoop Gravel', T.scoopHold, holding, () => {
            carrying = 'gravel'
            sfx.pickup()
          }, () => Math.random() < 0.2 && sfx.step(6))
        }
        if (carrying === 'gravel') {
          for (const h of holes) {
            if (h.done || !near(h.x, h.z, T.reach)) continue
            return holdPrompt(dt, `hole:${h.z}`, 'Fill Pothole', T.fillHold, holding, () => {
              h.done = true
              h.pit.visible = false
              h.fill.visible = true
              carrying = null
              fireAt(dust, O.x + h.x - origin.x, 0.3, O.z + h.z - origin.z)
              sfx.fit()
              if (holesDone()) hud.toast('Potholes filled! The Shovel stays in your hotbar for detours later.', 'good')
            })
          }
        }
        return null
      }
      if (!bridgeDone()) {
        if (carrying !== 'planks' && near(stack.x, stack.z, T.reach + 1)) {
          return holdPrompt(dt, 'planks', 'Pick up Planks', T.plankPick, holding, () => {
            carrying = 'planks'
            sfx.pickup()
          })
        }
        if (carrying === 'planks') {
          for (const g of gaps) {
            if (g.done || !near(g.x, g.z, T.reach + 1.2)) continue
            return holdPrompt(dt, `gap:${g.z}`, 'Lay Planks', T.plankLay, holding, () => {
              g.done = true
              g.laid.visible = true
              g.ghost.visible = false
              carrying = null
              sfx.fit()
              if (bridgeDone()) hud.toast('Bridge rebuilt!', 'good')
            }, () => Math.random() < 0.15 && sfx.ratchet())
          }
        }
        return null
      }
      if (!treeDone()) {
        if (!has('axe') && axeMesh.visible && near(axe.x, axe.z, T.reach + 0.8)) {
          return holdPrompt(dt, 'axe', 'Take Axe', 0.5, holding, () => take('axe', axeMesh, 'Chop the fallen tree.'))
        }
        for (const c of cutRings) {
          if (c.done || !near(c.x, c.z, T.reach + 0.6)) continue
          if (held !== 'axe') return { text: has('axe') ? 'Select the Axe (hotbar) to chop' : 'Take the Axe from the stump first', progress: null }
          return holdPrompt(dt, `cut:${c.x}`, 'Chop Tree', T.cutHold, holding, () => {
            c.done = true
            c.ring.visible = false
            sfx.fit()
            if (treeDone()) {
              mid = { t: 0 }
              midCollider.setEnabled(false)
              roadCleared()
            }
          }, () => {
            if ((sparkT -= dt) <= 0) {
              sparkT = 0.35
              fireAt(chips, O.x + c.x - origin.x, 0.9, O.z + c.z - origin.z)
              sfx.bump(0.4)
            }
          })
        }
      }
      return null
    },
  }
}
