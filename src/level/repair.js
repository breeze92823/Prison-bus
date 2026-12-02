import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial } from 'three'
import { REPAIR, TRIP, WORKSHOP } from '../config.js'
import { bake } from '../bake.js'
import { solidBox } from '../propkit.js'
import { BUS, wheelModel } from '../lobby/bus.js'
import { block, box, cyl, mat } from '../lobby/kit.js'
import { createEmitter } from '../lobby/particles.js'
import { addCash, grantTool, ownsTool } from '../economy.js'
import { createGuide } from './guide.js'

// The repair job after the intro (GAME_DESIGN.md section 1, first half):
//   wrench   grab it from the tool cart in the yard (hold E): it goes in the hotbar
//            and stays there (changing a tyre later needs it too).
//   tyres    four on the rack in the garage: hold E to pick one up, roll it to a
//            glowing wheel slot and, with the Wrench selected, hold E to fit it.
//   engine   not in the garage: search the scrapyard's junk piles (hold E). The
//            REPAIR.scrapyard.engineIn-th pile searched has it (others: scrap Cash or
//            nothing). Carry it to the glowing slot under the hood and hold E.
// The guide (guide.js) trails chevrons to the current target; the objective card
// lists what is left. Once the bus is fixed the guide leads to its front door while
// deps.canBoard() is true; tutorial.js takes over from there (cage, fuel).
//   deps: { sfx, hud, onComplete(), canBoard(), held() (hotbar item id), selectTool(id) }
const O = WORKSHOP.origin
const R = REPAIR
const SY = R.scrapyard
const S = WORKSHOP.busScale // the parts belong to the bus

function engineModel() {
  const g = new Group()
  const blockM = mat('#4a4f57', { roughness: 0.5, metalness: 0.7 })
  const dark = mat('#1e2126', { roughness: 0.7 })
  const red = mat('#c8282c', { roughness: 0.4, metalness: 0.4 })
  const chrome = mat('#c9ced6', { roughness: 0.25, metalness: 0.9 })
  box(g, 0.9, 0.5, 0.8, blockM, 0, 0, 0)
  box(g, 0.7, 0.18, 0.62, red, 0, 0.34, 0) // valve cover
  for (let i = 0; i < 3; i++) cyl(g, 0.05, 0.05, 0.08, chrome, -0.2 + i * 0.2, 0.46, 0, { seg: 8 })
  cyl(g, 0.16, 0.16, 0.08, dark, 0, 0.02, 0.44, { rx: Math.PI / 2, seg: 16 }) // pulley
  cyl(g, 0.08, 0.08, 0.5, chrome, 0.5, 0.05, 0, { rz: Math.PI / 2, seg: 10 }) // exhaust
  return bake(g, true)
}

// Tool models (also on the cart): set-local, standing on y = 0.
export function toolModel(id) {
  const g = new Group()
  const steel = mat('#a8b0ba', { roughness: 0.3, metalness: 0.8 })
  const wood = mat('#8a6a4a', { roughness: 0.8 })
  const dark = mat('#2a2d33', { roughness: 0.6 })
  switch (id) {
    case 'wrench':
      box(g, 0.08, 0.04, 0.6, steel, 0, 0.02, 0)
      box(g, 0.2, 0.04, 0.12, steel, 0, 0.02, 0.32)
      break
    case 'welder':
      box(g, 0.5, 0.36, 0.32, mat('#2f6fb5', { roughness: 0.5 }), 0, 0.18, 0)
      box(g, 0.16, 0.1, 0.02, mat('#9fd4ff', { roughness: 0.3 }), -0.1, 0.24, 0.17)
      cyl(g, 0.03, 0.03, 0.45, dark, 0.32, 0.12, 0.1, { rz: 1.2, seg: 6 })
      break
    case 'can':
      box(g, 0.24, 0.48, 0.38, mat('#d8262c', { roughness: 0.45 }), 0, 0.24, 0)
      box(g, 0.08, 0.06, 0.22, dark, 0, 0.52, -0.04)
      break
    case 'shovel':
      cyl(g, 0.03, 0.03, 1.3, wood, 0, 0.65, 0, { seg: 6 })
      box(g, 0.32, 0.4, 0.04, mat('#9aa1a9', { roughness: 0.4, metalness: 0.6 }), 0, 0.05, 0)
      box(g, 0.24, 0.04, 0.05, dark, 0, 1.3, 0)
      break
    case 'axe':
      cyl(g, 0.035, 0.035, 1.0, wood, 0, 0.5, 0, { seg: 6 })
      box(g, 0.04, 0.24, 0.3, mat('#b9c0c8', { roughness: 0.3, metalness: 0.8 }), 0, 0.92, 0.1)
      break
  }
  return bake(g, true)
}

