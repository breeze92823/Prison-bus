import { ConeGeometry, Group, Mesh } from 'three'
import { bake } from '../bake.js'
import { neon } from '../propkit.js'
import { mulberry32 } from '../textures.js'
import { box, canvasTexture, cyl, INSET, mat } from './kit.js'

// The prison transport bus, built from parts and baked to a handful of meshes.
// Faces +Z (front). About 25 m long, 7 m wide, 5 m tall (see BUS below).
// The door is on the bus's right (-X: facing +Z, -X is on your right), the
// driver on its left. `variant` picks the paint job; `armored` adds the spiked
// plating of the exclusive bus.
//
// Every detail (windows, bars, stripes, lights, plates) stands INSET proud of
// the body panel behind it, so no faces are coplanar.
export const BUS_VARIANTS = {
  yellow: { body: '#f2ac18', stripe: '#1b1c20', roof: '#f5b62b', trim: '#d9dde3' },
  red: { body: '#c9232a', stripe: '#1b1c20', roof: '#d63a3a', trim: '#e5e7ea' },
  rust: { body: '#7e5546', stripe: '#c97a2c', roof: '#6f4a3d', trim: '#a9a39c' },
  gold: { body: '#ffc928', stripe: '#9a6400', roof: '#ffd95e', trim: '#fff2b0', metal: 0.3, glow: '#6a4200' },
  blue: { body: '#2457c5', stripe: '#f2f4f7', roof: '#3166d8', trim: '#e5e7ea' },
  // The workshop wreck: rust-mottled paint, faded orange rails, some panes smashed out.
  wreck: { body: '#a0705f', stripe: '#d0782c', roof: '#8c6152', trim: '#8f8a84', rust: true, broken: [1, 4, 9] },
}

// Grime + rust blotches, painted once (greys tint the paint colour, so one map serves any body).
let rustTex = null
function rustTexture() {
  if (rustTex) return rustTex
  rustTex = canvasTexture(256, 256, (ctx, w, h) => {
    const rand = mulberry32(911)
    ctx.fillStyle = '#e6e0dc'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 260; i++) {
      const r = 3 + rand() * 22
      const v = 120 + Math.floor(rand() * 110)
      ctx.fillStyle = `rgba(${v},${Math.floor(v * 0.78)},${Math.floor(v * 0.66)},${0.18 + rand() * 0.3})`
      ctx.beginPath()
      ctx.ellipse(rand() * w, rand() * h, r, r * (0.4 + rand() * 0.8), rand() * 3, 0, Math.PI * 2)
      ctx.fill()
    }
    // Streaks running down from the window line.
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = `rgba(70,45,35,${0.08 + rand() * 0.12})`
      ctx.fillRect(rand() * w, rand() * h * 0.5, 1 + rand() * 3, 20 + rand() * 90)
    }
  })
  rustTex.wrapS = rustTex.wrapT = 1000 // RepeatWrapping
  return rustTex
}

// Bus dimensions (metres, bus frame: +Z forward, door on -X). The bus is built
// 2.4x a real school bus around human-size people, with a low floor you step
// straight onto from the street (no stairs) and a cabin wide enough for two
// players per bench and an aisle between. The ceiling is ~2.5x a player's height
// (a 2.4x-tall bus would put it 7 m up), so the body is ~5 m tall.
export const BUS = {
  W: 7.0, // body width
  z0: -12.4, // rear wall (outer)
  z1: 8.4, // front wall / windscreen (outer)
  y0: 0.15, // bottom of the skirts
  floor: 0.4, // top of the floor slab (one step up from the street)
  ceil: 4.8, // ceiling (inner)
  roof: 5.1, // top of the roof
  T: 0.12, // wall thickness
  hood: { z1: 12.2, top: 2.0, bottom: 0.75 }, // engine hood ahead of the windscreen
  screen: { y0: 2.15, y1: 4.4 }, // windscreen opening
  wheel: { r: 0.85, w: 0.7, x: 3.1, front: 10.4, rear: -9.25 },
  door: { side: -1, z0: 4.6, z1: 7.8, top: 4.2 }, // front door opening (floor..top)
  win: { y0: 1.5, y1: 4.2, half: 0.6, bars: [2.4, 3.3], z: [3.0, 1.5, 0, -1.5, -3, -4.5, -6, -7.5, -11] },
  driverWin: { z0: 6.2, z1: 8.3, y0: 2.2 }, // the driver's open side window (no bars), right up to the front corner
  arch: { half: 1.0 }, // rear wheel arch opening, half length (up to win.y0)
}
const W = BUS.W
const HW = W / 2
const BODY = { z0: BUS.z0, z1: BUS.z1, y0: BUS.y0, y1: BUS.roof }
const DOOR = BUS.door.side // the side (sign of x) the door is on
export const SHELL = { T: BUS.T, floorTop: BUS.floor, doorZ0: BUS.door.z0, doorZ1: BUS.door.z1, doorSide: DOOR }

