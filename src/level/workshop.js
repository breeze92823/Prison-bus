import {
  BoxGeometry,
  CatmullRomCurve3,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  RepeatWrapping,
  TubeGeometry,
  Vector3,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { TRIP, WORKSHOP } from '../config.js'
import { bake } from '../bake.js'
import { RAPIER, addFixed } from '../physics.js'
import { neon, solidBox } from '../propkit.js'
import { mulberry32 } from '../textures.js'
import { BUS, makeBus } from '../lobby/bus.js'
import { buildFence } from '../lobby/ground.js'
import { block, box, canvasTexture, cyl, hazardMat, INSET, mat, ribTexture, solidLocal } from '../lobby/kit.js'
import { createEmitter } from '../lobby/particles.js'
import { centerX } from './routepath.js'

// The repair workshop the departed bus brings the player to: a fenced concrete
// yard, a green corrugated garage (open bay, closed roll-up door, blue side door
// under an awning), the wheel-less wreck on jack stands half out of the bay, the
// parts corner inside, and a prison block, trees and hills beyond the fence.
// Built once at WORKSHOP.origin (far from the lobby) and baked; hidden while the
// player is in the lobby. Same no-z-fighting rules as the lobby kit: every
// detail stands INSET proud, overlapping boxes differ in every outer face.

const O = WORKSHOP.origin
const G = WORKSHOP.garage

function ribbed(color, repeatX, opts = {}) {
  const t = ribTexture().clone()
  t.wrapS = t.wrapT = RepeatWrapping
  t.repeat.set(repeatX, 1)
  t.needsUpdate = true
  return mat(color, { map: t, roughness: 0.55, metalness: 0.35, ...opts })
}

// Horizontal slats for the roll-up doors.
let slatTex = null
function slatMat() {
  if (!slatTex) {
    slatTex = canvasTexture(16, 128, (ctx, w, h) => {
      for (let y = 0; y < h; y++) {
        const k = 0.8 + 0.2 * Math.cos((y / h) * Math.PI * 2 * 12)
        const v = Math.round(255 * k)
        ctx.fillStyle = `rgb(${v},${v},${v})`
        ctx.fillRect(0, y, w, 1)
      }
    })
    slatTex.wrapS = slatTex.wrapT = RepeatWrapping
  }
  return mat('#e9ecef', { map: slatTex, roughness: 0.45, metalness: 0.3 })
}

function concreteMat(w, d) {
  const tex = canvasTexture(256, 256, (ctx, cw, ch) => {
    const rand = mulberry32(404)
    ctx.fillStyle = '#b9bcc0'
    ctx.fillRect(0, 0, cw, ch)
    for (let i = 0; i < 1400; i++) {
      const v = 150 + Math.floor(rand() * 70)
      ctx.fillStyle = `rgba(${v},${v},${v + 4},0.35)`
      ctx.fillRect(rand() * cw, rand() * ch, 1 + rand() * 3, 1 + rand() * 3)
    }
    // Expansion joints.
    ctx.fillStyle = 'rgba(80,82,86,0.35)'
    ctx.fillRect(0, 0, cw, 2)
    ctx.fillRect(0, 0, 2, ch)
  })
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.repeat.set(w / 8, d / 8)
  return new MeshStandardMaterial({ map: tex, roughness: 0.93 })
}

// --- Garage -------------------------------------------------------------------------
function garage(g, roofG) {
  const { x: gx, z: gz, w: W, d: D, h: H, bayX, bayW, bayH } = G
  const front = gz + D / 2
  const back = gz - D / 2
  const green = ribbed('#3a5a4c', W / 1.6)
  const greenSide = ribbed('#3a5a4c', D / 1.6)
  const white = mat('#dfe3e8', { roughness: 0.5, metalness: 0.3 })
  const liner = mat('#e6e8ea', { roughness: 0.8 })
  const beam = mat('#2b3242', { roughness: 0.6, metalness: 0.5 })
  const floor = mat('#9da1a6', { roughness: 0.9 })
  const bayL = bayX - bayW / 2
  const bayR = bayX + bayW / 2

  box(g, W, H, 0.4, green, gx, H / 2, back + 0.2)
  for (const s of [-1, 1]) box(g, 0.4, H, D, greenSide, gx + s * (W / 2 - 0.2), H / 2, gz)
  const leftW = bayL - (gx - W / 2)
  const rightW = gx + W / 2 - bayR
  box(g, leftW, H, 0.4, ribbed('#3a5a4c', leftW / 1.6), gx - W / 2 + leftW / 2, H / 2, front - 0.2)
  box(g, rightW, H, 0.4, ribbed('#3a5a4c', rightW / 1.6), bayR + rightW / 2, H / 2, front - 0.2)
  box(g, bayW, H - bayH, 0.4, ribbed('#3a5a4c', bayW / 1.6), bayX, bayH + (H - bayH) / 2, front - 0.2)
  // White corner pilasters, roof slab and fascia.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.6, H + 0.1, 0.6, white, gx + sx * (W / 2), (H + 0.1) / 2, gz + sz * (D / 2))
  // The roof is baked without shadow casting, so sunlight still reaches the work floor
  // (otherwise the bay sits in shade lit only by the blue sky).
  box(roofG, W + 0.8, 0.35, D + 0.8, white, gx, H + 0.17, gz)
  box(g, W + 0.9, 0.5, 0.2, white, gx, H - 0.1, front + 0.35)
  // Bay frame and the raised roll-up door tucked under the header.
  for (const x of [bayL, bayR]) box(g, 0.5, bayH, 0.6, white, x, bayH / 2, front)
  box(g, bayW + 0.5, 0.45, 0.6, white, bayX, bayH + 0.22, front)
  box(g, bayW - 0.3, 1.0, 0.3, slatMat(), bayX, bayH - 0.55, front - 0.7)
  // Inner floor (a thin slab above the yard concrete) and white liners on the inner walls.
  box(g, W - 0.9, 0.03, D - 0.9, floor, gx, 0.015, gz)
  box(g, W - 0.9, H - 0.6, 0.06, liner, gx, (H - 0.6) / 2 + 0.03, back + 0.43)
  for (const s of [-1, 1]) box(g, 0.06, H - 0.6, D - 1.1, liner, gx + s * (W / 2 - 0.43), (H - 0.6) / 2 + 0.03, gz - 0.05)
  // Steel columns and roof beams inside.
  for (let i = 0; i < 4; i++) {
    const z = back + 1 + i * ((D - 2) / 3)
    for (const s of [-1, 1]) box(g, 0.35, H - 0.4, 0.35, beam, gx + s * (W / 2 - 0.65), (H - 0.4) / 2, z)
    box(roofG, W - 1.0, 0.4, 0.3, beam, gx, H - 0.45, z)
  }
  // Closed roll-up door on the right of the front, framed in white.
  const rx = bayR + rightW * 0.62
  const rw = 4
  box(g, rw, 4.2, 0.1, slatMat(), rx, 2.1, front + 0.05 + INSET)
  for (const s of [-1, 1]) box(g, 0.3, 4.5, 0.3, white, rx + s * (rw / 2 + 0.15), 2.25, front + 0.1)
  box(g, rw + 0.9, 0.35, 0.34, white, rx, 4.55, front + 0.12)
  // Blue side door with a slot window and a handle, under a small awning.
  const dx = bayR + 1.7
  const blue = mat('#2b5fc0', { roughness: 0.5 })
  box(g, 1.6, 2.7, 0.2, white, dx, 1.35, front + 0.08)
  box(g, 1.3, 2.5, 0.12, blue, dx, 1.27, front + 0.12 + INSET)
  box(g, 0.22, 1.1, 0.06, mat('#151a22', { roughness: 0.2, metalness: 0.4 }), dx + 0.2, 1.75, front + 0.2 + INSET)
  box(g, 0.3, 0.08, 0.1, white, dx - 0.4, 1.15, front + 0.22 + INSET)
  box(g, 2.3, 0.1, 1.3, beam, dx, 3.2, front + 0.7, { rx: 0.22 })
  for (const s of [-1, 1]) box(g, 0.06, 0.06, 1.4, beam, dx + s * 1.0, 2.8, front + 0.6, { rx: -0.6 })
  // Outdoor flood lamps over the bay and the roll-up door.
  const lamp = neon('#fff6e0', 2.6)
  for (const lx of [bayX, rx]) {
    box(g, 0.7, 0.4, 0.3, beam, lx, H - 1.1, front + 0.25)
    box(g, 0.6, 0.3, 0.06, lamp, lx, H - 1.1, front + 0.41)
  }
  // Wall colliders (the bay stays open).
  const C = (w, h, d, x, z) => solidLocal(O.x, O.z, 0, w, h, d, x, z)
  C(W, H, 0.4, gx, back + 0.2)
  for (const s of [-1, 1]) C(0.4, H, D, gx + s * (W / 2 - 0.2), gz)
  C(leftW, H, 0.4, gx - W / 2 + leftW / 2, front - 0.2)
  C(rightW, H, 0.4, bayR + rightW / 2, front - 0.2)
  for (const x of [bayL, bayR]) C(0.5, bayH, 0.6, x, front)
}

// Ceiling tube lights: one mesh per tube so one of them can flicker.
function ceilingLights(root) {
  const lamp = neon('#fff3cf', 2.4)
  const rod = mat('#2b3242', { roughness: 0.6, metalness: 0.5 })
  const tubes = []
  for (const [x, z] of [[-10, -7], [0, -7], [10, -7], [-10, -19], [0, -19], [10, -19]]) {
    const holder = new Group()
    box(holder, 0.05, 0.9, 0.05, rod, x, G.h - 0.95, z)
    box(holder, 0.4, 0.12, 2.6, rod, x, G.h - 1.46, z)
    root.add(bake(holder))
    const t = box(root, 0.26, 0.05, 2.4, lamp, x, G.h - 1.545, z)
    t.castShadow = false
    tubes.push(t)
  }
  return tubes
}

// Parts corner, racks and workshop clutter (detail props are a separate bake).
function interior(g, detailG) {
  const steel = mat('#9aa1a8', { roughness: 0.45, metalness: 0.6 })
  const shelf = mat('#c4c8cc', { roughness: 0.5, metalness: 0.5 })
  const back = G.z - G.d / 2
  // Two storage racks on the back wall (left part of the garage).
  for (const rx of [-13, -8]) {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, 0.08, 2.4, 0.08, steel, rx + sx * 1.6, 1.2, back + 1.1 + sz * 0.4)
    for (const y of [0.25, 1.15, 2.1]) box(g, 3.4, 0.06, 0.9, shelf, rx, y, back + 1.1)
    solidLocal(O.x, O.z, 0, 3.4, 2.4, 0.9, rx, back + 1.1)
  }
  // Tyre rack along the right wall: two low rails the spare tyres stand in.
  for (const dx of [-0.45, 0.45]) box(g, 0.1, 0.2, 11, steel, 15.5 + dx, 0.1, -11.75)
  for (let i = 0; i < 5; i++) box(g, 1.05, 0.07, 0.1, steel, 15.5, 0.235, -6.75 - i * 2.5)
  // Engine pallet + hoist (a post and a jib over the pallet).
  const yellow = mat('#d1a21f', { roughness: 0.4, metalness: 0.5 })
  block(g, 1.4, 0.3, 1.2, mat('#a8794a', { roughness: 0.9 }), 8, -21.5)
  box(g, 0.2, 3.4, 0.2, yellow, 6.8, 1.7, -22.6)
  box(g, 1.8, 0.16, 0.16, yellow, 7.6, 3.3, -22.6)
  box(g, 0.02, 2.2, 0.02, mat('#2a2522', { roughness: 0.8 }), 8.4, 2.2, -22.6) // chain
  solidLocal(O.x, O.z, 0, 0.2, 3.4, 0.2, 6.8, -22.6)
  // Hazard floor tape around the parts corner (a strip above the inner slab).
  const tape = hazardMat()
  box(g, 0.15, 0.012, 23, tape, 4, 0.036, -14)
  box(g, 13.6, 0.012, 0.15, tape, 10.8, 0.037, -2.5)
  // Red tool chest + bench on the left wall.
  block(g, 1.2, 1.1, 0.6, mat('#c8282c', { roughness: 0.4, metalness: 0.4 }), -16.6, -22)
  solidLocal(O.x, O.z, 0, 1.2, 1.1, 0.6, -16.6, -22)
  block(g, 0.8, 0.9, 2.4, mat('#7a8a9a', { metalness: 0.4 }), -17.0, -16)
  solidLocal(O.x, O.z, 0, 0.8, 0.9, 2.4, -17.0, -16)
  // Clutter only drawn with detail: oil drums, cones, a fuel can, crates outside.
  const drum = mat('#2a5aa8', { roughness: 0.5, metalness: 0.4 })
  const drumRed = mat('#b0322a', { roughness: 0.5, metalness: 0.4 })
  ;[[-16.9, -10.5, drum], [-16.9, -9.6, drumRed], [21, 3.0, drum]].forEach(([x, z, m]) => cyl(detailG, 0.3, 0.3, 0.9, m, x, 0.45, z, { seg: 14 }))
  const cone = mat('#ff7a1a', { roughness: 0.6 })
  for (const [x, z] of [[-0.8, 6.0], [-13.4, 6.0], [-13.4, 18]]) cyl(detailG, 0.03, 0.18, 0.5, cone, x, 0.25, z, { seg: 10 })
  box(detailG, 0.3, 0.4, 0.18, mat('#d63a2a', { roughness: 0.5 }), -15.8, 0.22, -21.8)
  const wood = mat('#9b7448', { roughness: 0.9 })
  block(detailG, 1.0, 0.9, 1.0, wood, 22, 6)
  block(detailG, 0.8, 0.7, 0.8, wood, 22.1, 7.3)
}

