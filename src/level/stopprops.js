import { CylinderGeometry, Group, Mesh, Object3D, RepeatWrapping } from 'three'
import { WORKSHOP } from '../config.js'
import { bake } from '../bake.js'
import { neon, yawQuat } from '../propkit.js'
import { block, box, canvasTexture, cyl, INSET, mat, signPlane, signText } from '../lobby/kit.js'
import { RAPIER, world } from '../physics.js'
import { origin } from '../origin.js'
import { LOT_LAYOUTS, stationRoute } from './routepath.js'

// The diners and mechanic garages (routepath.js STATION_LIST kinds 'diner' / 'garage',
// on the driver's left), built when their chunk loads like the fuel stations: the lot's
// frame is a along the road, c across with the lot at c < 0 (routepath.js turns a
// left-hand stop's frame round so this holds). Static parts are baked; colliders are
// made here and removed on dispose. Each registers in `liveStops` with an `anchor`
// (where the player is served: the diner's counter, the garage's service window) for
// stops.js, which opens the menus.
const O = WORKSHOP.origin

export const liveStops = new Set()

// registry: the Set the finished stop registers in (camps use their own).
export function makeBuilder(st, registry = liveStops) {
  const g = new Group()
  const textures = []
  const colliders = []
  const qy = yawQuat(st.hd)
  const rp = { x: 0, z: 0 }
  function solid(c, a, wc, wa, h, y0 = 0) {
    stationRoute(st, a, c, rp)
    const desc = RAPIER.ColliderDesc.cuboid(wc / 2, h / 2, wa / 2)
      .setTranslation(O.x + rp.x - origin.x, st.y + y0 + h / 2, O.z + rp.z - origin.z)
      .setRotation(qy)
      .setFriction(0.8)
    colliders.push(world.createCollider(desc))
  }
  const wall = (c, a, wc, wa, h, m, y0 = 0) => {
    block(g, wc, h, wa, m, c, a, y0)
    solid(c, a, wc, wa, h, y0)
  }
  function finish(extra, entry) {
    const baked = bake(g, true)
    baked.traverse((o) => {
      if (o.isMesh) o.receiveShadow = true
    })
    const frame = new Group()
    frame.position.x = st.x
    frame.rotation.y = st.hd
    frame.add(baked, extra)
    const object = new Group()
    object.add(frame)
    entry.st = st
    registry.add(entry)
    return {
      object,
      depth: st.layout.half + 10,
      dispose() {
        registry.delete(entry)
        for (const c of colliders) world.removeCollider(c, false)
        colliders.length = 0
        baked.traverse((o) => {
          if (!o.isMesh) return
          o.geometry.dispose()
          if (textures.includes(o.material.map)) o.material.dispose()
        })
        for (const t of textures) t.dispose()
      },
    }
  }
  // The level apron: asphalt from the shoulder to the back of the lot, with bay lines.
  function apron(color = '#55575c') {
    const Y = st.layout
    block(g, Y.back - Y.edge + 0.6, 0.06, Y.half * 2, mat(color, { roughness: 0.95 }), -(Y.edge + Y.back) / 2 + 0.3, 0, -0.03)
  }
  return { g, textures, solid, wall, finish, apron }
}

function sign(textures, w, h, paint) {
  const t = canvasTexture(w, h, paint)
  textures.push(t)
  return t
}