let checkerTex = null
function checkerMat() {
  if (!checkerTex) {
    checkerTex = canvasTexture(64, 64, (ctx, w, h) => {
      for (let y = 0; y < 4; y++) {
        for (let x = 0; x < 4; x++) {
          ctx.fillStyle = (x + y) % 2 ? '#e9d9c4' : '#9b7b61'
          ctx.fillRect((x * w) / 4, (y * h) / 4, w / 4, h / 4)
        }
      }
    })
    checkerTex.wrapS = checkerTex.wrapT = 1000
    checkerTex.repeat.set(W / 1.6, (BODY.z1 - BODY.z0) / 1.6) // 0.4 m checks
  }
  return mat('#ffffff', { map: checkerTex, roughness: 0.8 })
}

// One side wall split into runs along z: [z0, z1, kind]. Kinds: 'win' (open
// barred window over a lower panel), 'pillar' (solid up to the window tops),
// 'door' (open from the floor), 'drv' (the driver's open window over a taller
// panel), 'arch' (rear wheel arch opening under a solid panel).
function sideRuns(s) {
  const { win, door, driverWin, wheel, arch } = BUS
  const cuts = win.z.map((z) => [z - win.half, z + win.half, 'win'])
  if (s === DOOR) cuts.push([door.z0, door.z1, 'door'])
  else cuts.push([driverWin.z0, driverWin.z1, 'drv'])
  cuts.push([wheel.rear - arch.half, wheel.rear + arch.half, 'arch'])
  cuts.sort((a, b) => a[0] - b[0])
  const runs = []
  let from = BODY.z0
  for (const c of cuts) {
    if (c[0] > from + 1e-3) runs.push([from, c[0], 'pillar'])
    runs.push(c)
    from = c[1]
  }
  if (BODY.z1 > from + 1e-3) runs.push([from, BODY.z1, 'pillar'])
  return runs
}

