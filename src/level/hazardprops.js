import { BoxGeometry, ConeGeometry, Group, Mesh, MeshStandardMaterial } from 'three'
import { TRIP, WORKSHOP } from '../config.js'
import { bake } from '../bake.js'
import { yawQuat } from '../propkit.js'
import { RAPIER, world } from '../physics.js'
import { box, canvasTexture, cyl, mat, signPlane, signText } from '../lobby/kit.js'
import { origin } from '../origin.js'
import { bankAt, centerX, roadHeading, roadSurfaceY, roadY } from './routepath.js'

// Road hazards as roadside props (routepath.js HAZARD_LIST; built when their chunk loads,
// like the gantries): spike strips and bandit tree-trunk roadblocks. Their state lives in
// `hazardState` (per trip, hazards.js owns it), so a chunk that reloads shows a strip
// already dragged off or a trunk already cleared. Each live one registers in
// `liveHazards` for hazards.js: { h (the HAZARD_LIST entry), kind, ... handles }.
// Prop space: x = route x, z = route z - the hazard's z, y = above the prop's base (chunks.js
// puts it at roadY - the bank's drop at the rails).
const O = WORKSHOP.origin
export const liveHazards = new Set()
export const hazardState = new Map() // HAZARD_LIST index -> state (hazards.js)

const baseY = (z) => roadY(z) - Math.abs(bankAt(z)) * TRIP.rail
// The road point u m across at z, in prop space.
function across(h, u, dz = 0) {
  const z = h.z + dz
  const hd = roadHeading(z)
  return { x: centerX(z) + u * Math.cos(hd), z: dz - u * Math.sin(hd), y: roadSurfaceY(z, u) - baseY(h.z) }
}

// --- Spike strip ---
export function spikes(f) {
  const h = f.data
  const g = new Group()
  const bar = mat('#2b2d31', { roughness: 0.6, metalness: 0.5 })
  const steel = mat('#b8bec6', { roughness: 0.3, metalness: 0.8 })
  const hd = roadHeading(h.z)
  const len = h.u1 - h.u0
  const mid = across(h, (h.u0 + h.u1) / 2)
  box(g, len, 0.06, 0.34, bar, mid.x, mid.y + 0.03, mid.z, { ry: hd })
  const cone = new ConeGeometry(0.035, 0.13, 4)
  for (let u = h.u0 + 0.15; u < h.u1; u += 0.22) {
    for (const dz of [-0.09, 0.09]) {
      const p = across(h, u)
      const m = new Mesh(cone, steel)
      m.position.set(p.x + dz * Math.sin(hd), p.y + 0.12, p.z + dz * Math.cos(hd))
      g.add(m)
    }
  }
  const baked = bake(g, false)
  const object = new Group()
  object.add(baked)
  const st = hazardState.get(h.index)
  baked.visible = !st?.removed
  const entry = { h, kind: 'spikes', mesh: baked }
  liveHazards.add(entry)
  return {
    object,
    depth: 2,
    dispose() {
      liveHazards.delete(entry)
      baked.traverse((o) => o.isMesh && o.geometry.dispose())
    },
  }
}

// --- A bandit: dark hoodie, jeans, a red bandana over the face; limbs to swing ---
export function banditModel(k) {
  const g = new Group()
  const hoodie = mat(['#2a2d33', '#3a2f28', '#2b3a2b'][k % 3], { roughness: 0.85 })
  const jeans = mat('#33476b', { roughness: 0.8 })
  const skin = mat(['#e0ac7e', '#9c6640', '#f1c9a5'][k % 3], { roughness: 0.7 })
  const red = mat('#b4232a', { roughness: 0.7 })
  const shoe = mat('#1d1d1d', { roughness: 0.8 })
  const limb = (x, y, w, hh, d, m) => {
    const pivot = new Group()
    pivot.position.set(x, y, 0)
    box(pivot, w, hh, d, m, 0, -hh / 2, 0)
    g.add(pivot)
    return pivot
  }
  const legs = [-1, 1].map((s) => {
    const l = limb(s * 0.12, 0.9, 0.2, 0.86, 0.22, jeans)
    box(l, 0.22, 0.1, 0.3, shoe, 0, -0.86, 0.04)
    return l
  })
  box(g, 0.54, 0.72, 0.32, hoodie, 0, 1.25, 0)
  box(g, 0.34, 0.34, 0.32, skin, 0, 1.8, 0)
  box(g, 0.36, 0.16, 0.34, red, 0, 1.72, 0.01) // bandana
  box(g, 0.38, 0.16, 0.36, hoodie, 0, 1.98, 0) // beanie
  const arms = [-1, 1].map((s) => {
    const a = limb(s * 0.35, 1.55, 0.15, 0.66, 0.17, hoodie)
    box(a, 0.12, 0.12, 0.12, skin, 0, -0.7, 0)
    return a
  })
  g.userData.legs = legs
  g.userData.arms = arms
  return g
}