// --- Diner ---------------------------------------------------------------------------
export function diner(f) {
  const st = f.data
  const Y = LOT_LAYOUTS.diner
  const B = Y.body
  const { g, textures, solid, wall, finish, apron } = makeBuilder(st)
  const steel = mat('#c9ced4', { roughness: 0.3, metalness: 0.8 })
  const red = mat('#c8282c', { roughness: 0.45 })
  const cream = mat('#f1e7cf', { roughness: 0.7 })
  const glass = mat('#9fcbe0', { roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.32 })
  const dark = mat('#2a2d33', { roughness: 0.7 })
  const teal = mat('#2aa7a0', { roughness: 0.5 })
  const wood = mat('#7a5a3c', { roughness: 0.8 })
  const light = neon('#fff4d8', 2)
  apron()
  for (let a = -40; a <= 40; a += 6) if (Math.abs(a) > 18) block(g, 0.15, 0.012, 5, cream, -22, a, 0.03)

  const T = 0.3
  const depth = B.front - B.back
  const cMid = (B.front + B.back) / 2
  // Floor: black and white checks.
  const checks = sign(textures, 64, 64, (ctx, w, h) => {
    for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
      ctx.fillStyle = (i + j) % 2 ? '#f4f1ea' : '#202226'
      ctx.fillRect((i * w) / 2, (j * h) / 2, w / 2, h / 2)
    }
  })
  checks.wrapS = checks.wrapT = RepeatWrapping
  checks.repeat.set(depth / 1.2, (B.half * 2) / 1.2)
  wall(cMid, 0, depth, B.half * 2, 0.15, mat('#ffffff', { map: checks, roughness: 0.5 }))
  // Back and end walls (steel outside, cream inside), the front: low wall + window band, door in the middle.
  wall(B.back + T / 2, 0, T, B.half * 2, B.h, steel, 0.15)
  for (const s of [-1, 1]) wall(cMid, s * (B.half - T / 2), depth, T, B.h, steel, 0.15)
  const side = (B.half * 2 - B.door) / 2
  for (const s of [-1, 1]) {
    const a = s * (B.door / 2 + side / 2)
    wall(B.front - T / 2, a, T, side, 1.2, steel, 0.15)
    block(g, 0.08, 2.4, side, glass, B.front - T / 2, a, 1.35)
    solid(B.front - T / 2, a, T, side, 2.4, 1.35)
    for (let k = 0; k <= 4; k++) block(g, 0.16, 2.4, 0.12, steel, B.front - T / 2, a - side / 2 + (k * side) / 4, 1.35)
  }
  wall(B.front - T / 2, 0, T, B.half * 2, B.h - 3.75, steel, 3.75)
  block(g, 0.34, 0.5, B.half * 2 + 0.4, red, B.front, 0, 3.9) // the red stripe
  block(g, 0.34, 0.5, B.half * 2 + 0.4, red, B.front, 0, 0.6)
  // Rounded-looking roof: a slab and a narrower top, steel.
  block(g, depth + 0.8, 0.35, B.half * 2 + 0.8, steel, cMid, 0, B.h + 0.15)
  block(g, depth - 2, 0.5, B.half * 2 - 1, steel, cMid, 0, B.h + 0.5)
  // Neon "DINER" on the roof facing the road.
  const dinerTex = sign(textures, 512, 160, (ctx, w, h) => {
    signText(ctx, 'DINER', w / 2, h / 2 + 6, 120, { fill: '#ff4a5a', stroke: '#ffd0d6', line: 6 })
  })
  block(g, 0.3, 2.6, 9, dark, B.front - 1.2, 0, B.h + 0.9)
  signPlane(g, dinerTex, 8.4, 2.4, B.front - 1.05 + INSET, B.h + 2.2, 0, Math.PI / 2, { emissive: 1.2 })
  // Inside: lights, the counter with stools, the kitchen wall with a pass and the menu board, booths.
  for (const a of [-9, -3, 3, 9]) block(g, 1.4, 0.05, 2.2, light, cMid, a, B.h + 0.08)
  const C = Y.counter
  wall(C.c - 0.45, 0, 0.9, C.half * 2, 1.05, red, 0.15)
  block(g, 1.1, 0.08, C.half * 2 + 0.2, cream, C.c - 0.45, 0, 1.2)
  for (let a = -C.half + 1; a <= C.half - 1; a += 2) {
    cyl(g, 0.06, 0.06, 0.7, steel, C.c + 0.75, 0.5, a, { seg: 6 })
    cyl(g, 0.3, 0.3, 0.12, red, C.c + 0.75, 0.9, a, { seg: 12 })
  }
  const kitchenC = B.back + T + 1.6
  block(g, 0.2, B.h - 0.2, B.half * 2 - 0.6, cream, kitchenC, 0, 0.15)
  block(g, 0.22, 1.0, 5, dark, kitchenC + 0.02, 0, 1.4) // the pass
  const menuTex = sign(textures, 512, 200, (ctx, w, h) => {
    ctx.fillStyle = '#1e2a26'
    ctx.fillRect(0, 0, w, h)
    signText(ctx, 'MENU', w / 2, 34, 40, { fill: '#ffd23a', line: 0 })
    const items = ['Burger & Fries  $18', 'Pancakes  $14', 'Pie  $8', 'Coffee  $4']
    items.forEach((t, i) => signText(ctx, t, i % 2 ? w * 0.74 : w * 0.27, 96 + Math.floor(i / 2) * 58, 30, { fill: '#ffffff', line: 0, weight: 600 }))
  })
  signPlane(g, menuTex, 5.6, 2.2, kitchenC + 0.12 + INSET, 3.6, 0, Math.PI / 2, { emissive: 0.4 })
  for (const s of [-1, 1]) {
    for (const a of [6.5, 11]) {
      const aa = s * a
      wall(B.front - 1.6, aa, 1.4, 1.2, 0.75, cream, 0.15)
      block(g, 1.5, 0.06, 1.3, mat('#e8e2d2', { roughness: 0.4 }), B.front - 1.6, aa, 0.9)
      for (const da of [-1.15, 1.15]) block(g, 1.4, 1.0, 0.55, teal, B.front - 1.6, aa + da, 0.15)
    }
  }
  // Roadside sign: a pole and a lit board.
  const S = Y.sign
  wall(S.c, S.a, 0.5, 0.5, 8, steel)
  const eatTex = sign(textures, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#c8282c'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#ffd23a'
    ctx.lineWidth = 12
    ctx.strokeRect(10, 10, w - 20, h - 20)
    signText(ctx, 'EAT', w / 2, 90, 88, { fill: '#ffd23a', stroke: '#5a0f12', line: 8 })
    signText(ctx, 'DINER', w / 2, 180, 54, { fill: '#ffffff', stroke: '#5a0f12', line: 6 })
  })
  block(g, 0.5, 3.6, 3.6, dark, S.c, S.a, 7.6)
  for (const s of [-1, 1]) signPlane(g, eatTex, 3.4, 3.4, S.c, 9.4, S.a + s * (1.8 + INSET), s < 0 ? Math.PI : 0, { emissive: 0.6 })

  const anchor = new Object3D()
  anchor.position.set(C.c + 1.8, 1.2, 0)
  const extra = new Group()
  extra.add(anchor)
  return finish(extra, { kind: 'diner', anchor, reach: C.half + 0.5 })
}