// --- Backdrop beyond the fence -------------------------------------------------------
function backdrop(g) {
  const concrete = mat('#c9cdd2', { roughness: 0.9 })
  const roof = mat('#8d939b', { roughness: 0.7 })
  const win = mat('#3c6fa8', { roughness: 0.15, metalness: 0.4 })
  // Prison block to the west with rows of windows and a domed tower.
  const px = -72
  block(g, 22, 13, 36, concrete, px, 6)
  box(g, 22.8, 0.6, 36.8, roof, px, 13.3, 6)
  for (let r = 0; r < 3; r++) for (let i = 0; i < 9; i++) box(g, 0.1, 1.6, 1.6, win, px + 11 + INSET, 3 + r * 3.4, -8 + i * 3.5)
  cyl(g, 5, 5, 16, concrete, px + 4, 8, -18, { seg: 20 })
  const dome = new Mesh(new IcosahedronGeometry(5.3, 2), roof)
  dome.position.set(px + 4, 16, -18)
  dome.scale.set(1, 0.6, 1)
  g.add(dome)
  // Hills and a hazy mountain.
  const hill = new MeshLambertMaterial({ color: '#6aa84f' })
  const far = new MeshLambertMaterial({ color: '#86ad9f' })
  const geo = new IcosahedronGeometry(1, 2)
  const rand = mulberry32(77)
  for (let i = 0; i < 10; i++) {
    const a = rand() * Math.PI * 2
    const d = 150 + rand() * 90
    const r = 40 + rand() * 50
    const m = new Mesh(geo, i % 3 === 0 ? far : hill)
    m.scale.set(r, r * (0.25 + rand() * 0.2), r * (0.8 + rand() * 0.4))
    let x = Math.cos(a) * d
    const z = Math.sin(a) * d
    // Keep the road out of the yard (and the tutorial's creek and tree on it) clear:
    // a hill over it is pushed off to the side.
    if (z + r * 1.2 > WORKSHOP.fence.maxZ) {
      let near = Infinity
      let cx = 0
      for (let zz = z - r * 1.2; zz <= z + r * 1.2; zz += 10) {
        const c = centerX(Math.max(TRIP.gate.z, zz))
        if (Math.abs(x - c) < near) {
          near = Math.abs(x - c)
          cx = c
        }
      }
      const clearR = r * 1.15 + TRIP.rail + 12
      if (near < clearR) x = cx + Math.sign(x - cx || 1) * clearR
    }
    m.position.set(x, -r * 0.12, z)
    g.add(m)
  }
  const peak = new Mesh(new CylinderGeometry(0, 110, 75, 4, 1), far)
  peak.position.set(40, 34, -300)
  peak.rotation.y = 0.4
  g.add(peak)
}

