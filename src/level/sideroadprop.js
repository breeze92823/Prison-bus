import { BufferAttribute, BufferGeometry, CircleGeometry, Group, IcosahedronGeometry, Mesh, MeshStandardMaterial, RepeatWrapping } from 'three'
import { SIDEROADS, TRIP, WORKSHOP } from '../config.js'
import { bake } from '../bake.js'
import { yawQuat } from '../propkit.js'
import { block, box, canvasTexture, cyl, mat, signPlane, signText } from '../lobby/kit.js'
import { RAPIER, world } from '../physics.js'
import { origin } from '../origin.js'
import { bankAt, roadY, sideRoadY } from './routepath.js'

// A side road (routepath.js SIDE_ROADS) as a roadside prop (routeprops.js builds it
// when its junction's chunk loads): the dirt road itself (a ribbon on the levelled
// land, flared where it meets the highway), a signpost at the junction, the dirt lot
// at its end and what stands there:
//   farm     an abandoned farm: a red barn, a farmhouse, a silo, hay bales, a rusty
//            tractor and a broken fence
//   quarry   gravel heaps, boulders and a rock face, an excavator, a site cabin and a
//            conveyor
// The buildings are solid (Rapier colliders, removed on dispose) and their footprints
// go into r.solids for the bus (routepath.js onSideRoad). Scavenging, camps and towns
// come in later steps.
const O = WORKSHOP.origin
const SR = SIDEROADS
const NAMES = { farm: 'OLD FARM', quarry: 'QUARRY' }

// Shared dirt material (never disposed: one per game).
let dirtMat = null
let lotMat = null
function dirt() {
  if (dirtMat) return dirtMat
  const tex = canvasTexture(128, 256, (ctx, w, h) => {
    ctx.fillStyle = '#9a7b56'
    ctx.fillRect(0, 0, w, h)
    let s = 7
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < 700; i++) {
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(80,60,40,0.35)' : 'rgba(190,165,125,0.35)'
      ctx.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 3, 2 + rnd() * 3)
    }
    // Two worn wheel tracks.
    for (const x of [0.27, 0.73]) {
      ctx.fillStyle = 'rgba(70,52,34,0.35)'
      ctx.fillRect(w * x - 9, 0, 18, h)
    }
    // Grass creeping in at the edges.
    ctx.fillStyle = 'rgba(96,130,60,0.55)'
    ctx.fillRect(0, 0, 7, h)
    ctx.fillRect(w - 7, 0, 7, h)
  })
  tex.wrapS = tex.wrapT = RepeatWrapping
  dirtMat = new MeshStandardMaterial({ map: tex, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  const lotTex = canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#9a7b56'
    ctx.fillRect(0, 0, w, h)
    let s = 11
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < 500; i++) {
      ctx.fillStyle = rnd() < 0.5 ? 'rgba(80,60,40,0.35)' : 'rgba(190,165,125,0.35)'
      ctx.fillRect(rnd() * w, rnd() * h, 2 + rnd() * 3, 2 + rnd() * 3)
    }
  })
  lotTex.wrapS = lotTex.wrapT = RepeatWrapping
  lotTex.repeat.set(5, 5)
  lotMat = new MeshStandardMaterial({ map: lotTex, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  return dirtMat
}

// The road's ribbon (local to the prop: x = route x, z = route z - z0, y - oy).
function ribbon(r, z0, oy) {
  const p = r.pts
  const n = p.length / 2
  const pos = new Float32Array(n * 2 * 3)
  const uv = new Float32Array(n * 2 * 2)
  const idx = []
  let along = 0
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1)
    const b = Math.min(n - 1, i + 1)
    let tx = p[b * 2] - p[a * 2]
    let tz = p[b * 2 + 1] - p[a * 2 + 1]
    const tl = Math.hypot(tx, tz)
    tx /= tl
    tz /= tl
    const hw = SR.halfWidth * (1 + 0.9 * Math.max(0, 1 - i / 3)) // flared into the junction
    const y = sideRoadY(r, i / (n - 1)) + 0.07 - oy
    if (i > 0) along += Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1])
    for (const [k, s] of [[0, -1], [1, 1]]) {
      const o = (i * 2 + k) * 3
      pos[o] = p[i * 2] + tz * hw * s
      pos[o + 1] = y
      pos[o + 2] = p[i * 2 + 1] - tx * hw * s - z0
      uv[(i * 2 + k) * 2] = k
      uv[(i * 2 + k) * 2 + 1] = along / (SR.halfWidth * 4)
    }
    if (i > 0) {
      const q = (i - 1) * 2
      idx.push(q, q + 2, q + 1, q + 1, q + 2, q + 3)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(pos, 3))
  g.setAttribute('uv', new BufferAttribute(uv, 2))
  g.setIndex(idx)
  g.computeVertexNormals()
  // Wound for an upward normal either side.
  if (g.attributes.normal.array[1] < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]
    g.setIndex(idx)
    g.computeVertexNormals()
  }
  const m = new Mesh(g, dirt())
  m.receiveShadow = true
  return m
}