// --- Police station (after the user's reference shots) -----------------------------------
// A flat half-round (the top of the arched window), cached per radius.
const halfDiscs = new Map()
function halfDisc(r) {
  if (!halfDiscs.has(r)) halfDiscs.set(r, new CylinderGeometry(r, r, 0.12, 20, 1, false, 0, Math.PI))
  return halfDiscs.get(r)
}
// A black-and-white cruiser, length along c (nose toward the road), at (c, a).
function cruiser(g, textures, c, a) {
  const black = mat('#15171c', { roughness: 0.35, metalness: 0.4 })
  const white = mat('#f2f2ee', { roughness: 0.4 })
  const glass = mat('#30455c', { roughness: 0.1, metalness: 0.3 })
  const tyre = mat('#111214', { roughness: 0.9 })
  block(g, 4.8, 0.75, 2.0, black, c, a, 0.35)
  block(g, 2.0, 0.76, 2.02, white, c - 0.2, a, 0.35) // white doors
  block(g, 2.4, 0.62, 1.8, glass, c - 0.3, a, 1.1)
  block(g, 2.2, 0.08, 1.82, black, c - 0.3, a, 1.72)
  box(g, 0.3, 0.14, 1.3, neon('#ff3030', 2), c - 0.3, 1.86, a - 0.33)
  box(g, 0.3, 0.14, 0.62, neon('#3060ff', 2), c - 0.3, 1.86, a + 0.33)
  for (const dc of [-1.5, 1.5]) for (const s of [-1, 1]) cyl(g, 0.36, 0.36, 0.26, tyre, c + dc, 0.36, a + s * 0.95, { rx: Math.PI / 2, seg: 12 })
  const tex = canvasTexture(256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#f2f2ee'
    ctx.fillRect(0, 0, w, h)
    signText(ctx, 'POLICE', w / 2, h / 2 + 2, 40, { fill: '#15171c', line: 0 })
  })
  textures.push(tex)
  for (const s of [-1, 1]) signPlane(g, tex, 1.6, 0.4, c - 0.2, 0.75, a + s * (1.01 + INSET), s > 0 ? 0 : Math.PI, { emissive: 0.1 })
}

