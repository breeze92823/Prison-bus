import { Group } from 'three'
import { neon } from '../propkit.js'
import { block, box, canvasTexture, cyl, mat } from '../lobby/kit.js'
import { mulberry32 } from '../textures.js'
import { LOT_LAYOUTS } from './routepath.js'
import { banditModel } from './hazardprops.js'
import { makeBuilder } from './stopprops.js'

// Bandit camps and villages as roadside props (routepath.js CAMP_LIST, STATION_LIST kinds
// 'camp' / 'village'; built when their chunk loads like the other stops, in the same stop
// frame: block(x = c across, z = a along), the lot at c < 0, y = 0 the lot's level).
// Built after the user's reference shots, with our own art (the picture frames hold a
// painted landscape). Each live one registers in `liveCamps` for camps.js:
// { st, kind, models: [bandit Group, one per st.bandits], floorAt(a, c) }; the models sit
// in the frame (x = c, z = a). Per-trip state lives in `campState` (camps.js owns it).
export const liveCamps = new Set()
export const campState = new Map() // CAMP_LIST index -> state (camps.js)

// Height of the walkable floor at (a, c): a village house's raised floor and porch, else 0.
export function floorAt(st, a, c) {
  if (st.kind !== 'village') return 0
  for (const H of st.layout.houses) {
    if (Math.abs(a - H.a) < H.half + 0.2 && c > H.back && c < H.front + H.porch) return H.floor
  }
  return 0
}

function texOf(textures, w, h, paint) {
  const t = canvasTexture(w, h, paint)
  textures.push(t)
  return t
}

// Bandit models at their posts (the extra group: not baked, camps.js moves them).
function guards(st, extra) {
  const models = []
  const posts = st.layout.posts
  for (let i = 0; i < st.bandits; i++) {
    const m = banditModel(i + st.camp)
    const p = posts[i % posts.length]
    m.position.set(p.c, floorAt(st, p.a, p.c), p.a)
    extra.add(m)
    models.push(m)
  }
  return models
}

