import { BufferAttribute, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group, LatheGeometry, Mesh, Shape, SphereGeometry, Vector2 } from 'three'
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

// Grime + rust, painted once (greys tint the paint colour, so one map serves any
// body): mottled weathered paint, orange-brown rust patches with dark pitting,
// streaks running down. It tiles; makeBus projects it in metres (RUST_TILE) so
// every panel of the bus shares one scale instead of stretching per face.
const RUST_TILE = 3.2 // m of bus per texture repeat
let rustTex = null
function rustTexture() {
  if (rustTex) return rustTex
  rustTex = canvasTexture(512, 512, (ctx, w, h) => {
    const rand = mulberry32(911)
    ctx.fillStyle = '#ece4df'
    ctx.fillRect(0, 0, w, h)
    // Draws a blob at (x, y) and its wrapped copies, so the map tiles seamlessly.
    const blob = (x, y, rx, ry, rot, fill) => {
      ctx.fillStyle = fill
      for (const ox of [-w, 0, w]) {
        for (const oy of [-h, 0, h]) {
          if (x + ox < -rx * 2 || x + ox > w + rx * 2 || y + oy < -rx * 2 || y + oy > h + rx * 2) continue
          ctx.beginPath()
          ctx.ellipse(x + ox, y + oy, rx, ry, rot, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }
    // Faded paint: big soft light and dark clouds.
    for (let i = 0; i < 140; i++) {
      const v = 175 + Math.floor(rand() * 80)
      blob(rand() * w, rand() * h, 20 + rand() * 60, 14 + rand() * 40, rand() * 3, `rgba(${v},${Math.floor(v * 0.9)},${Math.floor(v * 0.86)},${0.12 + rand() * 0.18})`)
    }
    // Rust patches: clusters of orange-brown blotches with a darker core.
    for (let c = 0; c < 26; c++) {
      const cx = rand() * w
      const cy = rand() * h
      const size = 8 + rand() * 30
      for (let i = 0; i < 9; i++) {
        const r = size * (0.3 + rand() * 0.7)
        const tone = rand()
        const col = tone < 0.5 ? `rgba(160,96,64,${0.14 + rand() * 0.2})` : `rgba(120,72,52,${0.14 + rand() * 0.2})`
        blob(cx + (rand() - 0.5) * size * 2, cy + (rand() - 0.5) * size * 2, r, r * (0.5 + rand() * 0.6), rand() * 3, col)
      }
      blob(cx, cy, size * 0.3, size * 0.22, rand() * 3, `rgba(80,48,36,${0.16 + rand() * 0.18})`)
    }
    // Pitting: small dark specks everywhere.
    for (let i = 0; i < 500; i++) blob(rand() * w, rand() * h, 0.6 + rand() * 1.8, 0.6 + rand() * 1.4, 0, `rgba(70,44,34,${0.1 + rand() * 0.22})`)
    // Streaks running down.
    for (let i = 0; i < 70; i++) {
      const x = rand() * w
      const y = rand() * h
      const len = 30 + rand() * 140
      const g = ctx.createLinearGradient(0, y, 0, y + len)
      g.addColorStop(0, `rgba(96,60,44,${0.1 + rand() * 0.14})`)
      g.addColorStop(1, 'rgba(96,56,38,0)')
      ctx.fillStyle = g
      const sw = 1 + rand() * 3
      ctx.fillRect(x, y, sw, len)
      if (y + len > h) ctx.fillRect(x, y - h, sw, len)
    }
  })
  rustTex.wrapS = rustTex.wrapT = 1000 // RepeatWrapping
  return rustTex
}

// Box-projects UVs in metres (each triangle picks the axis its normal faces most),
// so the rust texture keeps one scale over every part of a baked bus body.
function projectUV(geo, tile) {
  const p = geo.attributes.position
  const n = geo.attributes.normal
  if (!p || !n) return
  const uv = new Float32Array(p.count * 2)
  for (let i = 0; i < p.count; i += 3) {
    // Per triangle (bake leaves geometry non-indexed), from its first vertex normal.
    const ax = Math.abs(n.getX(i))
    const ay = Math.abs(n.getY(i))
    const az = Math.abs(n.getZ(i))
    for (let k = i; k < Math.min(i + 3, p.count); k++) {
      const x = p.getX(k)
      const y = p.getY(k)
      const z = p.getZ(k)
      let u
      let v
      if (ax >= ay && ax >= az) [u, v] = [z, y]
      else if (ay >= az) [u, v] = [x, z]
      else [u, v] = [x, y]
      uv[k * 2] = u / tile
      uv[k * 2 + 1] = v / tile
    }
  }
  geo.setAttribute('uv', new BufferAttribute(uv, 2))
}

// A mesh of any geometry, placed and scaled (scale is in the mesh's own axes).
function part(parent, geo, material, x, y, z, { rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1 } = {}) {
  const m = new Mesh(geo, material)
  m.position.set(x, y, z)
  m.rotation.set(rx, ry, rz)
  m.scale.set(sx, sy, sz)
  m.castShadow = true
  m.receiveShadow = true
  parent.add(m)
  return m
}

// A side profile (a Shape drawn in (z, y), z along the bus) extruded `width` across
// the bus and centred on x = 0; rounded edges via the bevel. Cached per name.
const profiles = new Map()
function profileGeo(name, width, draw, bevel = 0.08) {
  let g = profiles.get(name)
  if (!g) {
    const s = new Shape()
    draw(s)
    g = new ExtrudeGeometry(s, { depth: width, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 18 })
    g.translate(0, 0, -width / 2)
    g.rotateY(-Math.PI / 2) // shape x -> bus z, extrusion -> across the bus
    profiles.set(name, g)
  }
  return g
}

// Shared curved pieces.
let shapes = null
function busShapes() {
  if (shapes) return shapes
  const { wheel, hood } = BUS
  const A = wheel.r + 0.2 // arch radius round a wheel
  const wy = wheel.cy // wheel centre height (bus frame)
  // Front fender (z relative to the front axle): an arch over the wheel, a vertical
  // front face, then the school-bus curve up and back into the cowl.
  const back = BUS.z1 - wheel.front - 0.05
  const front = hood.z1 - wheel.front - 0.3
  const lo = hood.bottom
  const archAt = (y) => Math.sqrt(A * A - (y - wy) ** 2)
  const fender = profileGeo('fender', 0.86, (s) => {
    const a0 = Math.asin((lo - wy) / A)
    s.moveTo(back, lo)
    s.lineTo(-archAt(lo), lo)
    s.absarc(0, wy, A, Math.PI - a0, a0, true)
    s.lineTo(front, lo)
    s.lineTo(front, 1.45)
    s.quadraticCurveTo(front, 2.02, 0.2, 2.04)
    s.lineTo(back, 2.04)
  })
  // The hood between the fenders: vertical grille face, then a rounded crown.
  const hz1 = hood.z1 - wheel.front - 0.2
  const hoodBody = profileGeo('hood', 5.0, (s) => {
    s.moveTo(back, lo)
    s.lineTo(hz1, lo)
    s.lineTo(hz1, 1.66)
    s.quadraticCurveTo(hz1, 1.9, hz1 - 0.45, 1.93)
    s.lineTo(back, 1.98)
  }, 0.1)
  // Rear wheel arch flare: a half ring proud of the side panel.
  const flare = profileGeo('flare', 0.08, (s) => {
    s.moveTo(1.5, 0)
    s.absarc(0, 0, 1.5, 0, Math.PI, false)
    s.lineTo(-1.25, 0)
    s.absarc(0, 0, 1.25, Math.PI, 0, true)
  }, 0.03)
  shapes = {
    fender,
    hoodBody,
    flare,
    crown: new CylinderGeometry(1, 1, 1, 28, 1, true), // unit, axis Y (scaled per use)
    cap: new SphereGeometry(1, 24, 12),
    liner: new CylinderGeometry(1, 1, 1, 18, 1, true, 0, Math.PI), // half pipe: the upper half once turned rz = PI/2
  }
  return shapes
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
  // The body rides `lift` m up on its wheels: bus frame y = 0 is the body's own base, the
  // ground is at y = -lift (trip.js raises the pose by it; static buses lift their frame).
  lift: 0.4,
  wheel: { r: 1.05, cy: 0.65, w: 0.7, x: 3.1, front: 10.4, rear: -9.25 }, // cy = centre height in the bus frame (r - lift)
  door: { side: -1, z0: 4.6, z1: 7.8, top: 4.2 }, // front door opening (floor..top)
  win: { y0: 1.5, y1: 4.2, half: 0.6, bars: [2.4, 3.3], z: [3.0, 1.5, 0, -1.5, -3, -4.5, -6, -7.5, -11] },
  driverWin: { z0: 6.2, z1: 8.3, y0: 2.2 }, // the driver's open side window (no bars), right up to the front corner
  arch: { half: 1.15 }, // rear wheel arch opening, half length (up to win.y0)
}
const W = BUS.W
const HW = W / 2
const BODY = { z0: BUS.z0, z1: BUS.z1, y0: BUS.y0, y1: BUS.roof }
const DOOR = BUS.door.side // the side (sign of x) the door is on
// Boarding steps outside the door (bus frame): [x0, x1] out from the centreline, top y.
// The ground is at -lift and the cabin floor at ~0.42, so two equal rises of ~0.27 m
// (under PHYSICS.stepHeight): players walk straight in without jumping.
export const STEPS = [[HW - 0.02, HW + 0.5, 0.14], [HW + 0.5, HW + 0.95, -0.13]]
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
  box(roofG, W + 0.04, BUS.roof - 0.12 - ceil, len + 0.04, roofPaint, 0, (BUS.roof - 0.12 + ceil) / 2, zc, { round: 0.1 })
  box(roofG, W - 0.5, 0.2, len - 0.8, roofPaint, 0, BUS.roof - 0.1, zc, { round: 0.08 })
  box(roofG, W - 2 * T - 0.04, 0.02, len - 2 * T - 0.04, checkerMat(), 0, ceil - 0.01, zc)
}

// The three thin rails along a side (on the door side split round the door, on
// both sides round the rear arch flare).
function sideStripes(g, s, stripe) {
  const { door, wheel } = BUS
  const gaps = [[wheel.rear - 1.56, wheel.rear + 1.56]]
  if (s === DOOR) gaps.push([door.z0 - 0.05, door.z1 + 0.05])
  gaps.sort((p, q) => p[0] - q[0])
  let from = BODY.z0 + 0.12
  for (const [ga, gb] of [...gaps, [BODY.z1 - 0.12, BODY.z1]]) {
    if (ga > from + 0.05) for (const y of [0.98, 1.18, 1.38]) box(g, 0.05, 0.08, ga - from, stripe, s * (HW + INSET), y, (from + ga) / 2)
    from = gb
  }
}

// A round lamp facing +z (dz = 1) or -z (dz = -1): chrome rim + glowing lens.
function lamp(g, x, y, z, dz, r, lens, rim) {
  cyl(g, r + 0.05, r + 0.05, 0.08, rim, x, y, z + dz * 0.04, { rx: Math.PI / 2, seg: 18 })
  cyl(g, r, r, 0.06, lens, x, y, z + dz * 0.08, { rx: Math.PI / 2, seg: 18 })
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
  const well = mat('#141518', { roughness: 0.9, side: 2 }) // inside the wheel arches (seen from below: double sided)
  const glass = mat('#1e3346', { roughness: 0.08, metalness: 0.4, envMapIntensity: 1.4 })
  const rubber = mat('#16171a', { roughness: 0.9 })
  const chrome = mat('#c9ccd1', { roughness: 0.25, metalness: 0.85 })
  const bumper = mat('#3a3c41', { roughness: 0.55, metalness: 0.5 })
  const grilleBar = mat('#d8ccc6', { roughness: 0.45, metalness: 0.35 })
  const { hood, screen, win, door, driverWin, wheel } = BUS
  const sh = busShapes()

  const len = BODY.z1 - BODY.z0
  const zc = (BODY.z0 + BODY.z1) / 2
  const archZ0 = wheel.rear - BUS.arch.half
  const archZ1 = wheel.rear + BUS.arch.half
  if (hollow) {
    g.userData.roof = new Group()
    buildShell(g, g.userData.roof, { paint, roofPaint, trim, dark, stripe })
  } else {
    // Upper body (window line to the roof, rounded edges) over lower panels that
    // stop at the rear wheel arches, a dark well between them; a roof cap on top.
    const yS = win.y0
    const lowTop = 1.8
    box(g, W, BUS.roof - 0.1 - yS, len, paint, 0, (yS + BUS.roof - 0.1) / 2, zc, { round: 0.3 })
    for (const [a, b] of [[BODY.z0 + 0.02, archZ0], [archZ1, BODY.z1 - 0.02]]) box(g, W - 0.04, lowTop - BODY.y0, b - a, paint, 0, (lowTop + BODY.y0) / 2, (a + b) / 2, { round: 0.1 })
    box(g, W - 1.7, lowTop - BODY.y0, archZ1 - archZ0 + 0.04, dark, 0, (lowTop + BODY.y0) / 2, wheel.rear)
    box(g, W - 0.5, 0.2, len - 0.8, roofPaint, 0, BUS.roof - 0.1, zc, { round: 0.08 })
  }

  // --- The nose: a rounded school-bus hood between two curved fenders ---------
  const F = wheel.front
  part(g, sh.hoodBody, paint, 0, 0, F)
  const cz0 = BODY.z1 + 0.05
  const cz1 = hood.z1 - 0.8
  part(g, sh.crown, paint, 0, 1.95, (cz0 + cz1) / 2, { rx: Math.PI / 2, sx: 2.3, sy: cz1 - cz0, sz: 0.2 }) // the crown
  part(g, sh.cap, paint, 0, 1.95, cz1, { sx: 2.3, sy: 0.2, sz: 0.55 }) // its rounded front end
  for (const s of [-1, 1]) {
    part(g, sh.fender, paint, s * 3.15, 0, F)
    part(g, sh.liner, well, s * 3.15, wheel.cy, F, { rz: Math.PI / 2, sx: 1.16, sy: 0.84, sz: 1.16 }) // arch liner
    // Headlight in the fender's front face, a small amber lamp over it.
    lamp(g, s * 3.15, 1.1, F + 1.58, 1, 0.21, neon('#fff6d8', 2.2), chrome)
    box(g, 0.34, 0.14, 0.06, neon('#ff9a1a', 3), s * 3.15, 1.48, F + 1.6)
  }
  // Grille: a dark plate behind a pale frame of square openings (5 x 3).
  const gz = hood.z1 - 0.1
  const gy0 = 0.76
  const gy1 = 1.64
  box(g, 3.1, gy1 - gy0 + 0.16, 0.05, grilleBar, 0, (gy0 + gy1) / 2, gz + 0.02, { round: 0.02 })
  box(g, 2.9, gy1 - gy0, 0.05, rubber, 0, (gy0 + gy1) / 2, gz + 0.04)
  for (let i = 0; i <= 5; i++) box(g, 0.1, gy1 - gy0, 0.07, grilleBar, -1.4 + i * 0.56, (gy0 + gy1) / 2, gz + 0.08)
  for (let i = 0; i <= 3; i++) box(g, 2.9, 0.09, 0.07, grilleBar, 0, gy0 + ((gy1 - gy0) * i) / 3, gz + 0.08)
  // Chassis under the hood, front and rear bumpers.
  const hl = hood.z1 - BODY.z1
  box(g, 4.6, 0.3, hl + 0.4, dark, 0, 0.6, BODY.z1 + hl / 2)
  box(g, W - 0.2, 0.36, 0.34, bumper, 0, 0.6, hood.z1 + 0.08, { round: 0.1 })
  box(g, W + 0.1, 0.38, 0.3, rubber, 0, 0.5, BODY.z0 - 0.14)

  // --- Front of the body: windscreen, visor, marker lights ------------------
  const sy = (screen.y0 + screen.y1) / 2
  const shh = screen.y1 - screen.y0
  if (!hollow) for (const s of [-1, 1]) box(g, HW - 0.4, shh, 0.06, glass, s * (HW / 2 + 0.05), sy, BODY.z1 + INSET)
  box(g, 0.18, shh + 0.06, 0.08, dark, 0, sy, BODY.z1 + INSET * 1.5)
  box(g, W - 0.5, 0.1, 0.34, paint, 0, screen.y1 + 0.05, BODY.z1 + 0.17, { round: 0.04 }) // visor over the windscreen
  const red = neon('#ff4458', 3)
  const amber = neon('#ff8a1a', 3)
  for (const s of [-1, 1]) {
    lamp(g, s * 2.75, 4.7, BODY.z1, 1, 0.17, red, chrome)
    lamp(g, s * 2.1, 4.7, BODY.z1, 1, 0.17, amber, chrome)
  }

  // --- Sides: windows with bars, stripes, rear arch flares, mirrors ----------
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
    }
    sideStripes(g, s, stripe)
    // Rear wheel arch: a flared lip round the opening and a dark liner over the wheel.
    part(g, sh.flare, paint, s * (HW + 0.06), wheel.cy, wheel.rear)
    part(g, sh.liner, well, s * (HW - 0.36), wheel.cy, wheel.rear, { rz: Math.PI / 2, sx: 1.2, sy: 0.72, sz: 1.2 })
    // Mirror: two chrome arms out from the front corner, a tall black head.
    for (const y of [3.05, 2.45]) box(g, 0.07, 0.07, 1.4, chrome, s * (HW + 0.6), y, BODY.z1 + 0.5, { ry: s * 0.4 })
    box(g, 0.22, 1.05, 0.5, dark, s * (HW + 1.08), 2.75, BODY.z1 + 1.0, { round: 0.08 })
  }
  // Door (right side, front): two glass leaves on the closed body.
  if (!hollow) {
    const dz = door.z1 - door.z0
    for (const k of [0.25, 0.75]) box(g, 0.05, door.top - BUS.floor - 0.1, dz / 2 - 0.08, glass, DOOR * (HW + INSET), (door.top + BUS.floor) / 2, door.z0 + dz * k)
    box(g, 0.05, door.top - BUS.floor, 0.1, dark, DOOR * (HW + INSET * 2), (door.top + BUS.floor) / 2, (door.z0 + door.z1) / 2)
  }
  // Boarding steps under the door, down to the ground (ridebus.js STEPS are their colliders).
  for (const [x0, x1, top] of STEPS) {
    box(g, x1 - x0, top + BUS.lift - 0.02, door.z1 - door.z0 - 0.3, dark, DOOR * ((x0 + x1) / 2), (top - BUS.lift + 0.02) / 2, (door.z0 + door.z1) / 2)
    box(g, 0.1, 0.03, door.z1 - door.z0 - 0.34, stripe, DOOR * (x1 - 0.06), top + 0.01, (door.z0 + door.z1) / 2)
  }
  // Roof hatches.
  for (const z of [-5.5, 1.5]) box(g, 1.1, 0.12, 1.1, trim, 0, BUS.roof + 0.04, z, { round: 0.04 })
  // Rear: emergency door + window + plate, tail lights, marker lights up top.
  box(g, 2.4, 3.2, 0.05, paint, 0, 2.0, BODY.z0 - INSET)
  box(g, 2.0, 1.3, 0.05, glass, 0, 2.8, BODY.z0 - INSET * 2)
  box(g, 1.1, 0.4, 0.05, mat('#e8e8e8'), 0, 0.95, BODY.z0 - INSET * 2) // plate
  const tail = neon('#ff2a1a', 3)
  for (const s of [-1, 1]) {
    lamp(g, s * 2.7, 1.75, BODY.z0, -1, 0.26, tail, chrome)
    lamp(g, s * 2.7, 1.2, BODY.z0, -1, 0.2, amber, chrome)
    lamp(g, s * 2.6, 4.7, BODY.z0, -1, 0.15, tail, chrome)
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

// One wheel (tyre + rim + hub + nuts), baked once and shared by every bus.
let wheelTemplate = null
// Exported for the workshop: loose tyres the player carries and fits.
export function wheelModel(side) {
  if (!wheelTemplate) {
    const tyre = mat('#1b1c1f', { roughness: 0.92 })
    const steel = mat('#8d9299', { roughness: 0.4, metalness: 0.6 })
    const hubM = mat('#b3b8bf', { roughness: 0.3, metalness: 0.8 })
    const nut = mat('#141518', { roughness: 0.5, metalness: 0.4 })
    const w = new Group()
    const { r, w: tw } = BUS.wheel
    const h = tw / 2
    // Tyre: a lathe profile with rounded shoulders, turned so its axle runs along X.
    const prof = [[r * 0.62, -h], [r - 0.1, -h], [r - 0.03, -h + 0.05], [r, -h + 0.15], [r, h - 0.15], [r - 0.03, h - 0.05], [r - 0.1, h], [r * 0.62, h]]
    part(w, new LatheGeometry(prof.map(([a, b]) => new Vector2(a, b)), 36), tyre, 0, 0, 0, { rz: Math.PI / 2 })
    // Tread blocks round the tread, staggered.
    for (let k = 0; k < 26; k++) {
      const a = (k / 26) * Math.PI * 2
      box(w, 0.22, 0.05, 0.13, tyre, k % 2 ? 0.13 : -0.13, Math.cos(a) * r, Math.sin(a) * r, { rx: a })
    }
    // Steel rim filling the tyre, the hub boss and cap, eight black nuts.
    cyl(w, r * 0.63, r * 0.63, tw - 0.12, steel, 0, 0, 0, { rz: Math.PI / 2, seg: 28 })
    cyl(w, r * 0.3, r * 0.3, 0.1, hubM, h - 0.02, 0, 0, { rz: Math.PI / 2, seg: 20 })
    cyl(w, r * 0.14, r * 0.14, 0.08, steel, h + 0.04, 0, 0, { rz: Math.PI / 2, seg: 14 })
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2
      cyl(w, 0.055, 0.055, 0.08, nut, h - 0.04, Math.sin(a) * r * 0.43, Math.cos(a) * r * 0.43, { rz: Math.PI / 2, seg: 6 })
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
      w.position.set(s * BUS.wheel.x, BUS.wheel.cy, z)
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
// `lift` (default) raises the frame by BUS.lift so the wheels stand on y = 0; the ride bus
// passes false (trip.js lifts its whole pose instead, cabin and colliders included).
export function makeBus(variant = 'yellow', { armored = false, still = false, wheels: withWheels = true, hollow = false, lift = true } = {}) {
  if (!withWheels) still = true
  const key = `${variant}|${armored}|${still}|${withWheels}|${hollow}`
  let body = templates.get(key)
  if (!body) {
    const parts = buildBody(BUS_VARIANTS[variant], armored, hollow)
    if (still && withWheels) parts.add(buildWheels().g)
    body = bake(parts, true)
    if (parts.userData.roof) body.add(bake(parts.userData.roof, false)) // the drivable bus: roof casts no shadow
    body.traverse((o) => {
      if (!o.isMesh) return
      o.receiveShadow = true
      if (rustTex && o.material.map === rustTex) projectUV(o.geometry, RUST_TILE) // one rust scale over every panel
    })
    templates.set(key, body)
  }
  const root = new Group()
  let frame = root
  if (lift) {
    frame = new Group()
    frame.position.y = BUS.lift
    root.add(frame)
  }
  frame.add(body.clone())
  let wheels = []
  if (!still) {
    const w = buildWheels()
    frame.add(w.g)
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