export function police(f) {
  const st = f.data
  const Y = LOT_LAYOUTS.police
  const B = Y.body
  const E = Y.entrance
  const { g, textures, solid, wall, finish, apron } = makeBuilder(st)
  const wallM = mat('#e7e9ee', { roughness: 0.8 })
  const pale = mat('#b9c8e6', { roughness: 0.8 })
  const blue = mat('#2c56c9', { roughness: 0.55 })
  const navy = mat('#1d3a8f', { roughness: 0.55 })
  const trim = mat('#c9ccd3', { roughness: 0.7 })
  const glass = mat('#63b4e8', { roughness: 0.1, metalness: 0.2 })
  const frame = mat('#4a5a7a', { roughness: 0.6 })
  const hedge = mat('#4f8f3e', { roughness: 0.9 })
  const brick = mat('#9a4b3c', { roughness: 0.9 })
  const iron = mat('#1b1d22', { roughness: 0.5, metalness: 0.5 })
  const stone = mat('#c4c4c0', { roughness: 0.9 })
  const lamp = neon('#fff1c8', 2.6)
  apron('#3e4046')
  // Parking bays with wheel stops down both sides.
  for (const p of Y.cars) {
    for (const da of [-1.6, 1.6]) block(g, 7, 0.012, 0.14, mat('#f0f0ea', { roughness: 0.8 }), p.c, p.a + da, 0.03)
    block(g, 0.4, 0.18, 1.8, mat('#c9a46a', { roughness: 0.9 }), p.c - 3.2, p.a, 0)
    cruiser(g, textures, p.c, p.a)
    solid(p.c, p.a, 4.8, 2.0, 1.8)
  }
  // Main block: pale lower band, blue stripes, pilasters, a cornice, two rows of windows.
  const depth = B.front - B.back
  const cMid = (B.front + B.back) / 2
  wall(cMid, 0, depth, B.half * 2, B.h, wallM)
  block(g, depth + 0.1, 2.6, B.half * 2 + 0.1, pale, cMid, 0, 0.5)
  block(g, depth + 0.14, 0.5, B.half * 2 + 0.14, blue, cMid, 0, 0)
  block(g, depth + 0.14, 0.55, B.half * 2 + 0.14, blue, cMid, 0, 4.3)
  block(g, depth + 0.8, 0.5, B.half * 2 + 0.8, trim, cMid, 0, B.h)
  for (const a of [-B.half, -11, -5.5, 5.5, 11, B.half]) block(g, 0.3, B.h, 0.7, trim, B.front + 0.1, a, 0)
  for (const a of [-14, -8.3, 8.3, 14]) {
    for (const y of [1.6, 6.0]) {
      block(g, 0.12, 2.3, 2.1, frame, B.front + 0.05, a, y)
      block(g, 0.12, 2.0, 1.8, glass, B.front + 0.1, a, y + 0.15)
      block(g, 0.14, 0.08, 1.8, frame, B.front + 0.12, a, y + 1.1)
    }
  }
  // Entrance block: forward of the main front, a blue gable roof, the arched window,
  // the POLICE STATION banner with its badge, blue double doors up three steps.
  const eDepth = E.front - B.front
  wall(B.front + eDepth / 2, 0, eDepth, E.half * 2, B.h + 1.2, wallM)
  block(g, eDepth + 0.1, 2.6, E.half * 2 + 0.1, pale, B.front + eDepth / 2, 0, 0.5)
  block(g, eDepth + 0.14, 0.55, E.half * 2 + 0.14, blue, B.front + eDepth / 2, 0, 4.3)
  for (const s of [-1, 1]) block(g, 0.4, B.h + 1.2, 0.7, trim, E.front + 0.1, s * E.half, 0)
  const gableH = 3.6
  const slope = Math.hypot(E.half + 0.6, gableH)
  const ang = Math.atan2(gableH, E.half + 0.6)
  for (const s of [-1, 1]) box(g, eDepth + 1.2, 0.35, slope, blue, B.front + eDepth / 2, B.h + 1.2 + gableH / 2, s * (E.half + 0.6) / 2, { rx: s * ang })
  // The gable's front: a white triangle (a 3-sided prism, apex up).
  const gableOut = new Group()
  gableOut.position.set(E.front - 0.2, B.h + 1.2, 0)
  gableOut.rotation.y = Math.PI / 2
  const tri = new Group()
  tri.rotation.x = -Math.PI / 2
  const r = (E.half + 0.2) / 0.866
  const prism = cyl(tri, r, r, 0.4, wallM, 0, 0, 0, { seg: 3 })
  prism.position.z = 0 // base on the cornice, apex up
  tri.scale.set(1, 1, gableH / (1.5 * r))
  tri.position.y = (0.5 * r * gableH) / (1.5 * r)
  gableOut.add(tri)
  g.add(gableOut)
  // Arched window: a tall pane with a half-round top.
  block(g, 0.12, 3.0, 4.6, frame, E.front + 0.05, 0, 6.0)
  block(g, 0.12, 2.7, 4.2, glass, E.front + 0.1, 0, 6.15)
  for (const [rr, m, dc] of [[2.3, frame, 0.05], [2.1, glass, 0.1]]) {
    const half = new Mesh(halfDisc(rr), m)
    half.position.set(E.front + dc, 9.0, 0)
    half.rotation.z = Math.PI / 2 // the half-round's flat edge down, standing on the pane
    g.add(half)
  }
  for (const da of [-1.1, 0, 1.1]) block(g, 0.14, 2.7, 0.08, frame, E.front + 0.12, da, 6.15)
  box(g, 0.14, 2.0, 0.08, frame, E.front + 0.12, 10.0, 0)
  const banner = sign(textures, 512, 96, (ctx, w, h) => {
    ctx.fillStyle = '#2c56c9'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#d6a542'
    ctx.beginPath()
    ctx.moveTo(48, 14)
    ctx.lineTo(74, 22)
    ctx.lineTo(72, 58)
    ctx.lineTo(48, 82)
    ctx.lineTo(24, 58)
    ctx.lineTo(22, 22)
    ctx.closePath()
    ctx.fill()
    signText(ctx, 'POLICE STATION', w / 2 + 30, h / 2 + 3, 50, { fill: '#ffffff', line: 0 })
  })
  block(g, 0.4, 1.5, E.half * 2 + 3, navy, E.front + 0.2, 0, 4.45)
  signPlane(g, banner, E.half * 2 + 2.6, 1.3, E.front + 0.4 + INSET, 5.2, 0, Math.PI / 2, { emissive: 0.3 })
  // Doors and steps.
  block(g, 0.15, 3.0, 3.4, navy, E.front + 0.05, 0, 0.75)
  for (const da of [-0.8, 0.8]) block(g, 0.16, 1.6, 0.9, glass, E.front + 0.08, da, 1.8)
  for (let i = 0; i < E.steps; i++) {
    const c0 = E.front + E.steps - i
    wall(c0 - 0.5, 0, 1.0 + i * 0.0, 8, 0.25 * (i + 1), stone)
  }
  wall(E.front + 0.6, 0, 1.2, E.half * 2, 0.75, stone)
  for (const s of [-1, 1]) {
    block(g, 0.4, 1.1, 0.4, iron, E.front + E.steps + 0.3, s * 4.3, 0)
    block(g, 0.3, 0.2, 0.3, lamp, E.front + E.steps + 0.3, s * 4.3, 1.1)
  }
  // Hedges in raised brick planters along the front.
  for (const s of [-1, 1]) {
    wall(B.front + 0.9, s * 11.2, 1.6, 10.5, 0.5, brick)
    block(g, 1.4, 0.9, 10.2, hedge, B.front + 0.9, s * 11.2, 0.5)
  }
  // Lamp posts.
  for (const p of Y.lamps) {
    wall(p.c, p.a, 0.25, 0.25, 4.6, iron)
    block(g, 0.6, 0.15, 0.6, iron, p.c, p.a, 4.6)
    block(g, 0.45, 0.6, 0.45, lamp, p.c, p.a, 4.75)
    block(g, 0.6, 0.12, 0.6, iron, p.c, p.a, 5.35)
  }
  // Brick-pillar iron fence round the back and down the sides of the lot.
  const fence = (c0, a0, c1, a1) => {
    const len = Math.hypot(c1 - c0, a1 - a0)
    const n = Math.max(1, Math.round(len / 8))
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const c = c0 + (c1 - c0) * t
      const a = a0 + (a1 - a0) * t
      block(g, 0.8, 2.2, 0.8, brick, c, a)
      block(g, 1.0, 0.2, 1.0, stone, c, a, 2.2)
      if (i === n) break
      const cm = c + (c1 - c0) / n / 2
      const am = a + (a1 - a0) / n / 2
      const seg = len / n
      const along = Math.abs(c1 - c0) > Math.abs(a1 - a0) ? 'c' : 'a'
      block(g, along === 'c' ? seg - 0.8 : 0.06, 0.08, along === 'a' ? seg - 0.8 : 0.06, iron, cm, am, 1.6)
      block(g, along === 'c' ? seg - 0.8 : 0.06, 0.08, along === 'a' ? seg - 0.8 : 0.06, iron, cm, am, 0.3)
      for (let k = 1; k < 18; k++) {
        const tk = k / 18
        block(g, 0.05, 1.7, 0.05, iron, c + ((c1 - c0) / n) * tk, a + ((a1 - a0) / n) * tk, 0.2)
      }
      solid(cm, am, along === 'c' ? seg : 0.3, along === 'a' ? seg : 0.3, 2.0)
    }
  }
  fence(-Y.back + 0.6, -Y.half + 1, -Y.back + 0.6, Y.half - 1)
  fence(-Y.back + 0.6, -Y.half + 1, -16, -Y.half + 1)
  fence(-Y.back + 0.6, Y.half - 1, -16, Y.half - 1)

  const anchor = new Object3D()
  anchor.position.set(Y.door.c, 1.2, 0)
  const extra = new Group()
  extra.add(anchor)
  return finish(extra, { kind: 'police', anchor, reach: 4 })
}