// A gable roof over a w x d footprint (ridge along z), eaves at y.
function roof(g, w, d, y, rise, m, x, z) {
  const slope = Math.hypot(w / 2, rise)
  const ang = Math.atan2(rise, w / 2)
  for (const s of [-1, 1]) box(g, slope + 0.4, 0.22, d + 0.8, m, x + (s * w) / 4, y + rise / 2, z, { rz: -s * ang })
}

// The lot's set pieces in its own frame (+z away from the highway). solid(lx, lz, w, d, h, y0)
// makes a collider and a footprint.
function farm(g, solid) {
  const red = mat('#8e2e24', { roughness: 0.85 })
  const redDark = mat('#5e1f19', { roughness: 0.9 })
  const white = mat('#d9d2c2', { roughness: 0.9 })
  const roofM = mat('#4a4744', { roughness: 0.8 })
  const wood = mat('#6e5238', { roughness: 0.9 })
  const rust = mat('#7e5546', { roughness: 0.8, metalness: 0.3 })
  const hay = mat('#d8b25a', { roughness: 1 })
  // Barn (doors toward the road), a gable roof, white trim.
  block(g, 14, 8, 18, red, -9, 10)
  roof(g, 14, 18, 8, 4.5, roofM, -9, 10)
  block(g, 6, 6, 0.2, redDark, -9, 0.9)
  for (const s of [-1, 1]) box(g, 0.25, 6, 0.25, white, -9 + s * 3, 3, 0.85)
  box(g, 6.5, 0.25, 0.25, white, -9, 6, 0.85)
  box(g, 8.5, 0.25, 0.25, white, -9, 3, 0.85, { rz: 0.62 })
  solid(-9, 10, 14, 18, 8)
  // Farmhouse with a porch and boarded windows.
  block(g, 10, 5, 8, white, 12, 8)
  roof(g, 10, 8, 5, 2.6, roofM, 12, 8)
  block(g, 10, 0.25, 2.4, wood, 12, 2.8, 0.4)
  for (const x of [8, 16]) cyl(g, 0.12, 0.12, 3.2, wood, x, 2.0, 1.8, { seg: 6 })
  for (const x of [9, 15]) for (const k of [-0.3, 0.3]) box(g, 1.6, 0.18, 0.08, wood, x, 2.8 + k, 3.95, { rz: k })
  solid(12, 8, 10, 8, 5)
  // Silo.
  cyl(g, 3, 3, 15, mat('#a8adb3', { roughness: 0.5, metalness: 0.5 }), -21, 7.5, 16, { seg: 16 })
  const dome = new Mesh(new IcosahedronGeometry(3.05, 1), mat('#8f959c', { roughness: 0.5, metalness: 0.5 }))
  dome.position.set(-21, 15, 16)
  dome.scale.y = 0.5
  g.add(dome)
  solid(-21, 16, 6, 6, 15)
  // Hay bales, a rusty tractor, a broken fence.
  for (const [x, z] of [[3, -4], [5.5, -2.5], [2.2, -1]]) cyl(g, 0.9, 0.9, 1.4, hay, x, 0.9, z, { rz: Math.PI / 2, seg: 12 })
  block(g, 2.2, 1.6, 3.6, rust, 14, -10, 0.6)
  block(g, 1.6, 1.4, 1.6, rust, 14, -9.2, 2.2)
  for (const [dz, rr] of [[-11.2, 0.6], [-8.6, 1.0]]) for (const s of [-1, 1]) cyl(g, rr, rr, 0.5, mat('#1b1c1f', { roughness: 0.9 }), 14 + s * 1.35, rr, dz, { rz: Math.PI / 2, seg: 12 })
  solid(14, -9.8, 3.4, 4.2, 2.6)
  for (let i = 0; i < 9; i++) {
    const a = 0.7 + i * 0.32
    const x = Math.cos(a) * 30
    const z = Math.sin(a) * 30
    block(g, 0.25, 1.3, 0.25, wood, x, z)
    if (i % 3 !== 2) box(g, 0.12, 0.15, 9.5, wood, x, 0.95, z, { ry: -a })
  }
}
function quarry(g, solid) {
  const rock = mat('#8b8378', { roughness: 0.95 })
  const rock2 = mat('#a49a8c', { roughness: 0.95 })
  const gravel = mat('#9c948a', { roughness: 1 })
  const yellow = mat('#e0a81c', { roughness: 0.5, metalness: 0.2 })
  const dark = mat('#2a2d33', { roughness: 0.7 })
  const white = mat('#e4e4de', { roughness: 0.8 })
  const geo = new IcosahedronGeometry(1, 0)
  // A rough rock face across the back of the lot.
  for (let i = 0; i < 11; i++) {
    const a = -1.0 + i * 0.2
    const m = new Mesh(geo, i % 2 ? rock : rock2)
    m.position.set(Math.sin(a) * 30, 3 + (i % 3), Math.cos(a) * 30)
    m.scale.set(6 + (i % 4), 7 + ((i * 3) % 5), 5)
    m.rotation.set(i, i * 2, 0)
    m.castShadow = true
    g.add(m)
  }
  // Gravel heaps and loose boulders.
  for (const [x, z, r, h] of [[10, 14, 6, 4.2], [-6, 18, 5, 3.4], [-15, 6, 4, 2.6]]) {
    cyl(g, 0.3, r, h, gravel, x, h / 2, z, { seg: 10 })
    solid(x, z, r * 1.4, r * 1.4, h)
  }
  for (const [x, z, s] of [[2, 6, 1.4], [-3, 9, 1.1], [16, 2, 1.7], [-19, 15, 2]]) {
    const m = new Mesh(geo, rock)
    m.position.set(x, s * 0.6, z)
    m.scale.setScalar(s)
    m.castShadow = true
    g.add(m)
  }
  // Excavator: tracks, body, cab, boom and bucket.
  for (const s of [-1, 1]) block(g, 1.0, 1.0, 5, dark, 12 + s * 1.6, -5)
  block(g, 3.8, 1.8, 4.2, yellow, 12, -5, 1.0)
  block(g, 1.8, 1.8, 1.8, yellow, 13, -6.3, 2.8)
  box(g, 1.5, 1.2, 0.05, mat('#3c6fa8', { roughness: 0.2 }), 13, 3.7, -7.22)
  box(g, 0.6, 0.6, 6, yellow, 11, 4.4, -1.6, { rx: -0.45 })
  box(g, 0.5, 0.5, 4, yellow, 11, 4.2, 2.6, { rx: 0.9 })
  block(g, 1.6, 1.0, 1.2, dark, 11, 3.9, 0)
  solid(12, -5, 4.6, 5.4, 4)
  // Site cabin and a conveyor up onto a heap.
  block(g, 7, 3, 3, white, -16, -7)
  block(g, 1.1, 2.1, 0.1, dark, -16, -5.45)
  solid(-16, -7, 7, 3, 3)
  box(g, 1.2, 0.3, 13, dark, 4, 3.2, 9, { rx: -0.42 })
  for (const z of [4, 9, 14]) block(g, 0.25, 1.2 + (z - 4) * 0.42, 0.25, dark, 4, z)
}