// The hollow shell of the drivable bus: floor, side walls with open barred
// windows, the door gap and the driver's window, front and rear walls, an open
// windscreen, a roof and a checkered ceiling. Roof + ceiling go to `roofG`
// (baked without shadow casting so the cabin stays lit).
function buildShell(g, roofG, { paint, roofPaint, trim, dark, stripe }) {
  const { T, floor, ceil, win, door, driverWin, screen } = BUS
  const len = BODY.z1 - BODY.z0
  const zc = (BODY.z0 + BODY.z1) / 2
  const inner = W - 2 * T - 0.01
  box(g, W - 2 * T, floor - BODY.y0, len - 2 * T, paint, 0, (floor + BODY.y0) / 2, zc) // floor slab
  for (const s of [-1, 1]) {
    const x = s * (HW - T / 2)
    for (const [a, b, kind] of sideRuns(s)) {
      const zm = (a + b) / 2
      const d = b - a
      if (kind === 'pillar') box(g, T, win.y1 - BODY.y0, d, paint, x, (win.y1 + BODY.y0) / 2, zm)
      else if (kind === 'win') {
        box(g, T, win.y0 - BODY.y0, d, paint, x, (win.y0 + BODY.y0) / 2, zm)
        for (const y of win.bars) box(g, 0.07, 0.07, d + 0.02, trim, x, y, zm)
      } else if (kind === 'drv') box(g, T, driverWin.y0 - BODY.y0, d, paint, x, (driverWin.y0 + BODY.y0) / 2, zm)
      else if (kind === 'arch') {
        box(g, T, win.y1 - win.y0, d, paint, x, (win.y1 + win.y0) / 2, zm)
        box(g, T + 0.06, 0.1, d, dark, x, win.y0 - 0.05, zm) // arch lip
      } else if (kind === 'door') box(g, T + 0.02, floor - BODY.y0 + 0.02, d, dark, x, (floor + BODY.y0) / 2, zm) // sill
    }
    // Band from the window tops to the roof, full length.
    box(g, T, ceil + 0.05 - win.y1, len, paint, x, (ceil + 0.05 + win.y1) / 2, zc)
    // Rub rails outside, split round the door and the rear arch.
    const gaps = [[BUS.wheel.rear - BUS.arch.half, BUS.wheel.rear + BUS.arch.half]]
    if (s === DOOR) gaps.push([door.z0, door.z1])
    gaps.sort((p, q) => p[0] - q[0])
    let from = BODY.z0 + 0.1
    for (const [ga, gb] of [...gaps, [BODY.z1 - 0.1, BODY.z1]]) {
      if (ga - 0.05 > from) for (const y of [0.95, 1.3]) box(g, 0.06, 0.12, ga - 0.05 - from, stripe, s * (HW + INSET), y, (from + ga - 0.05) / 2)
      from = gb + 0.05
    }
  }
  // Door frame posts.
  for (const z of [door.z0, door.z1]) box(g, T + 0.05, door.top - floor, 0.12, dark, DOOR * (HW - T / 2), (door.top + floor) / 2, z)
  // Rear wall, front wall under the windscreen, windscreen posts, header.
  box(g, inner, ceil + 0.05 - BODY.y0, T, paint, 0, (ceil + 0.05 + BODY.y0) / 2, BODY.z0 + T / 2)
  box(g, inner, screen.y0 - BODY.y0, T, paint, 0, (screen.y0 + BODY.y0) / 2, BODY.z1 - T / 2)
  box(g, inner, ceil + 0.05 - screen.y1, T, paint, 0, (ceil + 0.05 + screen.y1) / 2, BODY.z1 - T / 2)
  for (const x of [-1, 0, 1]) box(g, x ? 0.12 : 0.16, screen.y1 - screen.y0, T + 0.01, paint, x * (HW - T - 0.06), (screen.y0 + screen.y1) / 2, BODY.z1 - T / 2)
  const glass = mat('#a9cfe3', { transparent: true, opacity: 0.14, roughness: 0.05, metalness: 0.2, depthWrite: false })
  box(g, inner - 0.6, screen.y1 - screen.y0, 0.02, glass, 0, (screen.y0 + screen.y1) / 2, BODY.z1 - T / 2)
  // Roof, roof cap and the checkered ceiling (no shadows).
  box(roofG, W + 0.04, BUS.roof - 0.12 - ceil, len + 0.04, roofPaint, 0, (BUS.roof - 0.12 + ceil) / 2, zc)
  box(roofG, W - 0.5, 0.2, len - 0.8, roofPaint, 0, BUS.roof - 0.1, zc, { round: 0.08 })
  box(roofG, W - 2 * T - 0.04, 0.02, len - 2 * T - 0.04, checkerMat(), 0, ceil - 0.01, zc)
}