// --- Mechanic garage ------------------------------------------------------------------
export function garage(f) {
  const st = f.data
  const Y = LOT_LAYOUTS.garage
  const B = Y.body
  const { g, textures, solid, wall, finish, apron } = makeBuilder(st)
  const blue = mat('#3f6f9c', { roughness: 0.55, metalness: 0.3 })
  const blueDark = mat('#2c4f72', { roughness: 0.6, metalness: 0.3 })
  const white = mat('#e8e8e2', { roughness: 0.8 })
  const yellow = mat('#f2b51c', { roughness: 0.5 })
  const dark = mat('#2a2d33', { roughness: 0.7 })
  const concrete = mat('#a9a8a2', { roughness: 0.95 })
  const tyre = mat('#1b1c1f', { roughness: 0.9 })
  const glass = mat('#9fcbe0', { roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.35 })
  const light = neon('#ffffff', 2.2)
  apron('#5c5d60')
  const T = 0.3
  const depth = B.front - B.back
  const cMid = (B.front + B.back) / 2
  const aMid = (B.a0 + B.a1) / 2
  const len = B.a1 - B.a0
  block(g, depth, 0.1, len, concrete, cMid, aMid, 0)
  wall(B.back + T / 2, aMid, T, len, B.h, blue)
  for (const a of [B.a0 + T / 2, B.a1 - T / 2]) wall(cMid, a, depth, T, B.h, blue)
  // Front: open bays (yellow-striped jambs), the office with its service window.
  const cuts = B.bays.map((a) => [a - B.bayW / 2, a + B.bayW / 2]).sort((p, q) => p[0] - q[0])
  let from = B.a0
  for (const [c0, c1] of cuts) {
    if (c0 > from) wall(B.front - T / 2, (from + c0) / 2, T, c0 - from, B.h, blue)
    from = c1
    for (const a of [c0, c1]) block(g, 0.4, B.bayH, 0.25, yellow, B.front, a, 0)
  }
  wall(B.front - T / 2, (from + B.a1) / 2, T, B.a1 - from, B.h, blue)
  for (const [c0, c1] of cuts) wall(B.front - T / 2, (c0 + c1) / 2, T, c1 - c0, B.h - B.bayH, blue, B.bayH)
  // Office wall inside, and its service window with a counter and a bell outside.
  const officeA = Y.office.a
  wall(cMid, officeA - 5.5, depth - 0.6, T, B.h, white)
  block(g, 0.1, 1.4, 3.2, glass, B.front + 0.02, officeA, 1.2)
  block(g, 0.7, 0.1, 3.4, dark, B.front + 0.35, officeA, 1.15)
  cyl(g, 0.14, 0.18, 0.12, yellow, B.front + 0.4, 1.32, officeA + 1.1, { seg: 10 })
  const svcTex = sign(textures, 256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#f2b51c'
    ctx.fillRect(0, 0, w, h)
    signText(ctx, 'SERVICE', w / 2, h / 2 + 2, 38, { fill: '#2a2d33', line: 0 })
  })
  signPlane(g, svcTex, 3.0, 0.75, B.front + INSET, 3.1, officeA, Math.PI / 2, { emissive: 0.3 })
  // Roof, fascia, the big sign.
  block(g, depth + 0.6, 0.4, len + 0.6, blueDark, cMid, aMid, B.h)
  const mechTex = sign(textures, 512, 112, (ctx, w, h) => {
    ctx.fillStyle = '#f4f4ef'
    ctx.fillRect(0, 0, w, h)
    signText(ctx, '🔧 MECHANIC', w / 2, h / 2 + 4, 70, { fill: '#2c4f72', line: 0 })
  })
  block(g, 0.25, 2.2, 15, white, B.front + 0.05, (B.bays[0] + B.bays[1]) / 2, B.bayH + 0.1)
  signPlane(g, mechTex, 14, 2.0, B.front + 0.18 + INSET, B.bayH + 1.2, (B.bays[0] + B.bays[1]) / 2, Math.PI / 2, { emissive: 0.35 })
  // Inside the bays: lights, a lift in the first, a bench and a tyre rack.
  for (const a of B.bays) block(g, 1.2, 0.05, 5, light, cMid, a, B.h - 0.1)
  const L = B.bays[0]
  for (const s of [-1, 1]) wall(cMid - 2, L + s * 3.6, 0.5, 0.5, 4, yellow)
  for (const s of [-1, 1]) block(g, 4.5, 0.2, 0.3, dark, cMid - 2, L + s * 3.2, 1.1)
  wall(B.back + T + 0.5, B.bays[1], 1.0, 5, 0.9, dark)
  for (let i = 0; i < 6; i++) cyl(g, 0.42, 0.42, 0.28, tyre, B.back + T + 1.4, 1.2, B.bays[1] - 2.5 + i * 1.0, { rz: Math.PI / 2, seg: 12 })
  // Outside: tyre stacks, an air pump, the pylon.
  for (const [dc, da, n] of [[0, 0, 5], [1.3, 0.8, 4], [-0.4, 1.5, 3]]) for (let i = 0; i < n; i++) cyl(g, 0.55, 0.55, 0.3, tyre, -42 + dc, 0.15 + i * 0.3, 26 + da, { seg: 12 })
  block(g, 0.5, 1.4, 0.5, mat('#c8282c', { roughness: 0.5 }), -34, 24.5)
  const S = Y.sign
  block(g, 0.5, 8.5, 0.5, dark, S.c, S.a)
  const pylonTex = sign(textures, 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#2c4f72'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#f2b51c'
    ctx.lineWidth = 12
    ctx.strokeRect(10, 10, w - 20, h - 20)
    signText(ctx, 'AUTO', w / 2, 78, 64, { fill: '#ffffff', line: 0 })
    signText(ctx, 'REPAIR', w / 2, 146, 64, { fill: '#ffffff', line: 0 })
    signText(ctx, 'TYRES · ENGINES', w / 2, 210, 26, { fill: '#f2b51c', line: 0 })
  })
  block(g, 0.5, 3.6, 3.6, dark, S.c, S.a, 8.0)
  for (const s of [-1, 1]) signPlane(g, pylonTex, 3.4, 3.4, S.c, 9.8, S.a + s * (1.8 + INSET), s < 0 ? Math.PI : 0, { emissive: 0.45 })

  const anchor = new Object3D()
  anchor.position.set(B.front + 1.6, 1.2, officeA)
  const extra = new Group()
  extra.add(anchor)
  return finish(extra, { kind: 'garage', anchor, reach: 3.2 })
}