// --- Bandit roadblock: a trunk across the road, a toll sign, bandits in front ---
export const CUTS = [-TRIP.roadHalf - 0.5, TRIP.roadHalf + 0.5]
export function roadblock(f) {
  const h = f.data
  const g = new Group()
  const textures = []
  const bark = mat('#5b4332', { roughness: 0.9 })
  const leaf = mat('#3f6a33', { roughness: 0.8 })
  const wood = mat('#7a5a3c', { roughness: 0.85 })
  const hd = roadHeading(h.z)
  const L0 = -16
  const L1 = 16
  const [c0, c1] = CUTS
  const trunkAt = (u) => across(h, u)
  // Outer pieces, the root plate and a crown.
  for (const [a, b] of [[L0, c0], [c1, L1]]) {
    const p = trunkAt((a + b) / 2)
    cyl(g, 0.8, 0.8, b - a, bark, p.x, p.y + 0.8, p.z, { rz: Math.PI / 2, ry: hd, seg: 12 })
  }
  const rootP = trunkAt(L0 - 0.3)
  cyl(g, 1.7, 1.7, 0.5, mat('#4a3a2c', { roughness: 1 }), rootP.x, rootP.y + 1.1, rootP.z, { rz: Math.PI / 2, ry: hd, seg: 10 })
  const crownP = trunkAt(L1 + 2)
  for (const [du, dy, dz, r] of [[0, 1.6, 0.8, 2.2], [1.8, 1.2, -1.1, 1.9], [-0.6, 0.8, -1.8, 1.6]]) {
    const c = new Mesh(new ConeGeometry(r, r * 1.6, 7), leaf)
    c.position.set(crownP.x + du, crownP.y + dy, crownP.z + dz)
    c.rotation.z = -1.2
    c.castShadow = true
    g.add(c)
  }
  // The toll sign on the right shoulder, facing the oncoming bus.
  const sp = across(h, -TRIP.roadHalf - 2.2, -5)
  block3(g, wood, sp, 0.18, 2.6, 0.18)
  const tex = canvasTexture(256, 128, (ctx, w, hh) => {
    ctx.fillStyle = '#d9c39a'
    ctx.fillRect(0, 0, w, hh)
    signText(ctx, 'TOLL', w / 2, 44, 52, { fill: '#8e1418', stroke: '#2a1a0a', line: 0 })
    signText(ctx, `$${h.toll}`, w / 2, 96, 44, { fill: '#2a1a0a', line: 0 })
  })
  textures.push(tex)
  box(g, 1.8, 1.0, 0.08, wood, sp.x, sp.y + 2.2, sp.z, { ry: hd, rz: 0.06 })
  signPlane(g, tex, 1.7, 0.92, sp.x - Math.sin(hd) * 0.05, sp.y + 2.2, sp.z - Math.cos(hd) * 0.05, hd + Math.PI, { emissive: 0.1 })
  // A barrel fire by the sign.
  const bp = across(h, -TRIP.roadHalf - 3.6, -2)
  cyl(g, 0.4, 0.4, 0.9, mat('#5e3b2a', { roughness: 0.7, metalness: 0.3 }), bp.x, bp.y + 0.45, bp.z, { seg: 12 })
  cyl(g, 0.3, 0.05, 0.6, mat('#ff8a2a', { emissive: '#ff6a00', emissiveIntensity: 1.6 }), bp.x, bp.y + 1.1, bp.z, { seg: 7 })
  const baked = bake(g, true)

  // The middle piece (between the cuts): rolls off once the road is cleared.
  const midG = new Group()
  const mp = trunkAt((c0 + c1) / 2)
  cyl(midG, 0.8, 0.8, c1 - c0, bark, 0, 0, 0, { rz: Math.PI / 2, seg: 12 })
  const mid = bake(midG, true)
  mid.position.set(mp.x, mp.y + 0.8, mp.z)
  mid.rotation.y = hd
  // Glowing cut marks at the road's edges (shown once the bandits are gone).
  const ringMat = new MeshStandardMaterial({ color: '#ffd23a', transparent: true, opacity: 0.45, depthWrite: false, emissive: '#ffb000', emissiveIntensity: 0.7 })
  const rings = CUTS.map((u) => {
    const p = trunkAt(u)
    const ring = new Mesh(new BoxGeometry(0.12, 1.8, 1.8), ringMat)
    ring.position.set(p.x, p.y + 0.8, p.z)
    ring.rotation.y = hd
    ring.visible = false
    return ring
  })
  // Bandits stand in front of the trunk, facing the bus.
  const st = hazardState.get(h.index)
  const bandits = []
  for (let i = 0; i < h.bandits; i++) {
    const u = (i - (h.bandits - 1) / 2) * 3.6
    const p = across(h, u, -2.5)
    const m = banditModel(i)
    m.position.set(p.x, p.y, p.z)
    m.rotation.y = hd + Math.PI
    bandits.push({ model: m, home: { u, dz: -2.5 } })
  }
  const object = new Group()
  object.add(baked, mid, ...rings, ...bandits.map((b) => b.model))
  // Colliders for the trunk (scene space at build time; the floating origin moves them).
  const colliders = []
  const solid = (u0, u1) => {
    const p = trunkAt((u0 + u1) / 2)
    const desc = RAPIER.ColliderDesc.cuboid((u1 - u0) / 2, 0.8, 0.8)
      .setTranslation(O.x + p.x - origin.x, baseY(h.z) + p.y + 0.8, O.z + h.z + p.z - origin.z)
      .setRotation(yawQuat(hd)) // the trunk lies across the road
    return world.createCollider(desc)
  }
  colliders.push(solid(L0, c0), solid(c1, L1))
  const midCollider = solid(c0, c1)
  colliders.push(midCollider)
  if (st?.cleared) {
    mid.visible = false
    midCollider.setEnabled(false)
  }
  const entry = { h, kind: 'roadblock', mid, midCollider, rings, bandits, across: (u, dz) => across(h, u, dz), baseY: baseY(h.z) }
  liveHazards.add(entry)
  return {
    object,
    depth: 6,
    dispose() {
      liveHazards.delete(entry)
      for (const c of colliders) world.removeCollider(c, false)
      colliders.length = 0
      baked.traverse((o) => {
        if (!o.isMesh) return
        o.geometry.dispose()
        if (textures.includes(o.material.map)) o.material.dispose()
      })
      mid.traverse((o) => o.isMesh && o.geometry.dispose())
      for (const t of textures) t.dispose()
    },
  }
}