function buildBody(v, armored, hollow = false) {
  const g = new Group()
  const glow = v.glow ? { emissive: v.glow } : {}
  const grime = v.rust ? { map: rustTexture(), roughness: 0.85 } : {}
  const paint = mat(v.body, { roughness: 0.45, metalness: v.metal ?? 0.1, ...glow, ...grime })
  const roofPaint = mat(v.roof, { roughness: 0.5, metalness: v.metal ?? 0.1, ...glow, ...grime })
  const smashed = mat('#0d0e11', { roughness: 0.95 }) // a smashed-out pane: the dark cabin behind
  const stripe = mat(v.stripe, { roughness: 0.5 })
  const trim = mat(v.trim, { roughness: 0.35, metalness: 0.6 })
  const dark = mat('#1d2026', { roughness: 0.8 })
  const glass = mat('#1e3346', { roughness: 0.08, metalness: 0.4, envMapIntensity: 1.4 })
  const rubber = mat('#16171a', { roughness: 0.9 })
  const { hood, screen, win, door, driverWin, wheel } = BUS

  const len = BODY.z1 - BODY.z0
  const zc = (BODY.z0 + BODY.z1) / 2
  const h = BODY.y1 - BODY.y0
  if (hollow) {
    g.userData.roof = new Group()
    buildShell(g, g.userData.roof, { paint, roofPaint, trim, dark, stripe })
  } else {
    // Main box + a slightly narrower roof cap (overlaps inside the body, its top is higher: no shared faces).
    box(g, W, h - 0.1, len, paint, 0, BODY.y0 + (h - 0.1) / 2, zc, { round: 0.3 })
    box(g, W - 0.5, 0.2, len - 0.8, roofPaint, 0, BUS.roof - 0.1, zc, { round: 0.08 })
  }
  // Hood (engine) + grille, front fenders over the front wheels.
  const hl = hood.z1 - BODY.z1
  box(g, W - 0.6, hood.top - hood.bottom, hl, paint, 0, (hood.top + hood.bottom) / 2, BODY.z1 + hl / 2 - 0.05, { round: 0.3 })
  box(g, 3.4, 0.85, 0.1, dark, 0, 1.3, hood.z1 - 0.05 + INSET)
  for (let i = -5; i <= 5; i++) box(g, 0.08, 0.8, 0.08, trim, i * 0.3, 1.3, hood.z1 + INSET * 2)
  for (const s of [-1, 1]) box(g, 1.0, 0.24, 2.3, paint, s * wheel.x, wheel.r * 2 + 0.17, wheel.front, { round: 0.08 })
  // Chassis under the hood + bumpers.
  box(g, W - 1.4, 0.5, hl + 0.6, dark, 0, 0.75, BODY.z1 + hl / 2)
  box(g, W - 0.3, 0.42, 0.32, rubber, 0, 0.72, hood.z1 + 0.12)
  box(g, W + 0.1, 0.38, 0.3, rubber, 0, 0.5, BODY.z0 - 0.14)
  // Windscreen (two panes with a pillar) on the closed body.
  const sy = (screen.y0 + screen.y1) / 2
  const sh = screen.y1 - screen.y0
  if (!hollow) for (const s of [-1, 1]) box(g, HW - 0.4, sh, 0.06, glass, s * (HW / 2 + 0.05), sy, BODY.z1 + INSET)
  box(g, 0.18, sh + 0.06, 0.08, dark, 0, sy, BODY.z1 + INSET * 1.5)
  // Side windows with prison bars, the door, wheel arch shadows, mirrors.
  let pane = 0
  for (const s of [-1, 1]) {
    const x = s * (HW + INSET)
    if (!hollow) {
      const wy = (win.y0 + win.y1) / 2
      for (const z of win.z) {
        box(g, 0.05, win.y1 - win.y0 - 0.1, win.half * 2 - 0.1, v.broken?.includes(pane++) ? smashed : glass, x, wy, z)
        for (const y of win.bars) box(g, 0.06, 0.07, win.half * 2, trim, x + s * INSET, y, z)
      }
      if (s !== DOOR) box(g, 0.05, win.y1 - driverWin.y0 - 0.1, driverWin.z1 - driverWin.z0 - 0.1, glass, x, (win.y1 + driverWin.y0) / 2, (driverWin.z0 + driverWin.z1) / 2)
      for (const y of [0.95, 1.3]) box(g, 0.05, 0.12, len - 0.3, stripe, x, y, zc)
    }
    box(g, 0.05, win.y0 - 0.1, BUS.arch.half * 2, dark, x + s * INSET, (win.y0 + 0.1) / 2, wheel.rear) // rear arch shadow
    box(g, 0.08, 0.08, 1.4, trim, s * (HW + 0.6), 3.0, BODY.z1 + 0.5, { ry: s * 0.4 })
    box(g, 0.2, 1.0, 0.5, dark, s * (HW + 1.05), 2.8, BODY.z1 + 1.0)
  }
  // Door (right side, front): two glass leaves on the closed body.
  if (!hollow) {
    const dz = door.z1 - door.z0
    for (const k of [0.25, 0.75]) box(g, 0.05, door.top - BUS.floor - 0.1, dz / 2 - 0.08, glass, DOOR * (HW + INSET), (door.top + BUS.floor) / 2, door.z0 + dz * k)
    box(g, 0.05, door.top - BUS.floor, 0.1, dark, DOOR * (HW + INSET * 2), (door.top + BUS.floor) / 2, (door.z0 + door.z1) / 2)
  }
  // Rear: emergency door + window + plate.
  box(g, 2.4, 3.2, 0.05, paint, 0, 2.0, BODY.z0 - INSET)
  box(g, 2.0, 1.3, 0.05, glass, 0, 2.8, BODY.z0 - INSET * 2)
  box(g, 1.1, 0.4, 0.05, mat('#e8e8e8'), 0, 0.95, BODY.z0 - INSET * 2) // plate
  // Lights: headlights, tail lights, roof marker lights (neon, they glow).
  const head = neon('#fff6d8', 2.2)
  const tail = neon('#ff2a1a', 3)
  const amber = neon('#ff9a1a', 3)
  for (const s of [-1, 1]) {
    cyl(g, 0.38, 0.38, 0.12, head, s * 2.45, 1.35, hood.z1 + 0.02, { rx: Math.PI / 2, seg: 16 })
    box(g, 0.6, 0.7, 0.06, tail, s * 2.7, 1.6, BODY.z0 - INSET)
    for (const z of [BODY.z1 - 0.4, BODY.z0 + 0.4]) cyl(g, 0.22, 0.22, 0.16, z > 0 ? amber : tail, s * 2.4, BUS.roof + 0.06, z, { seg: 10 })
  }
  if (armored) {
    const steel = mat('#3a3d44', { roughness: 0.4, metalness: 0.8 })
    const spike = new ConeGeometry(0.28, 1.3, 8)
    // Ram plate and spikes on the front, armour plates on the roof edges.
    box(g, W + 0.6, 1.8, 0.4, steel, 0, 1.2, hood.z1 + 0.5)
    for (let i = -3; i <= 3; i++) {
      const m = new Mesh(spike, steel)
      m.rotation.x = Math.PI / 2
      m.position.set(i * 0.95, 1.2, hood.z1 + 1.3)
      g.add(m)
    }
    for (const s of [-1, 1]) {
      box(g, 0.3, 0.7, len - 1.4, steel, s * (HW - 0.25), BUS.roof + 0.3, zc)
      for (let i = 0; i < 7; i++) {
        const m = new Mesh(spike, steel)
        m.position.set(s * (HW - 0.25), BUS.roof + 1.2, BODY.z0 + 1.6 + i * 2.95)
        g.add(m)
      }
    }
    // A fin on the back.
    box(g, 0.35, 2.0, 2.8, paint, 0, BUS.roof + 1.0, BODY.z0 + 1.6, { rx: -0.3 })
  }
  return g
}