// Instanced trees outside the fence: pines (stacked cones) and round broadleaf trees.
function trees(root, count) {
  const rand = mulberry32(17)
  const trunkGeo = new CylinderGeometry(0.25, 0.4, 3.2, 7)
  trunkGeo.translate(0, 1.6, 0)
  const pineGeo = mergeGeometries([0, 1, 2].map((k) => new ConeGeometry(2.6 - k * 0.7, 2.4, 7).translate(0, 3.2 + k * 1.5, 0)))
  const roundGeo = mergeGeometries([new IcosahedronGeometry(2.2, 1).translate(-0.4, 4.4, 0.3), new IcosahedronGeometry(1.7, 1).translate(0.9, 5.4, -0.4)])
  const trunks = new InstancedMesh(trunkGeo, new MeshLambertMaterial({ color: '#6b4a2e' }), count)
  const leafMat = new MeshStandardMaterial({ roughness: 0.9, flatShading: true })
  const pines = new InstancedMesh(pineGeo, leafMat, count)
  const rounds = new InstancedMesh(roundGeo, leafMat, count)
  const e = new Object3D()
  const tint = new Color()
  const F = WORKSHOP.fence
  let nP = 0
  let nR = 0
  let n = 0
  for (let i = 0; i < count * 6 && n < count; i++) {
    const x = -110 + rand() * 230
    const z = -100 + rand() * 210
    if (x > F.minX - 5 && x < F.maxX + 5 && z > F.minZ - 5 && z < F.maxZ + 5) continue
    if (x < -55 && x > -89 && z > -30 && z < 30) continue // the prison block
    if (z > F.maxZ && Math.abs(x - TRIP.gate.x) < TRIP.rail + 4) continue // the road out
    const s = 0.8 + rand() * 0.7
    e.position.set(x, -0.06, z)
    e.rotation.set(0, rand() * 6.28, 0)
    e.scale.setScalar(s)
    e.updateMatrix()
    trunks.setMatrixAt(n, e.matrix)
    if (rand() < 0.5) {
      pines.setMatrixAt(nP, e.matrix)
      pines.setColorAt(nP++, tint.setHSL(0.33 + rand() * 0.04, 0.35, 0.28 + rand() * 0.06))
    } else {
      rounds.setMatrixAt(nR, e.matrix)
      rounds.setColorAt(nR++, tint.setHSL(0.27 + rand() * 0.05, 0.42, 0.3 + rand() * 0.08))
    }
    n++
  }
  trunks.count = n
  pines.count = nP
  rounds.count = nR
  trunks.castShadow = pines.castShadow = rounds.castShadow = true
  root.add(trunks, pines, rounds)
  return { trunks, pines, rounds, max: { n, nP, nR } }
}