// A post standing on a point.
function block3(g, m, p, w, hh, d) {
  box(g, w, hh, d, m, p.x, p.y + hh / 2, p.z)
}

// --- Rockslide: boulders and rubble across one lane (routepath.js rockAt keeps the bus out) ---
export function rocks(f) {
  const h = f.data
  const g = new Group()
  const stone = [mat('#8a8580', { roughness: 0.95 }), mat('#76716b', { roughness: 0.95 }), mat('#9c978f', { roughness: 0.95 })]
  let seed = h.index * 9301 + 49297
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280)
  const hd = roadHeading(h.z)
  for (let k = 0; k < 9; k++) {
    const u = h.u0 + 0.6 + rnd() * (h.u1 - h.u0 - 1.2)
    const dz = (rnd() - 0.5) * 4.4
    const s = k < 4 ? 1.4 + rnd() * 1.1 : 0.5 + rnd() * 0.6
    const p = across(h, u, dz)
    box(g, s * (1 + rnd() * 0.4), s * (0.7 + rnd() * 0.4), s * (1 + rnd() * 0.4), stone[k % 3], p.x, p.y + s * 0.3, p.z, { rx: rnd() * 0.6, ry: hd + rnd() * 3, rz: rnd() * 0.5 })
  }
  // Gravel spilled toward the shoulder.
  for (let k = 0; k < 14; k++) {
    const u = h.u0 + rnd() * (h.u1 - h.u0) * 1.15 + (h.lane > 0 ? 0 : -0.8)
    const p = across(h, u, (rnd() - 0.5) * 7)
    box(g, 0.25 + rnd() * 0.3, 0.18, 0.25 + rnd() * 0.3, stone[k % 3], p.x, p.y + 0.09, p.z, { ry: rnd() * 3 })
  }
  const baked = bake(g, false)
  const object = new Group()
  object.add(baked)
  return {
    object,
    depth: 6,
    dispose() {
      baked.traverse((o) => o.isMesh && o.geometry.dispose())
    },
  }
}