// One wheel (tyre + hub + nuts), baked once and shared by every bus.
let wheelTemplate = null
// Exported for the workshop: loose tyres the player carries and fits.
export function wheelModel(side) {
  if (!wheelTemplate) {
    const tyre = mat('#1a1b1e', { roughness: 0.95 })
    const hub = mat('#b9bec6', { roughness: 0.3, metalness: 0.7 })
    const w = new Group()
    const { r, w: tw } = BUS.wheel
    cyl(w, r, r, tw, tyre, 0, 0, 0, { rz: Math.PI / 2, seg: 24 })
    cyl(w, r * 0.55, r * 0.55, 0.06, hub, tw / 2 + INSET / 2, 0, 0, { rz: Math.PI / 2, seg: 16 })
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2
      cyl(w, 0.06, 0.06, 0.06, tyre, tw / 2 + 0.05, Math.sin(a) * r * 0.32, Math.cos(a) * r * 0.32, { rz: Math.PI / 2, seg: 6 })
    }
    wheelTemplate = bake(w, true)
  }
  const m = wheelTemplate.clone()
  if (side < 0) m.rotation.y = Math.PI // hub faces outward on both sides
  return m
}

function buildWheels() {
  const g = new Group()
  const wheels = []
  for (const z of [BUS.wheel.front, BUS.wheel.rear]) {
    for (const s of [-1, 1]) {
      const w = new Group() // spins about X; the inner model is flipped per side
      w.position.set(s * BUS.wheel.x, BUS.wheel.r, z)
      w.add(wheelModel(s))
      g.add(w)
      wheels.push(w)
    }
  }
  return { g, wheels }
}

const templates = new Map()
// A bus model: { root, wheels[], roll(distance) }. Geometry is shared between
// instances; `still` buses (displays, parked) bake their wheels in as well, and
// `wheels: false` leaves them off altogether (the workshop wreck sits on its belly).
export function makeBus(variant = 'yellow', { armored = false, still = false, wheels: withWheels = true, hollow = false } = {}) {
  if (!withWheels) still = true
  const key = `${variant}|${armored}|${still}|${withWheels}|${hollow}`
  let body = templates.get(key)
  if (!body) {
    const parts = buildBody(BUS_VARIANTS[variant], armored, hollow)
    if (still && withWheels) parts.add(buildWheels().g)
    body = bake(parts, true)
    if (parts.userData.roof) body.add(bake(parts.userData.roof, false)) // the drivable bus: roof casts no shadow
    body.traverse((o) => {
      if (o.isMesh) o.receiveShadow = true
    })
    templates.set(key, body)
  }
  const root = new Group()
  root.add(body.clone())
  let wheels = []
  if (!still) {
    const w = buildWheels()
    root.add(w.g)
    wheels = w.wheels
  }
  return {
    root,
    wheels,
    // Roll the wheels by a distance travelled (m).
    roll(distance) {
      for (const w of wheels) w.rotation.x += distance / BUS.wheel.r
    },
  }
}