// A junk pile of the scrapyard (set-local, at its x/z).
function junkPile(g, p) {
  const rust = mat('#7e5546', { roughness: 0.85, metalness: 0.2 })
  const rust2 = mat('#9a6a3c', { roughness: 0.85, metalness: 0.2 })
  const tyre = mat('#1b1c1f', { roughness: 0.9 })
  const grey = mat('#6f747b', { roughness: 0.6, metalness: 0.5 })
  const wood = mat('#8a6a4a', { roughness: 0.85 })
  const { x, z } = p
  switch (p.kind) {
    case 'car':
      block(g, 4.4, 1.0, 2.0, rust, x, z, 0.25, { ry: 0.3 })
      block(g, 2.2, 0.8, 1.8, rust2, x - 0.3, z + 0.1, 1.25, { ry: 0.3 })
      for (const [dx, dz] of [[-1.5, -0.6], [1.5, -0.6], [-1.6, 0.9], [1.3, 1.1]]) cyl(g, 0.36, 0.36, 0.25, tyre, x + dx, 0.3, z + dz, { rx: Math.PI / 2, ry: 0.3, seg: 10 })
      solidBox(2.3, 1.2, 1.1, O.x + x, 1.2, O.z + z, 0.3)
      break
    case 'tyres':
      for (const [dx, dz, n] of [[-0.6, 0, 4], [0.7, 0.3, 3], [0, -0.9, 2]]) for (let i = 0; i < n; i++) cyl(g, 0.55, 0.55, 0.3, tyre, x + dx, 0.15 + i * 0.3, z + dz, { seg: 14 })
      solidBox(1.3, 0.7, 1.1, O.x + x, 0.7, O.z + z)
      break
    case 'crates':
      block(g, 1.2, 1.2, 1.2, wood, x - 0.6, z, 0, { ry: 0.2 })
      block(g, 1.0, 1.0, 1.0, wood, x + 0.7, z + 0.4, 0, { ry: -0.3 })
      block(g, 0.9, 0.9, 0.9, wood, x - 0.4, z + 0.1, 1.2, { ry: 0.5 })
      solidBox(1.4, 1.0, 1.0, O.x + x, 1.0, O.z + z)
      break
    case 'metal':
      for (const [dx, dz, w, h, d, ry, m] of [[0, 0, 2.4, 0.5, 1.2, 0.4, grey], [0.3, 0.4, 1.6, 0.4, 0.9, -0.6, rust], [-0.5, -0.3, 1.2, 0.35, 1.4, 1.1, rust2], [0.2, 0.1, 0.9, 0.3, 0.5, 0.2, grey]]) {
        block(g, w, h, d, m, x + dx, z + dz, 0, { ry })
      }
      box(g, 2.2, 0.08, 0.3, grey, x, 0.75, z, { rz: 0.4, ry: 0.8 })
      solidBox(1.4, 0.5, 1.1, O.x + x, 0.5, O.z + z)
      break
    case 'drums':
      for (const [dx, dz, m] of [[-0.5, 0, rust], [0.4, 0.3, mat('#2a5aa8', { roughness: 0.5, metalness: 0.4 })], [0.1, -0.6, rust2]]) cyl(g, 0.38, 0.38, 1.1, m, x + dx, 0.55, z + dz, { seg: 14 })
      cyl(g, 0.38, 0.38, 1.1, rust, x + 0.9, 0.38, z - 0.2, { rx: Math.PI / 2, ry: 0.6, seg: 14 })
      solidBox(1.0, 0.6, 0.9, O.x + x, 0.6, O.z + z)
      break
  }
}