// Gate in the south fence: two heavy posts and a striped boom. On foot the gap is
// closed by an invisible wall (the bus is driven by trip.js and ignores colliders).
function gateBoom(root) {
  const { x, z, halfWidth: hw } = TRIP.gate
  const F = WORKSHOP.fence
  const post = mat('#d1a21f', { roughness: 0.5, metalness: 0.3 })
  const g = new Group()
  for (const s of [-1, 1]) {
    block(g, 0.5, 3.4, 0.5, post, x + s * (hw + 0.1), F.maxZ)
    block(g, 0.64, 0.14, 0.64, mat('#2a2d33', { roughness: 0.6 }), x + s * (hw + 0.1), F.maxZ, 3.4)
  }
  box(g, 0.7, 1.1, 0.7, mat('#c9433b', { roughness: 0.6 }), x + hw + 0.95, 0.55, F.maxZ + 0.6)
  root.add(bake(g, true))
  // The boom pivots at the right post.
  const pivot = new Group()
  pivot.position.set(x + hw - 0.25, 1.15, F.maxZ - 0.45)
  const stripes = canvasTexture(256, 16, (ctx, w, h) => {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? '#d8352d' : '#f4f4ef'
      ctx.fillRect((i * w) / 8, 0, w / 8, h)
    }
  })
  const arm = new Mesh(new BoxGeometry(hw * 2 - 0.4, 0.16, 0.12), new MeshStandardMaterial({ map: stripes, roughness: 0.5 }))
  arm.position.x = -(hw - 0.2)
  arm.castShadow = true
  pivot.add(arm)
  root.add(pivot)
  solidBox(hw, 3, 0.2, O.x + x, 3, O.z + F.maxZ)
  return { arm: pivot, open: 0 }
}