// --- Bandit camp -------------------------------------------------------------------------
export function camp(f) {
  const st = f.data
  const Y = LOT_LAYOUTS.camp
  const { g, textures, solid, finish } = makeBuilder(st, liveCamps)
  const r = mulberry32(st.z | 0)
  const woods = ['#6b4a32', '#7d5a3b', '#5a3d29', '#8a6844', '#4e3626'].map((c) => mat(c, { roughness: 0.9 }))
  const dirt = mat('#86745e', { roughness: 1 })
  const stone = mat('#9c9a93', { roughness: 0.95 })
  const cloth = mat('#6e1f24', { roughness: 0.9 })
  const tarp = mat('#3d6b95', { roughness: 0.75 })
  const canvas = mat('#cfc2a0', { roughness: 0.9 })
  const green = mat('#3f6b4b', { roughness: 0.85 })
  const dark = mat('#2c2620', { roughness: 0.9 })
  const band = mat('#3a3a3a', { roughness: 0.5, metalness: 0.6 })
  const fire = neon('#ff8a2a', 3)
  const ember = neon('#ffd166', 4)
  const F = Y.fence

  // The yard: packed dirt with a few flat stones; stepping stones out of the gate.
  const yd = Y.yard
  block(g, yd.c1 - yd.c0, 0.05, yd.a1 - yd.a0, dirt, (yd.c0 + yd.c1) / 2, (yd.a0 + yd.a1) / 2, -0.02)
  for (let i = 0; i < 14; i++) block(g, 0.8 + r() * 1.2, 0.04, 0.8 + r() * 1.4, stone, yd.c0 + 2 + r() * (yd.c1 - yd.c0 - 4), yd.a0 + 2 + r() * (yd.a1 - yd.a0 - 4), 0.02)
  for (let c = F.c1 + 0.5, k = 0; c < -10; c += 1.3, k++) block(g, 0.8, 0.1, 1.3, stone, c, (k % 2 ? 0.4 : -0.4), 0)

  // The palisade: planks of mixed height and colour, one collider per side (gate left open).
  function planks(c0, a0, c1, a1) {
    const len = Math.hypot(c1 - c0, a1 - a0)
    const n = Math.max(1, Math.round(len / 0.55))
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n
      const h = 2.5 + r() * 0.9
      block(g, c0 === c1 ? 0.22 : 0.56, h, a0 === a1 ? 0.22 : 0.56, woods[Math.floor(r() * woods.length)], c0 + (c1 - c0) * t + (c0 === c1 ? (r() - 0.5) * 0.1 : 0), a0 + (a1 - a0) * t + (a0 === a1 ? (r() - 0.5) * 0.1 : 0), -0.1)
    }
    solid((c0 + c1) / 2, (a0 + a1) / 2, Math.abs(c1 - c0) + 0.3, Math.abs(a1 - a0) + 0.3, 3)
  }
  planks(F.c0, F.a0, F.c0, F.a1) // back
  planks(F.c0, F.a0, F.c1, F.a0) // sides
  planks(F.c0, F.a1, F.c1, F.a1)
  planks(F.c1, F.a0, F.c1, -F.gate) // front, either side of the gate
  planks(F.c1, F.gate, F.c1, F.a1)
  // Gate posts hung with dark red cloth (both faces).
  for (const s of [-1, 1]) {
    block(g, 0.6, 4.4, 0.6, woods[4], F.c1, s * (F.gate + 0.3), -0.1)
    solid(F.c1, s * (F.gate + 0.3), 0.6, 0.6, 4.4)
    for (const dc of [-0.34, 0.34]) block(g, 0.06, 2.4, 1.3, cloth, F.c1 + dc, s * (F.gate + 0.3), 1.6)
  }

  // The shed: posts, a slatted back wall, a work bench, a blue tarp bellied over it.
  const S = Y.shed
  for (const da of [-S.w / 2, S.w / 2]) for (const dc of [-S.d / 2, S.d / 2]) {
    block(g, 0.25, S.h, 0.25, woods[2], S.c + dc, S.a + da, 0)
    solid(S.c + dc, S.a + da, 0.25, 0.25, S.h)
  }
  for (let y = 0.3; y < S.h - 0.2; y += 0.42) block(g, 0.14, 0.3, S.w, woods[1], S.c - S.d / 2, S.a, y)
  solid(S.c - S.d / 2, S.a, 0.3, S.w, S.h)
  for (const s of [-1, 1]) for (let y = 0.3; y < 1.6; y += 0.42) block(g, S.d, 0.3, 0.12, woods[3], S.c, S.a + s * S.w / 2, y)
  block(g, 1.2, 0.9, S.w - 1.4, woods[0], S.c - S.d / 2 + 1, S.a, 0)
  solid(S.c - S.d / 2 + 1, S.a, 1.2, S.w - 1.4, 0.9)
  block(g, 1.4, 0.1, S.w - 1.2, woods[4], S.c - S.d / 2 + 1, S.a, 0.9)
  box(g, S.d + 1.2, 0.18, S.w + 1.4, tarp, S.c, S.h + 0.55, S.a)
  for (const s of [-1, 1]) {
    box(g, 1.4, 0.16, S.w + 1.4, tarp, S.c + s * (S.d / 2 + 1.0), S.h + 0.2, S.a, { rz: -s * 0.55 })
    box(g, S.d + 1.0, 0.16, 1.2, tarp, S.c, S.h + 0.25, S.a + s * (S.w / 2 + 0.9), { rx: s * 0.6 })
  }
  // A saw horse and an anvil-ish block on the bench, a lantern.
  block(g, 0.5, 0.35, 0.8, dark, S.c - S.d / 2 + 1, S.a - 1.5, 1.0)
  block(g, 0.18, 0.28, 0.18, ember, S.c - S.d / 2 + 1, S.a + 2, 1.0)

  // The A-frame tent: canvas over ribs, ridge running back from its open end.
  const T = Y.tent
  const ang = Math.atan2(T.h, T.w / 2)
  const slope = Math.hypot(T.h, T.w / 2)
  for (const s of [-1, 1]) {
    box(g, T.len, 0.08, slope, canvas, T.c, T.h / 2, T.a + s * T.w / 4, { rx: s * ang })
    for (const dc of [-T.len / 2, 0, T.len / 2]) box(g, 0.14, 0.16, slope + 0.3, woods[1], T.c + dc, T.h / 2, T.a + s * T.w / 4, { rx: s * ang })
  }
  box(g, T.len + 0.6, 0.18, 0.18, woods[0], T.c, T.h + 0.05, T.a)
  block(g, T.len - 0.4, 0.05, T.w - 0.6, mat('#7b6a4d', { roughness: 1 }), T.c, T.a, 0.01)
  block(g, 2.2, 0.35, 1.0, mat('#8a2f2f', { roughness: 0.9 }), T.c - 1.5, T.a - 0.9, 0.04) // a bedroll
  solid(T.c - 0.6, T.a - T.w / 2 + 0.3, T.len - 1.2, 0.4, 2)
  solid(T.c - 0.6, T.a + T.w / 2 - 0.3, T.len - 1.2, 0.4, 2)
  solid(T.c - T.len / 2, T.a, 0.4, T.w, 2.5)

  // A small green tent by the fence.
  const Hh = Y.hut
  for (const s of [-1, 1]) box(g, 3.2, 0.08, 2.3, green, Hh.c, 1.0, Hh.a + s * 0.85, { rx: s * 0.75 })
  solid(Hh.c, Hh.a, 3.2, 2.6, 1.8)

  // The fire pit: a ring of stones, logs, flames; benches round it.
  const Fp = Y.fire
  for (let i = 0; i < 10; i++) {
    const t = (i / 10) * Math.PI * 2
    block(g, 0.45, 0.32, 0.45, stone, Fp.c + Math.cos(t) * 1.05, Fp.a + Math.sin(t) * 1.05, 0)
  }
  for (const t of [0.3, 1.4, 2.5]) box(g, 1.4, 0.2, 0.2, dark, Fp.c, 0.2, Fp.a, { ry: t })
  for (const [dc, da, h, w, m] of [[0, 0, 0.9, 0.32, fire], [0.25, -0.15, 0.6, 0.22, fire], [-0.2, 0.2, 0.7, 0.24, fire], [0.05, 0.05, 0.5, 0.16, ember], [-0.15, -0.2, 0.4, 0.14, ember]]) cyl(g, 0, w, h, m, Fp.c + dc, 0.3 + h / 2, Fp.a + da, { seg: 5, ry: dc * 4 })
  solid(Fp.c, Fp.a, 2.4, 2.4, 0.5)
  for (let i = 0; i < 4; i++) {
    const t = (i / 4) * Math.PI * 2 + 0.4
    const c = Fp.c + Math.cos(t) * 3.4
    const a = Fp.a + Math.sin(t) * 3.4
    box(g, 0.5, 0.12, 2.2, woods[3], c, 0.48, a, { ry: t })
    for (const k of [-0.8, 0.8]) box(g, 0.4, 0.42, 0.14, woods[2], c + Math.sin(t) * k, 0.21, a - Math.cos(t) * k, { ry: t })
    solid(c, a, 1.6, 1.6, 0.55)
  }

  // Barrels and crates.
  const barrel = (c, a) => {
    cyl(g, 0.42, 0.42, 1.05, woods[1], c, 0.53, a, { seg: 12 })
    for (const y of [0.2, 0.85]) cyl(g, 0.44, 0.44, 0.07, band, c, y, a, { seg: 12 })
    solid(c, a, 0.85, 0.85, 1.05)
  }
  const crate = (c, a, s = 1, y0 = 0) => {
    block(g, s, s, s, woods[3], c, a, y0)
    for (const d of [-1, 1]) block(g, s + 0.04, 0.12, 0.12, woods[4], c, a + d * (s / 2 - 0.06), y0 + s / 2 - 0.06)
    solid(c, a, s, s, s, y0)
  }
  for (const [c, a] of [[-30, 16.3], [-29, 17.2], [-31.2, 17.3], [-55, 15]]) barrel(c, a)
  for (const [c, a, s] of [[-40, -16.2, 1.1], [-41.2, -16.1, 0.9], [-31, -8, 1], [-31, -6.6, 0.8], [-54.5, -2, 1]]) crate(c, a, s)
  crate(-31, -7.4, 0.7, 1)

  const extra = new Group()
  const entry = { kind: 'camp' }
  entry.models = guards(st, extra)
  return finish(extra, entry)
}