export function createRepair(scene, workshop, deps) {
  const { sfx, onComplete, canBoard = () => false } = deps
  // Where to stand to board the fixed bus (it is parked where the wreck was, facing +Z).
  const door = { x: WORKSHOP.bus.x + TRIP.board.x, z: WORKSHOP.bus.z + TRIP.board.z }
  const root = workshop.root

  // --- Scrapyard + tool cart (static, baked) ---
  const yard = new Group()
  for (const p of SY.piles) junkPile(yard, p)
  const C = R.cart
  const cartM = mat('#c9433b', { roughness: 0.5, metalness: 0.3 })
  block(yard, 2.0, 0.08, 1.2, cartM, C.x, C.z, 0.82)
  block(yard, 2.0, 0.08, 1.2, cartM, C.x, C.z, 0.32)
  for (const [dx, dz] of [[-0.9, -0.5], [0.9, -0.5], [-0.9, 0.5], [0.9, 0.5]]) {
    block(yard, 0.06, 0.62, 0.06, mat('#2a2d33', { roughness: 0.6 }), C.x + dx, C.z + dz, 0.24)
    cyl(yard, 0.12, 0.12, 0.06, mat('#1b1c1f', { roughness: 0.9 }), C.x + dx, 0.12, C.z + dz, { rx: Math.PI / 2, seg: 10 })
  }
  solidBox(1.0, 0.45, 0.6, O.x + C.x, 0.45, O.z + C.z)
  root.add(bake(yard, true))
  // Tools on the cart: separate so they can be taken (tutorial.js takes the welder and the can).
  const onCart = {}
  for (const [id, dx] of [['wrench', -0.6], ['welder', 0.15], ['can', 0.75]]) {
    const m = toolModel(id)
    m.position.set(C.x + dx, 0.86, C.z)
    if (id === 'wrench') m.rotation.y = 0.5
    root.add(m)
    onCart[id] = m
  }

  // --- Parts: the tyres on the rack, and the engine (hidden until it is found) ---
  const parts = R.parts.map((p) => {
    const holder = new Group()
    holder.add(wheelModel(1))
    holder.scale.setScalar(S)
    holder.position.set(p.x, p.y, p.z)
    root.add(holder)
    return { ...p, home: { x: p.x, y: p.y, z: p.z }, mesh: holder, state: 'rest', anim: null }
  })
  const engineHolder = new Group()
  engineHolder.add(engineModel())
  engineHolder.scale.setScalar(S)
  root.add(engineHolder)
  const engine = { id: 'e1', kind: 'engine', x: 0, y: 0.65, z: 0, mesh: engineHolder, state: 'hidden', anim: null }
  parts.push(engine)

  // --- Slots (glowing ghosts of the part that belongs there) ---
  const ghostMat = new MeshBasicMaterial({ color: '#ffd23a', transparent: true, opacity: 0.4, depthWrite: false })
  const tyreGhost = new CylinderGeometry((BUS.wheel.r + 0.05) * S, (BUS.wheel.r + 0.05) * S, (BUS.wheel.w + 0.04) * S, 20).rotateZ(Math.PI / 2)
  const engineGhost = new BoxGeometry(1.0 * S, 0.75 * S, 0.9 * S)
  const slots = R.slots.map((s) => {
    const ghost = new Mesh(s.kind === 'tyre' ? tyreGhost : engineGhost, ghostMat)
    ghost.position.set(s.x, s.y, s.z)
    ghost.renderOrder = 5
    root.add(ghost)
    return { ...s, ghost, fitted: false }
  })

  const guide = createGuide(root)
  const sparkle = createEmitter(scene, {
    count: 120,
    life: 1.4,
    origin: { x: O.x + WORKSHOP.bus.x, y: 1.8, z: O.z + WORKSHOP.bus.z },
    spread: [3.2, 2.5, 11],
    vel: [0, 1.6, 0],
    velRand: [1.0, 0.8, 1.0],
    gravity: -2.5,
    size: 0.2,
    colorA: '#fff6c8',
    colorB: '#ffb02b',
    glow: 3,
    burst: true,
    map: 'sparkle',
  })
  const puff = createEmitter(scene, {
    count: 24,
    life: 0.8,
    origin: { x: 0, y: 0, z: 0 },
    spread: [1, 0.8, 1],
    vel: [0, 0.6, 0],
    velRand: [0.6, 0.3, 0.6],
    size: 0.15,
    colorA: '#ffffff',
    colorB: '#ffd23a',
    glow: 2,
    burst: true,
    map: 'sparkle',
  })

  // --- Objective card ---
  const card = document.createElement('div')
  card.className = 'rp'
  card.innerHTML = `<div class="rp-title">FIX THE BUS</div>
    <div class="rp-row" data-k="wrench"><i class="rp-ico tool"></i><span>Wrench</span><b></b></div>
    <div class="rp-row" data-k="tyre"><i class="rp-ico tyre"></i><span>Tyres</span><b></b></div>
    <div class="rp-row" data-k="search"><i class="rp-ico search"></i><span>Search scrapyard</span><b></b></div>
    <div class="rp-row" data-k="engine"><i class="rp-ico engine"></i><span>Engine</span><b></b></div>
    <div class="rp-tip"></div>`
  document.body.appendChild(card)
  const rows = {}
  for (const k of ['wrench', 'tyre', 'search', 'engine']) rows[k] = card.querySelector(`[data-k=${k}]`)
  const tipEl = card.querySelector('.rp-tip')

  // --- State ---
  let carried = null
  let progress = 0
  let latch = false // a finished hold must be released before the next one counts
  let lastKey = ''
  let done = false
  let searched = [] // pile indices searched, in order
  let tipShown = ''
  const local = { x: 0, z: 0 }
  const hasWrench = () => ownsTool('wrench') && !onCart.wrench.visible

  function setRow(k, text, ok) {
    rows[k].querySelector('b').textContent = text
    rows[k].classList.toggle('done', ok)
  }
  function refreshCard() {
    const tyres = slots.filter((s) => s.kind === 'tyre')
    const nT = tyres.filter((s) => s.fitted).length
    const engineFitted = slots.find((s) => s.kind === 'engine').fitted
    setRow('wrench', hasWrench() ? '1/1' : '0/1', hasWrench())
    setRow('tyre', `${nT}/${tyres.length}`, nT === tyres.length)
    setRow('search', engine.state === 'hidden' ? `${searched.length}/${SY.piles.length}` : 'found', engine.state !== 'hidden')
    setRow('engine', engineFitted ? '1/1' : '0/1', engineFitted)
    let tip
    if (done) tip = 'Bus fixed! Follow the arrows and walk in through the front door.'
    else if (!hasWrench()) tip = 'Grab the <b>wrench</b> from the red tool cart in the yard (hold <kbd>E</kbd>).'
    else if (carried?.kind === 'tyre') tip = 'Roll it to a glowing wheel slot, select the <b>Wrench</b> and hold <kbd>E</kbd> to bolt it on.'
    else if (carried) tip = 'Carry it to the glowing slot under the hood and hold <kbd>E</kbd> to fit it.'
    else if (nT < tyres.length) tip = 'Pick up a tyre from the rack in the garage (hold <kbd>E</kbd>).'
    else if (engine.state === 'hidden') tip = 'The engine is somewhere in the <b>scrapyard</b>. Search the junk piles (hold <kbd>E</kbd>).'
    else tip = 'You found the engine! Pick it up (hold <kbd>E</kbd>).'
    if (tip !== tipShown) {
      tipShown = tip
      tipEl.innerHTML = tip
    }
  }

  // Where the guide points: the wrench, a slot while carrying, a tyre, the engine, a pile.
  function pickTarget() {
    let best = null
    let bestD = Infinity
    const consider = (sx, sz, bx, by, bz) => {
      const d = Math.hypot(sx - local.x, sz - local.z)
      if (d < bestD) {
        bestD = d
        best = [sx, sz, bx, by, bz]
      }
    }
    if (done) consider(door.x, door.z, door.x + 1.2, 2.6, door.z)
    else if (!hasWrench()) consider(C.x - 1.6, C.z, C.x - 0.6, 2.0, C.z)
    else if (carried) {
      for (const s of slots) if (!s.fitted && s.kind === carried.kind) consider(s.stand.x, s.stand.z, s.x, s.y + (s.kind === 'tyre' ? 1.2 : 1.0), s.z)
    } else {
      const tyresLeft = parts.some((p) => p.kind === 'tyre' && p.state === 'rest')
      for (const p of parts) if (p.state === 'rest' && (p.kind === 'tyre' || !tyresLeft)) consider(p.x - (p.kind === 'tyre' ? 1.2 : 0), p.z + (p.kind === 'engine' ? 1.3 : 0), p.x, p.y + 1.2, p.z)
      if (!tyresLeft && engine.state === 'hidden') {
        SY.piles.forEach((p, i) => {
          if (!searched.includes(i)) consider(p.x - p.r * 0.7, p.z - p.r * 0.7, p.x, 2.6, p.z)
        })
      }
    }
    if (best) guide.set(...best)
    else guide.clear()
  }

  // Carried in front of the (first-person) camera: the engine in both arms, a tyre
  // rolled along at your right side, edge-on so it does not block the view.
  function carryPose(p, facing, x = local.x, z = local.z) {
    const fx = Math.sin(facing)
    const fz = Math.cos(facing)
    const side = p.kind === 'tyre' ? 0.95 : 0
    const ahead = p.kind === 'tyre' ? 0.95 : 0.72
    p.mesh.position.set(x + fx * ahead - fz * side, p.kind === 'tyre' ? BUS.wheel.r + 0.02 : 0.72, z + fz * ahead + fx * side)
    p.mesh.rotation.set(0, facing, 0)
  }

  // A teammate's part follows them round the yard.
  function pick(p) {
    if (deps.crew?.claim(`carry:${p.id}`, p.id)) return // ours once the server says so
    lift(p)
  }
  function lift(p) {
    p.state = 'carried'
    carried = p
    sfx.pickup()
    guide.poke()
    refreshCard()
  }
  function takeWrench() {
    onCart.wrench.visible = false
    grantTool('wrench')
    deps.selectTool?.('wrench')
    sfx.pickup()
    deps.hud?.toast('Got the Wrench! It stays in your hotbar.', 'good')
    guide.poke()
    refreshCard()
  }
  // There it is: the engine comes out beside pile i.
  function reveal(i) {
    if (engine.state !== 'hidden') return
    const p = SY.piles[i]
    engine.state = 'rest'
    engine.x = p.x - p.r * 0.6
    engine.z = p.z - p.r * 0.6
    engine.mesh.visible = true
    engine.mesh.position.set(engine.x, engine.y, engine.z)
    engine.mesh.rotation.set(0, 0.4, 0)
    sfx.fixed()
    deps.hud?.toast('Found the engine!', 'good')
    refreshCard()
  }
  function search(i) {
    if (deps.crew?.claim(`search:${i}`)) return
    searchedBy(i, true)
  }
  // Pile i was searched; mine: by this player, who gets whatever is in it.
  function searchedBy(i, mine) {
    if (searched.includes(i)) return
    searched.push(i)
    const p = SY.piles[i]
    puff.fire(O.x + p.x, 1.0, O.z + p.z)
    if (searched.length >= SY.engineIn && engine.state === 'hidden') {
      if (!deps.crew?.claim('engineAt', i)) reveal(i)
    } else if (!mine) {
      // A teammate's find is theirs.
    } else if (searched.length % 2 === 1) {
      addCash(SY.scrapCash)
      sfx.buy()
      deps.hud?.toast(`Found some scrap: +$${SY.scrapCash}`, 'good')
    } else {
      sfx.click()
      deps.hud?.toast('Nothing useful here.')
    }
    guide.poke()
    refreshCard()
  }
  function fit(s) {
    const p = carried
    deps.crew?.world(`fit:${slots.indexOf(s)}`, p.id, true)
    deps.crew?.world(`carry:${p.id}`, '')
    place(s, p)
  }
  function place(s, p) {
    if (carried === p) carried = null
    s.fitted = true
    s.ghost.visible = false
    p.state = 'fitted'
    const ry = s.kind === 'tyre' && s.side < 0 ? Math.PI : 0
    p.anim = { t: 0, fx: p.mesh.position.x, fy: p.mesh.position.y, fz: p.mesh.position.z, fr: p.mesh.rotation.y, tx: s.x, ty: s.kind === 'engine' ? s.y - 0.55 * S : s.y, tz: s.z, tr: ry, hide: s.kind === 'engine' }
    puff.fire(O.x + s.x, s.y, O.z + s.z)
    sfx.fit()
    if (s.kind === 'engine') setTimeout(() => sfx.engineStart(), 350)
    guide.poke()
    if (slots.every((x) => x.fitted)) {
      done = true
      setTimeout(() => {
        sparkle.fire()
        sfx.fixed()
        onComplete()
      }, 500)
    }
    refreshCard()
  }

  // --- The team's job (crew.js facts) ----------------------------------------
  const partById = (id) => parts.find((p) => p.id === id)
  deps.crew?.on('carry:', (id, v, mine, by) => {
    const p = partById(id)
    if (!p || p.state === 'fitted') return
    if (v === '') {
      if (p.state !== 'held' || p.holder !== by) return
      // Dropped: back where it came from.
      p.state = 'rest'
      p.mesh.position.set(p.x, p.y, p.z)
      p.mesh.rotation.set(0, 0, 0)
    } else if (!mine) {
      if (carried === p) carried = null
      p.state = 'held'
      p.holder = by
    } else if (carried && carried !== p) deps.crew.world(`carry:${id}`, '') // one at a time
    else if (!carried) lift(p)
    refreshCard()
  })
  deps.crew?.on('fit:', (n, id) => {
    const s = slots[Number(n)]
    const p = partById(id)
    if (!s || !p) return
    if (!s.fitted) place(s, p)
    else if (p.state !== 'fitted') p.state = 'fitted'
  })
  deps.crew?.on('search:', (i, v, mine) => SY.piles[Number(i)] && searchedBy(Number(i), mine))
  deps.crew?.on('engineAt', (rest, i) => SY.piles[i] && reveal(i))

  function reset() {
    carried = null
    done = false
    progress = 0
    latch = false
    searched = []
    for (const p of parts) {
      p.anim = null
      if (p === engine) {
        p.state = 'hidden'
        p.mesh.visible = false
        continue
      }
      p.state = 'rest'
      p.holder = ''
      p.mesh.visible = true
      p.x = p.home.x
      p.z = p.home.z
      p.mesh.position.set(p.x, p.y, p.z)
      p.mesh.rotation.set(0, 0, 0)
    }
    for (const s of slots) {
      s.fitted = false
      s.ghost.visible = false // setActive(true) shows them once the job starts
    }
    // Tools already owned stay in the hotbar; the cart shows the ones still to take.
    onCart.wrench.visible = !ownsTool('wrench')
    onCart.welder.visible = true
    onCart.can.visible = true
    refreshCard()
  }
  reset()

  return {
    // Teammates' carried parts follow their feet (yard coordinates).
    updateHeld() {
      for (const p of parts) {
        if (p.state !== 'held') continue
        const at = deps.crew.pose(p.holder)
        if (at && at.f === 0) carryPose(p, at.yaw, at.x, at.z)
      }
    },
    get carrying() {
      return !!carried
    },
    get done() {
      return done
    },
    cart: onCart,
    reset,
    // Dev / testing: mark every slot fitted (no tweens or reward), as after the job.
    finish() {
      carried = null
      for (const s of slots) {
        s.fitted = true
        s.ghost.visible = false
      }
      for (const p of parts) p.state = 'fitted'
      engine.mesh.visible = false
      onCart.wrench.visible = false
      grantTool('wrench')
      done = true
      refreshCard()
    },
    // The ride bus has its own wheels and engine: put the fitted parts away.
    hideParts() {
      for (const p of parts) p.mesh.visible = false
    },
    setActive(on) {
      card.classList.toggle('on', on)
      if (!on) guide.hide()
      for (const s of slots) s.ghost.visible = on && !s.fitted
    },
    // Per frame. pos = player feet (world), facing, holding = E / prompt held.
    // Returns the prompt { text, progress } or null.
    update(dt, time, pos, facing, holding, active) {
      local.x = pos.x - O.x
      local.z = pos.z - O.z

      // Tweens of fitted parts.
      for (const p of parts) {
        if (!p.anim) continue
        const a = p.anim
        a.t = Math.min(1, a.t + dt / 0.4)
        const k = 1 - (1 - a.t) * (1 - a.t)
        p.mesh.position.set(a.fx + (a.tx - a.fx) * k, a.fy + (a.ty - a.fy) * k + Math.sin(a.t * Math.PI) * 0.5, a.fz + (a.tz - a.fz) * k)
        p.mesh.rotation.y = a.fr + (a.tr - a.fr) * k
        if (a.t >= 1) {
          if (a.hide) p.mesh.visible = false
          p.anim = null
        }
      }
      if (carried) carryPose(carried, facing)
      if (deps.crew?.active) this.updateHeld()

      // Ghosts pulse; the ones matching what you carry glow brighter.
      const pulse = 0.5 + 0.5 * Math.sin(time * 4)
      ghostMat.opacity = carried ? 0.35 + pulse * 0.4 : 0.12 + pulse * 0.1

      pickTarget()
      guide.update(dt, time, local.x, local.z, active && (!done || canBoard()))
      refreshCard()
      if (!active || done) {
        progress = 0
        return null
      }

      // Nearest action in reach.
      let text = null
      let hold = 0
      let key = ''
      let act = null
      const held = deps.held?.()
      if (!hasWrench()) {
        if (Math.hypot(C.x - local.x, C.z - local.z) < R.reach + 0.6) {
          text = 'Take Wrench'
          hold = R.pickHold
          key = 'wrench'
          act = takeWrench
        }
      } else if (carried) {
        let best = R.reach
        for (const s of slots) {
          if (s.fitted || s.kind !== carried.kind) continue
          const d = Math.hypot(s.stand.x - local.x, s.stand.z - local.z)
          if (d < best) {
            best = d
            if (s.kind === 'tyre' && held !== 'wrench') {
              text = 'Select the Wrench (hotbar) to fit the tyre'
              hold = 0
              key = 'need-wrench'
              act = null
            } else {
              text = `Fit ${carried.kind === 'tyre' ? 'Tyre' : 'Engine'}`
              hold = R.fitHold
              key = `fit:${s.x},${s.z}`
              act = () => fit(s)
            }
          }
        }
      } else {
        let best = R.reach
        for (const p of parts) {
          if (p.state !== 'rest') continue
          const d = Math.hypot(p.x - local.x, p.z - local.z)
          if (d < best) {
            best = d
            text = `Pick up ${p.kind === 'tyre' ? 'Tyre' : 'Engine'}`
            hold = R.pickHold
            key = `pick:${p.id}`
            act = () => pick(p)
          }
        }
        if (!text && engine.state === 'hidden') {
          SY.piles.forEach((p, i) => {
            if (searched.includes(i)) return
            const d = Math.hypot(p.x - local.x, p.z - local.z) - p.r
            if (d < best) {
              best = d
              text = 'Search Junk Pile'
              hold = SY.searchHold
              key = `search:${i}`
              act = () => search(i)
            }
          })
        }
      }
      if (!text) {
        progress = 0
        lastKey = ''
        return null
      }
      if (!act) return { text, progress: null }
      if (key !== lastKey) {
        progress = 0
        lastKey = key
      }
      if (!holding) latch = false
      if (holding && !latch) {
        progress += dt / hold
        if (hold > 1) sfx.ratchet()
        if (progress >= 1) {
          progress = 0
          latch = true
          act()
          return null
        }
      } else progress = Math.max(0, progress - dt * 3)
      return { text, progress }
    },
  }
}