function clouds(root) {
  const rand = mulberry32(99)
  const geo = new IcosahedronGeometry(1, 2)
  const puffs = []
  for (let i = 0; i < 10; i++) {
    const a = rand() * Math.PI * 2
    const d = 200 + rand() * 120
    const cx = Math.cos(a) * d
    const cz = Math.sin(a) * d
    const cy = 60 + rand() * 40
    for (let p = 0; p < 4; p++) {
      const t = p / 3 - 0.5
      const r = (1 - Math.abs(t)) * (7 + rand() * 4)
      puffs.push(geo.clone().scale(r, r * 0.8, r).translate(cx - Math.sin(a) * t * 26, cy, cz + Math.cos(a) * t * 26))
    }
  }
  root.add(new Mesh(mergeGeometries(puffs), new MeshLambertMaterial({ color: '#ffffff', emissive: '#dcebff', emissiveIntensity: 0.6, fog: false })))
}

export function buildWorkshop(scene, preset) {
  const objects = [] // every top-level object, for show/hide
  const root = new Group()
  root.position.set(O.x, 0, O.z)
  scene.add(root)
  objects.push(root)
  const F = WORKSHOP.fence

  // Ground: concrete inside the fence, grass beyond; one floor collider.
  const cw = F.maxX - F.minX + 6
  const cd = F.maxZ - F.minZ + 6
  const slab = new Mesh(new PlaneGeometry(cw, cd), concreteMat(cw, cd))
  slab.rotation.x = -Math.PI / 2
  slab.position.set((F.minX + F.maxX) / 2, 0, (F.minZ + F.maxZ) / 2)
  slab.receiveShadow = true
  root.add(slab)
  const grassTex = canvasTexture(128, 128, (ctx, w, h) => {
    const rand = mulberry32(8)
    ctx.fillStyle = '#5f9f45'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(80,140,55,0.6)' : 'rgba(120,180,80,0.5)'
      ctx.fillRect(rand() * w, rand() * h, 1, 2 + rand() * 3)
    }
  })
  grassTex.wrapS = grassTex.wrapT = RepeatWrapping
  grassTex.repeat.set(60, 60)
  const grass = new Mesh(new PlaneGeometry(600, 600), new MeshLambertMaterial({ map: grassTex, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }))
  grass.rotation.x = -Math.PI / 2
  grass.position.y = -0.06
  grass.receiveShadow = true
  root.add(grass)
  addFixed(RAPIER.ColliderDesc.cuboid(300, 1, 300), { x: O.x, y: -1, z: O.z }, null, { friction: 0.9 })

  // Perimeter fence (world coordinates: it registers its own colliders).
  const fenceRoot = new Group()
  scene.add(fenceRoot)
  objects.push(fenceRoot)
  const wx = (x) => O.x + x
  const wz = (z) => O.z + z
  const fence = buildFence(
    fenceRoot,
    [
      [wx(F.minX), wz(F.maxZ), wx(F.minX), wz(F.minZ)],
      [wx(F.minX), wz(F.minZ), wx(F.maxX), wz(F.minZ)],
      [wx(F.maxX), wz(F.minZ), wx(F.maxX), wz(F.maxZ)],
      // South side: split round the gate the road leaves through.
      [wx(F.maxX), wz(F.maxZ), wx(TRIP.gate.x + TRIP.gate.halfWidth), wz(F.maxZ)],
      [wx(TRIP.gate.x - TRIP.gate.halfWidth), wz(F.maxZ), wx(F.minX), wz(F.maxZ)],
    ],
    preset.detail,
  )
  const gate = gateBoom(root)

  // Static set, baked: the shell casts shadows; the roof does not, so the bay stays lit.
  const shell = new Group()
  const roofG = new Group()
  garage(shell, roofG)
  const bakedRoof = bake(roofG, false)
  bakedRoof.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true
  })
  root.add(bakedRoof)
  const detailG = new Group()
  interior(shell, detailG)
  const bakedShell = bake(shell, true)
  bakedShell.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true
  })
  root.add(bakedShell)
  const props = bake(detailG, true)
  root.add(props)
  const scenery = new Group()
  backdrop(scenery)
  root.add(bake(scenery, false))
  const tubes = ceilingLights(root)
  const woods = trees(root, WORKSHOP.trees)
  clouds(root)

  // The wreck: no wheels, propped on four jack stands at ride height.
  const B = WORKSHOP.bus
  const S = WORKSHOP.busScale
  const wreck = makeBus('wreck', { wheels: false })
  wreck.root.position.set(B.x, 0, B.z)
  wreck.root.scale.setScalar(S)
  root.add(wreck.root)
  // Jack stands in the bus's own (unscaled) frame, scaled with it: tall ones under
  // the chassis at the front axle, squat ones in the rear arches.
  const stands = new Group()
  const jack = mat('#d1a21f', { roughness: 0.4, metalness: 0.5 })
  for (const [z, x, h] of [[BUS.wheel.front, 2.0, 0.5], [BUS.wheel.rear, BUS.wheel.x, 0.15]]) {
    for (const s of [-1, 1]) {
      cyl(stands, 0.1, 0.1, h + BUS.lift, jack, s * x, (h + BUS.lift) / 2 + 0.05, z, { seg: 8 })
      cyl(stands, 0.18, 0.4, 0.14, jack, s * x, 0.07, z, { seg: 8 })
    }
  }
  // Children of the wreck (its frame, scale and visibility): they go when the ride bus replaces it.
  wreck.root.add(bake(stands, true))
  // The wreck is solid; trip.js switches this off once the walk-in ride bus replaces it.
  const wreckLen = BUS.hood.z1 + 0.3 - (BUS.z0 - 0.3)
  const wreckCollider = solidLocal(O.x, O.z, 0, BUS.W * S, BUS.roof * S, wreckLen * S, B.x, B.z + (BUS.hood.z1 + BUS.z0) * 0.5 * S)

  // A loose cable hanging off the wreck's nose: sways gently.
  const cablePivot = new Group()
  cablePivot.position.set(B.x - 2.4 * S, (1.9 + BUS.lift) * S, B.z + 12.3 * S)
  cablePivot.scale.setScalar(S)
  const curve = new CatmullRomCurve3([new Vector3(0, 0, 0), new Vector3(0.1, -0.5, 0.25), new Vector3(-0.05, -1.1, 0.3), new Vector3(0.05, -1.5, 0.15)])
  const cable = new Mesh(new TubeGeometry(curve, 16, 0.035, 5), mat('#2a2522', { roughness: 0.8 }))
  cable.castShadow = true
  cablePivot.add(cable)
  root.add(cablePivot)

  // Dust drifting in the light of the bay (counts follow the quality preset).
  const dust = createEmitter(scene, {
    count: 90,
    life: 6,
    origin: { x: O.x + G.x, y: 3.2, z: O.z + G.z + 1 },
    spread: [30, 5.5, 22],
    vel: [0.05, 0.08, 0.02],
    velRand: [0.08, 0.06, 0.08],
    sway: 0.4,
    size: 0.035,
    colorA: '#fff2d6',
    colorB: '#cbb79a',
    glow: 0.45,
  })
  objects.push(dust.points)

  const api = {
    objects,
    root,
    wreck,
    wreckCollider,
    dust: dust.points,
    // Set-local -> world.
    world(x, z) {
      return { x: O.x + x, z: O.z + z }
    },
    setVisible(on) {
      for (const o of objects) o.visible = on
    },
    setDetail(p) {
      props.visible = p.detail > 0
      cablePivot.visible = p.detail > 0
      const k = 0.4 + 0.6 * p.detail
      woods.trunks.count = Math.round(woods.max.n * k)
      woods.pines.count = Math.round(woods.max.nP * k)
      woods.rounds.count = Math.round(woods.max.nR * k)
      woods.trunks.castShadow = woods.pines.castShadow = woods.rounds.castShadow = p.detail > 0.4
      fence.mesh.castShadow = p.detail > 0.4
    },
    // Lift (1) or lower (0) the gate boom; eases toward it.
    setGate(open, dt) {
      gate.open += (open - gate.open) * Math.min(1, dt * 2.5)
      gate.arm.rotation.z = -gate.open * 1.35
    },
    update(time) {
      cablePivot.rotation.z = Math.sin(time * 0.9) * 0.08
      cablePivot.rotation.x = Math.sin(time * 0.63 + 1) * 0.05
      // One tired tube stutters now and then (a deterministic pattern, no random jitter).
      const f = Math.sin(time * 1.3) * Math.sin(time * 0.37 + 2)
      tubes[4].visible = !(f > 0.86 && Math.sin(time * 31) > 0)
    },
  }
  api.setDetail(preset)
  return api
}