// --- Bandit village ----------------------------------------------------------------------
export function village(f) {
  const st = f.data
  const Y = LOT_LAYOUTS.village
  const { g, textures, solid, wall, finish } = makeBuilder(st, liveCamps)
  const r = mulberry32((st.z | 0) + 31)
  const asphalt = mat('#3c3e43', { roughness: 0.95 })
  const concrete = mat('#a9aaa6', { roughness: 0.9 })
  const sidings = [mat('#4f6286', { roughness: 0.85 }), mat('#7d7462', { roughness: 0.85 })]
  const stripe = [mat('#3e4e6c', { roughness: 0.85 }), mat('#665e4f', { roughness: 0.85 })]
  const roofM = mat('#4b4f57', { roughness: 0.85 })
  const trim = mat('#e8e6df', { roughness: 0.7 })
  const wood = mat('#6a4a33', { roughness: 0.85 })
  const darkWood = mat('#3e2b20', { roughness: 0.9 })
  const blueRail = mat('#33508f', { roughness: 0.6 })
  const glass = mat('#8ab8d6', { roughness: 0.15, metalness: 0.1 })
  // Inside a house the roof shades everything: a little self-light stands in for the bulb.
  const inside = mat('#c9bc7c', { roughness: 0.9, emissive: '#4d4528' })
  const floorM = mat('#6b7069', { roughness: 0.9, emissive: '#22251f' })
  const ceil = mat('#8a8064', { roughness: 0.9, emissive: '#3a3424' })
  const lamp = neon('#ffe58a', 2.6)
  const bulb = neon('#fff6dc', 3)
  const pinks = [mat('#e59a96', { roughness: 0.85, emissive: '#3d2423' }), mat('#eeeeea', { roughness: 0.85, emissive: '#2f2f2c' })]
  const books = ['#c0392b', '#2e86c1', '#27ae60', '#e67e22', '#8e44ad', '#f1c40f'].map((c) => mat(c, { roughness: 0.7 }))

  // The lane (the bus may drive it) and the sidewalk.
  block(g, Y.lane.c1 - Y.lane.c0, 0.06, Y.half * 2, asphalt, (Y.lane.c0 + Y.lane.c1) / 2, 0, -0.03)
  block(g, Y.walk.c1 - Y.walk.c0, 0.12, Y.half * 2, concrete, (Y.walk.c0 + Y.walk.c1) / 2, 0, -0.02)
  for (let a = -Y.half + 2; a < Y.half; a += 2.5) block(g, 0.04, 0.125, 0.04, mat('#8d8e8a'), (Y.walk.c0 + Y.walk.c1) / 2, a, -0.02)

  const painting = texOf(textures, 128, 96, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h)
    sky.addColorStop(0, '#f6b26b')
    sky.addColorStop(1, '#fde7c2')
    ctx.fillStyle = sky
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#fff3b0'
    ctx.beginPath()
    ctx.arc(w * 0.7, h * 0.38, 12, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#6a8a5a'
    ctx.beginPath()
    ctx.moveTo(0, h * 0.75)
    ctx.lineTo(w * 0.3, h * 0.45)
    ctx.lineTo(w * 0.55, h * 0.7)
    ctx.lineTo(w * 0.8, h * 0.5)
    ctx.lineTo(w, h * 0.68)
    ctx.lineTo(w, h)
    ctx.lineTo(0, h)
    ctx.fill()
    ctx.fillStyle = '#3f5d3a'
    ctx.fillRect(0, h * 0.85, w, h * 0.15)
  })
  const paintM = mat('#ffffff', { map: painting, roughness: 0.8 })

  Y.houses.forEach((H, i) => {
    const siding = sidings[i % 2]
    const lines = stripe[i % 2]
    const T = 0.2
    const depth = H.front - H.back
    const cMid = (H.front + H.back) / 2
    const fl = H.floor
    // Stilts, skirt and the floor (porch included).
    for (const a of [-H.half + 0.3, 0, H.half - 0.3]) for (const c of [H.back + 0.3, cMid, H.front - 0.3, H.front + H.porch - 0.3]) block(g, 0.3, fl, 0.3, darkWood, c, H.a + a, 0)
    wall(cMid, H.a, depth, H.half * 2, 0.15, floorM, fl - 0.15)
    wall(H.front + H.porch / 2, H.a, H.porch, H.half * 2, 0.15, wood, fl - 0.15)
    // Steps down to the path (0.2 m each).
    for (let k = 1; k <= 3; k++) {
      const top = fl - k * 0.2
      if (top <= 0) break
      wall(H.front + H.porch + k * 0.4 - 0.2, H.a, 0.4, 2.4, top, concrete, 0)
    }
    block(g, 1.6, 0.08, 1.6, concrete, H.front + H.porch + 2, H.a, 0)
    // Walls: back and ends full; the front with a doorway and two windows.
    wall(H.back + T / 2, H.a, T, H.half * 2, H.h, siding, fl)
    for (const s of [-1, 1]) wall(cMid, H.a + s * (H.half - T / 2), depth, T, H.h, siding, fl)
    const side = H.half - H.door / 2
    for (const s of [-1, 1]) wall(H.front - T / 2, H.a + s * (H.door / 2 + side / 2), T, side, H.h, siding, fl)
    block(g, T, H.h - 2.2, H.door, siding, H.front - T / 2, H.a, fl + 2.2)
    // Inside face (painted plaster) and siding lines outside.
    block(g, 0.02, H.h, H.half * 2 - 0.4, inside, H.back + T + 0.01, H.a, fl)
    for (const s of [-1, 1]) block(g, depth - 0.4, H.h, 0.02, inside, cMid, H.a + s * (H.half - T - 0.01), fl)
    for (let y = fl + 0.35; y < fl + H.h; y += 0.4) {
      block(g, 0.03, 0.05, H.half * 2, lines, H.front + 0.01, H.a, y)
      for (const s of [-1, 1]) block(g, depth, 0.05, 0.03, lines, cMid, H.a + s * (H.half + 0.01), y)
    }
    // Door frame, the door standing open inside, windows (one boarded up on some).
    for (const s of [-1, 1]) block(g, 0.26, 2.25, 0.12, trim, H.front - T / 2, H.a + s * (H.door / 2 + 0.06), fl)
    block(g, 0.26, 0.12, H.door + 0.24, trim, H.front - T / 2, H.a, fl + 2.2)
    box(g, H.door - 0.1, 2.1, 0.07, mat('#5a3424', { roughness: 0.7 }), H.front - T - (H.door - 0.1) / 2, fl + 1.05, H.a - H.door / 2 + 0.05)
    for (const s of [-1, 1]) {
      const wa = H.a + s * (H.half / 2 + H.door / 4)
      block(g, 0.24, 1.3, 1.6, glass, H.front - T / 2, wa, fl + 1.0)
      block(g, 0.28, 0.1, 1.8, trim, H.front - T / 2, wa, fl + 0.95)
      block(g, 0.28, 0.1, 1.8, trim, H.front - T / 2, wa, fl + 2.3)
      for (const d of [-0.85, 0, 0.85]) block(g, 0.28, 1.4, 0.08, trim, H.front - T / 2, wa + d, fl + 0.95)
      if (H.boarded && s > 0) for (let k = 0; k < 3; k++) box(g, 0.08, 0.28, 2.1, darkWood, H.front + 0.08, fl + 1.25 + k * 0.42, wa, { rx: (r() - 0.5) * 0.25 })
    }
    // Gable roof (ridge along the front) and the gable ends; the porch roof on two posts.
    const rise = 1.6
    const half = (depth + 1.2) / 2
    const th = Math.atan2(rise, half)
    const sl = Math.hypot(rise, half)
    for (const s of [-1, 1]) box(g, sl + 0.2, 0.22, H.half * 2 + 1.0, roofM, cMid + (s * half) / 2, fl + H.h + rise / 2, H.a, { rz: -s * th })
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
      const w = depth * (1 - (k + 0.5) / 4)
      block(g, w, rise / 4, T, siding, cMid, H.a + s * (H.half - T / 2), fl + H.h + (k * rise) / 4)
    }
    block(g, depth - 0.4, 0.06, H.half * 2 - 0.4, ceil, cMid, H.a, fl + H.h - 0.06)
    box(g, H.porch + 0.6, 0.16, H.half * 2 + 0.4, roofM, H.front + H.porch / 2, fl + 2.75, H.a, { rz: -0.12 })
    for (const s of [-1, 1]) {
      block(g, 0.26, 2.7, 0.26, darkWood, H.front + H.porch - 0.2, H.a + s * (H.half - 0.3), fl)
      solid(H.front + H.porch - 0.2, H.a + s * (H.half - 0.3), 0.26, 0.26, 2.7, fl)
      block(g, H.porch, 0.08, 0.08, darkWood, H.front + H.porch / 2, H.a + s * (H.half - 0.3), fl + 0.9)
    }
    block(g, 0.2, 0.3, 0.2, lamp, H.front + 0.12, H.a + H.door / 2 + 0.45, fl + 2.1)
    // Inside: a bulb on a cord, bed, wardrobe, sofa, table and chairs, a shelf of books, a picture.
    block(g, 0.03, 0.7, 0.03, darkWood, cMid, H.a, fl + H.h - 0.76)
    block(g, 0.2, 0.28, 0.2, bulb, cMid, H.a, fl + H.h - 1.02)
    const bed = { c: H.back + 1.4, a: H.a + H.half - 2.2 }
    block(g, 2.4, 0.45, 2.0, wood, bed.c + 0.2, bed.a, fl)
    block(g, 2.2, 0.22, 1.9, pinks[i % 2], bed.c + 0.25, bed.a, fl + 0.45)
    block(g, 0.5, 0.16, 1.5, trim, bed.c - 0.75, bed.a, fl + 0.67)
    block(g, 0.12, 1.0, 2.0, wood, bed.c - 1.0, bed.a, fl)
    solid(bed.c + 0.2, bed.a, 2.4, 2.0, 0.7, fl)
    const wd = { c: H.back + 0.55, a: H.a - 3.6 }
    block(g, 0.8, 2.1, 1.4, wood, wd.c, wd.a, fl)
    block(g, 0.02, 1.9, 0.04, darkWood, wd.c + 0.41, wd.a, fl + 0.1)
    solid(wd.c, wd.a, 0.8, 1.4, 2.1, fl)
    const sofa = { c: cMid, a: H.a - H.half + 0.9 }
    block(g, 2.2, 0.45, 0.9, pinks[(i + 1) % 2], sofa.c, sofa.a, fl)
    block(g, 2.2, 0.55, 0.25, pinks[(i + 1) % 2], sofa.c, sofa.a - 0.33, fl + 0.45)
    solid(sofa.c, sofa.a, 2.2, 0.9, 0.8, fl)
    const tb = { c: H.front - 1.8, a: H.a + 2.8 }
    block(g, 1.1, 0.08, 1.1, wood, tb.c, tb.a, fl + 0.72)
    block(g, 0.12, 0.72, 0.12, darkWood, tb.c, tb.a, fl)
    for (const s of [-1, 1]) {
      block(g, 0.45, 0.06, 0.45, wood, tb.c + s * 0.8, tb.a, fl + 0.45)
      block(g, 0.06, 0.6, 0.45, wood, tb.c + s * 1.0, tb.a, fl + 0.45)
      for (const d of [-0.18, 0.18]) block(g, 0.05, 0.45, 0.05, darkWood, tb.c + s * 0.8, tb.a + d, fl)
    }
    solid(tb.c, tb.a, 1.1, 1.1, 0.8, fl)
    if (!H.boarded) {
      const dr = { c: H.back + 0.45, a: H.a + 3.8 }
      block(g, 0.6, 0.9, 1.4, wood, dr.c, dr.a, fl)
      for (const y of [0.3, 0.6]) block(g, 0.02, 0.02, 1.2, darkWood, dr.c + 0.31, dr.a, fl + y)
      solid(dr.c, dr.a, 0.6, 1.4, 0.9, fl)
    }
    block(g, 0.3, 0.06, 2.2, wood, H.back + 0.36, H.a + 0.6, fl + 1.9)
    for (let k = 0; k < 9; k++) block(g, 0.22, 0.3 + r() * 0.12, 0.13, books[Math.floor(r() * books.length)], H.back + 0.36, H.a - 0.35 + k * 0.22, fl + 1.93)
    block(g, 0.05, 0.86, 1.1, wood, H.back + T + 0.03, H.a - 1.2, fl + 1.35)
    box(g, 0.02, 0.7, 0.94, paintM, H.back + T + 0.06, fl + 1.78, H.a - 1.2)
    // The yard: a blue rail fence either side of the path, a mailbox, a concrete path.
    const fc = Y.walk.c0 - 0.3
    for (const s of [-1, 1]) {
      const a0 = H.a + s * 1.4
      const a1 = H.a + s * (H.half + 1.5)
      for (let a = a0; s > 0 ? a <= a1 + 0.01 : a >= a1 - 0.01; a += s * 1.6) block(g, 0.16, 1.1, 0.16, blueRail, fc, a, 0)
      for (const y of [0.45, 0.9]) block(g, 0.08, 0.08, Math.abs(a1 - a0), blueRail, fc, (a0 + a1) / 2, y)
      solid(fc, (a0 + a1) / 2, 0.2, Math.abs(a1 - a0), 1.1)
    }
    block(g, 1.4, 0.06, 2.0, concrete, (fc + H.front + H.porch + 2) / 2, H.a, 0)
    block(g, 0.12, 1.1, 0.12, darkWood, fc + 0.6, H.a + 3.5, 0)
    box(g, 0.45, 0.42, 0.7, mat('#1b2438', { roughness: 0.5, metalness: 0.4 }), fc + 0.6, 1.3, H.a + 3.5)
  })

  // A caravan on blocks and a wrecked bus.
  const C = Y.trailer
  block(g, C.w, 2.6, C.len, mat('#e9e7e1', { roughness: 0.6 }), C.c, C.a, 0.5)
  block(g, C.w + 0.04, 0.3, C.len + 0.04, mat('#a5332e', { roughness: 0.6 }), C.c, C.a, 1.2)
  block(g, C.w - 0.3, 0.2, C.len - 0.3, mat('#d0cec8', { roughness: 0.6 }), C.c, C.a, 3.1)
  block(g, 0.04, 0.8, 2, glass, C.c + C.w / 2, C.a - 2, 1.8)
  block(g, 0.04, 2, 0.9, mat('#8f8d86'), C.c + C.w / 2, C.a + 2.4, 0.55)
  for (const a of [-3, 3]) block(g, 0.6, 0.5, 0.6, concrete, C.c, C.a + a, 0)
  solid(C.c, C.a, C.w, C.len, 3.1)
  const Wb = Y.wreck
  const rust = mat('#8b3b2e', { roughness: 0.9, metalness: 0.2 })
  block(g, 2.7, 2.6, 11, rust, Wb.c, Wb.a, 0.55)
  block(g, 2.5, 0.2, 10.6, mat('#6d2f25', { roughness: 0.9 }), Wb.c, Wb.a, 3.15)
  for (let k = -4; k <= 4; k++) block(g, 2.74, 0.75, 0.9, mat('#2b2b2e', { roughness: 0.4 }), Wb.c, Wb.a + k * 1.15, 1.85)
  block(g, 2.74, 0.12, 11.02, mat('#d8cfc0', { roughness: 0.8 }), Wb.c, Wb.a, 1.45)
  for (const a of [-3.6, 3.6]) for (const s of [-1, 1]) cyl(g, 0.55, 0.55, 0.4, mat('#1a1a1a'), Wb.c + s * 1.3, 0.45, Wb.a + a, { rz: Math.PI / 2, seg: 10 })
  solid(Wb.c, Wb.a, 2.7, 11, 3.2)

  const extra = new Group()
  const entry = { kind: 'village' }
  entry.models = guards(st, extra)
  return finish(extra, entry)
}