export function sideroad(f) {
  const r = f.data
  const z0 = f.z
  const oy = roadY(z0) - Math.abs(bankAt(z0)) * TRIP.rail // chunks.js puts the prop here
  const textures = []
  const colliders = []
  const geos = []
  const object = new Group()

  // The road and the lot.
  const road = ribbon(r, z0, oy)
  geos.push(road.geometry)
  object.add(road)
  dirt() // makes lotMat too
  const lotDisc = new Mesh(new CircleGeometry(SR.lot.r, 28).rotateX(-Math.PI / 2), lotMat)
  lotDisc.position.set(r.lot.x, r.h1 + 0.06 - oy, r.lot.z - z0)
  lotDisc.receiveShadow = true
  geos.push(lotDisc.geometry)
  object.add(lotDisc)

  // Signpost at the junction, facing the traffic coming toward it.
  const g = new Group()
  const [jx, jz] = [r.pts[0], r.pts[1]]
  const sp = new Group()
  sp.position.set(jx, r.h0 - oy, jz - z0 - 12) // at the road's edge, 12 m before the turn
  const post = mat('#6e5238', { roughness: 0.9 })
  block(sp, 0.25, 3.4, 0.25, post, 0, 0)
  box(sp, 3.2, 0.9, 0.12, mat('#f1ead8', { roughness: 0.8 }), r.side * 1.3, 2.9, 0)
  const tex = canvasTexture(256, 72, (ctx, w, h) => {
    ctx.fillStyle = '#f1ead8'
    ctx.fillRect(0, 0, w, h)
    signText(ctx, r.side > 0 ? `◀ ${NAMES[r.kind]}` : `${NAMES[r.kind]} ▶`, w / 2, h / 2 + 2, 34, { fill: '#3a2a1a', line: 0, weight: 700 })
  })
  textures.push(tex)
  signPlane(sp, tex, 3.1, 0.85, r.side * 1.3, 2.9, -0.07, Math.PI, { emissive: 0.15 })
  g.add(sp)

  // The lot's set pieces, in its frame (+z away from the highway).
  const yaw = Math.atan2(r.dir[0], r.dir[1])
  const lotG = new Group()
  const cy = Math.cos(yaw)
  const sy = Math.sin(yaw)
  const q = yawQuat(yaw)
  const recordSolids = r.solids.length === 0
  function solid(lx, lz, w, d, h, y0 = 0) {
    const rx = r.lot.x + lx * cy + lz * sy
    const rz = r.lot.z - lx * sy + lz * cy
    const desc = RAPIER.ColliderDesc.cuboid(w / 2, h / 2, d / 2)
      .setTranslation(O.x + rx - origin.x, r.h1 + y0 + h / 2, O.z + rz - origin.z)
      .setRotation(q)
      .setFriction(0.8)
    colliders.push(world.createCollider(desc))
    if (recordSolids) r.solids.push({ x: rx, z: rz, r: Math.hypot(w, d) / 2 + 0.8 }) // the bus's outline points stop short of it
  }
  if (r.kind === 'farm') farm(lotG, solid)
  else quarry(lotG, solid)
  lotG.position.set(r.lot.x, r.h1 - oy, r.lot.z - z0)
  lotG.rotation.y = yaw
  g.add(lotG)

  const baked = bake(g, true)
  baked.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true
  })
  object.add(baked)
  const zs = r.pts.filter((_, i) => i % 2 === 1)
  return {
    object,
    depth: Math.max(...zs, r.lot.z + SR.lot.r) - z0 + 10,
    dispose() {
      for (const c of colliders) world.removeCollider(c, false)
      colliders.length = 0
      for (const geo of geos) geo.dispose()
      baked.traverse((o) => {
        if (!o.isMesh) return
        o.geometry.dispose()
        if (textures.includes(o.material.map)) o.material.dispose()
      })
      for (const t of textures) t.dispose()
    },
  }
}
