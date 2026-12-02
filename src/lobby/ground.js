import {
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshLambertMaterial,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { YARD } from '../config.js'
import { RAPIER, addFixed } from '../physics.js'
import { solidBox } from '../propkit.js'
import { mulberry32 } from '../textures.js'
import { canvasTexture, mat, signText } from './kit.js'

// The yard floor (asphalt + paint), the grass and hills around it, trees,
// the chain-link perimeter fence with barbed wire, and the clouds.
// Depth layering (never coplanar): grass y=-0.06, asphalt y=0, skid marks
// +0.006, paint +0.012, painted text +0.016; every decal also uses
// polygonOffset so it wins the depth test even far away.

function paintAsphalt(size = 512, seed = 77) {
  const rand = mulberry32(seed)
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')
  const img = ctx.createImageData(size, size)
  // Low-frequency patches (value noise on a 8x8 lattice, wrapped) + per-pixel grit.
  const L = 8
  const lattice = Array.from({ length: L * L }, () => rand())
  const at = (x, y) => lattice[((y % L) + L) % L * L + (((x % L) + L) % L)]
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * L
      const fy = (y / size) * L
      const ix = Math.floor(fx)
      const iy = Math.floor(fy)
      const tx = fx - ix
      const ty = fy - iy
      const sx = tx * tx * (3 - 2 * tx)
      const sy = ty * ty * (3 - 2 * ty)
      const v = (at(ix, iy) * (1 - sx) + at(ix + 1, iy) * sx) * (1 - sy) + (at(ix, iy + 1) * (1 - sx) + at(ix + 1, iy + 1) * sx) * sy
      const grit = rand()
      let g = 54 + v * 16 + (grit - 0.5) * 22
      if (grit > 0.985) g += 38 // light aggregate stones
      const i = (y * size + x) * 4
      img.data[i] = g
      img.data[i + 1] = g + 1
      img.data[i + 2] = g + 5
      img.data[i + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
  // Hairline cracks.
  ctx.strokeStyle = 'rgba(20,21,24,0.55)'
  ctx.lineWidth = 1.2
  for (let k = 0; k < 7; k++) {
    let x = rand() * size
    let y = rand() * size
    let a = rand() * Math.PI * 2
    ctx.beginPath()
    ctx.moveTo(x, y)
    for (let s = 0; s < 14; s++) {
      a += (rand() - 0.5) * 1.1
      x += Math.cos(a) * 7
      y += Math.sin(a) * 7
      ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
  return c
}

function paintGrassTex(size = 256, seed = 31) {
  const rand = mulberry32(seed)
  const c = document.createElement('canvas')
  c.width = c.height = size
  const ctx = c.getContext('2d')
  ctx.fillStyle = '#5f9e3c'
  ctx.fillRect(0, 0, size, size)
  for (let i = 0; i < 2600; i++) {
    const g = 120 + rand() * 70
    ctx.fillStyle = `rgba(${g * 0.45},${g},${g * 0.3},0.5)`
    ctx.fillRect(rand() * size, rand() * size, 1.5, 2 + rand() * 3)
  }
  return c
}

// A canvas texture that repeats.
function tiled(canvas, repeatX, repeatY = repeatX, srgb = true) {
  const t = new CanvasTexture(canvas)
  t.wrapS = t.wrapT = RepeatWrapping
  t.repeat.set(repeatX, repeatY)
  t.anisotropy = 8
  if (srgb) t.colorSpace = SRGBColorSpace
  return t
}

const decalMat = (color, factor, extra = {}) =>
  new MeshStandardMaterial({ color, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: factor, polygonOffsetUnits: factor, ...extra })

// Flat quad on the ground, as geometry (merged later). Centre (x, z), size (w, d), yaw.
function flatQuad(x, y, z, w, d, yaw = 0) {
  const g = new PlaneGeometry(w, d)
  g.rotateX(-Math.PI / 2)
  g.rotateY(yaw)
  g.translate(x, y, z)
  return g
}

function buildPaint(root) {
  const white = []
  const yellow = []
  const Y = 0.012
  // Yellow curb lines along the walkways in front of the buildings (west + east sides).
  for (const x of [-38, 38]) yellow.push(flatQuad(x, Y, -6, 0.28, 90))
  // A yellow line framing the pad area.
  yellow.push(flatQuad(0, Y, -33, 96, 0.28))
  // White lane dashes running north to the pads and toward the gate.
  for (let z = -28; z <= 58; z += 6) white.push(flatQuad(0, Y, z, 0.3, 3))
  // Parking bays in front of the garage.
  for (let i = 0; i < 4; i++) white.push(flatQuad(30, Y, 2 + i * 5, 7, 0.22))
  // Zebra crossing before the gate.
  for (let i = -5; i <= 5; i++) white.push(flatQuad(i * 1.3, Y, 56, 0.7, 4))
  // Pad lane separators.
  for (let i = -3; i <= 3; i++) white.push(flatQuad(i * 16 + 8, Y, -41, 0.25, 8))
  root.add(new Mesh(mergeGeometries(white), decalMat('#e9ecef', -2)))
  root.add(new Mesh(mergeGeometries(yellow), decalMat('#f2c21b', -2)))
  for (const m of root.children.slice(-2)) m.receiveShadow = true

  // Big painted "LINE UP" lettering in front of the pads, like a road marking.
  const tex = canvasTexture(1024, 192, (ctx, w, h) => signText(ctx, 'L I N E   U P', w / 2, h / 2, 150, { fill: 'rgba(110,235,90,0.92)', stroke: 'rgba(0,0,0,0)', line: 0 }))
  const play = new Mesh(new PlaneGeometry(16, 3), decalMat('#ffffff', -3, { map: tex, transparent: true, depthWrite: false }))
  play.rotation.x = -Math.PI / 2
  play.position.set(0, 0.016, -27)
  play.receiveShadow = true
  root.add(play)

  // Tyre skid marks (curved dark strokes), one shared texture.
  const skid = canvasTexture(256, 256, (ctx, w, h) => {
    const rand = mulberry32(9)
    ctx.lineCap = 'round'
    for (let k = 0; k < 2; k++) {
      ctx.strokeStyle = 'rgba(14,14,16,0.5)'
      ctx.lineWidth = 16
      ctx.beginPath()
      const off = k * 34
      ctx.moveTo(30 + off, 250)
      ctx.bezierCurveTo(60 + off, 150 + rand() * 20, 140 + off, 90, 230, 20 + off)
      ctx.stroke()
    }
  })
  const skidGeos = []
  const rand = mulberry32(12)
  for (let i = 0; i < 9; i++) skidGeos.push(flatQuad(-30 + rand() * 60, 0.006, -20 + rand() * 70, 9, 9, rand() * Math.PI * 2))
  const skids = new Mesh(mergeGeometries(skidGeos), decalMat('#ffffff', -1, { map: skid, transparent: true, depthWrite: false }))
  skids.receiveShadow = true
  root.add(skids)
}

// Chain-link texture: diamond mesh on transparent (alphaTest, so no sorting issues).
function chainLinkTexture() {
  const t = canvasTexture(64, 64, (ctx, w, h) => {
    ctx.strokeStyle = '#b8bec6'
    ctx.lineWidth = 3
    ctx.beginPath()
    ctx.moveTo(0, h / 2)
    ctx.lineTo(w / 2, 0)
    ctx.lineTo(w, h / 2)
    ctx.lineTo(w / 2, h)
    ctx.closePath()
    ctx.stroke()
  })
  t.wrapS = t.wrapT = RepeatWrapping
  return t
}

// Fence along polyline segments [[ax, az, bx, bz], ...] (world metres; the workshop reuses it).
export function buildFence(root, segments, detail) {
  const H = YARD.fenceHeight
  const meshGeos = []
  const postPositions = []
  for (const [ax, az, bx, bz] of segments) {
    const len = Math.hypot(bx - ax, bz - az)
    const yaw = Math.atan2(-(bz - az), bx - ax)
    const g = new PlaneGeometry(len, H - 0.4)
    // Repeat the mesh pattern by length without a per-segment material.
    const uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (len / 0.7), uv.getY(i) * ((H - 0.4) / 0.7))
    g.rotateY(yaw)
    g.translate((ax + bx) / 2, (H - 0.4) / 2 + 0.2, (az + bz) / 2)
    meshGeos.push(g)
    const n = Math.max(1, Math.round(len / 4))
    for (let i = 0; i <= n; i++) postPositions.push([ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, yaw])
    // Collider: a thin wall a bit taller than a jump.
    solidBox(len / 2, 3, 0.15, (ax + bx) / 2, 3, (az + bz) / 2, yaw)
  }
  const mesh = new Mesh(
    mergeGeometries(meshGeos),
    new MeshStandardMaterial({ map: chainLinkTexture(), alphaTest: 0.5, side: DoubleSide, roughness: 0.5, metalness: 0.6 }),
  )
  mesh.castShadow = detail > 0
  root.add(mesh)

  // Posts + angled barbed-wire arms, instanced.
  const steel = mat('#8e949c', { roughness: 0.45, metalness: 0.7 })
  const posts = new InstancedMesh(new CylinderGeometry(0.07, 0.07, H, 8), steel, postPositions.length)
  const arms = new InstancedMesh(new CylinderGeometry(0.04, 0.04, 1.1, 6), steel, postPositions.length)
  const m4 = new Matrix4()
  const e = new Object3D()
  postPositions.forEach(([x, z, yaw], i) => {
    posts.setMatrixAt(i, m4.makeTranslation(x, H / 2, z))
    e.position.set(x, H + 0.35, z)
    e.rotation.set(0, yaw, 0)
    e.rotateX(-0.6) // leans outward/inward: both read as a prison fence
    e.updateMatrix()
    arms.setMatrixAt(i, e.matrix)
  })
  posts.castShadow = arms.castShadow = true
  root.add(posts, arms)

  // Three barbed wires along the arms + a razor coil on top (coil only with detail).
  const wireGeos = []
  for (const [ax, az, bx, bz] of segments) {
    const len = Math.hypot(bx - ax, bz - az)
    const yaw = Math.atan2(-(bz - az), bx - ax)
    for (let k = 0; k < 3; k++) {
      const g = new CylinderGeometry(0.018, 0.018, len, 4, 1, true)
      g.rotateZ(Math.PI / 2)
      g.translate(0, H + 0.08 + k * 0.28, -0.18 - k * 0.2)
      g.rotateY(yaw)
      g.translate((ax + bx) / 2, 0, (az + bz) / 2)
      wireGeos.push(g)
    }
  }
  const wires = new Mesh(mergeGeometries(wireGeos), steel)
  root.add(wires)
  return { mesh, posts, arms, wires }
}

// Low-poly trees outside the fence, instanced: trunk + two foliage blobs.
function buildTrees(root, count, seed = 5) {
  const rand = mulberry32(seed)
  const trunkGeo = new CylinderGeometry(0.25, 0.35, 3, 7)
  trunkGeo.translate(0, 1.5, 0)
  const leafGeo = new IcosahedronGeometry(1.8, 1)
  const trunks = new InstancedMesh(trunkGeo, new MeshLambertMaterial({ color: '#6b4a2e' }), count)
  const leaves = new InstancedMesh(leafGeo, new MeshStandardMaterial({ color: '#3f8f3a', roughness: 0.9, flatShading: true }), count * 2)
  const e = new Object3D()
  const tint = new Color()
  let placed = 0
  for (let i = 0; i < count * 4 && placed < count; i++) {
    const x = -160 + rand() * 320
    const z = -170 + rand() * 330
    // Outside the yard (with a margin) and not behind the prison wall's building block.
    if (x > YARD.minX - 6 && x < YARD.maxX + 6 && z > YARD.minZ - 6 && z < YARD.maxZ + 45) continue
    const s = 0.8 + rand() * 0.9
    e.position.set(x, -0.06, z)
    e.rotation.set(0, rand() * 6.28, 0)
    e.scale.set(s, s, s)
    e.updateMatrix()
    trunks.setMatrixAt(placed, e.matrix)
    for (let k = 0; k < 2; k++) {
      e.position.set(x + (k ? 0.6 : -0.4) * s, (3.4 + k * 1.3) * s, z + (k ? -0.3 : 0.4) * s)
      e.scale.setScalar(s * (k ? 0.85 : 1.1))
      e.updateMatrix()
      leaves.setMatrixAt(placed * 2 + k, e.matrix)
      leaves.setColorAt(placed * 2 + k, tint.setHSL(0.27 + rand() * 0.06, 0.45, 0.32 + rand() * 0.1))
    }
    placed++
  }
  trunks.count = placed
  leaves.count = placed * 2
  trunks.castShadow = leaves.castShadow = true
  root.add(trunks, leaves)
  return { trunks, leaves, max: placed }
}

// Rolling hills and a couple of mountains on the horizon (fogged).
function buildHills(root) {
  const rand = mulberry32(21)
  const hillMat = new MeshLambertMaterial({ color: '#6aa84f' })
  const farMat = new MeshLambertMaterial({ color: '#7fa7a0' })
  const geo = new IcosahedronGeometry(1, 2)
  for (let i = 0; i < 16; i++) {
    const a = rand() * Math.PI * 2
    const d = 210 + rand() * 120
    const r = 50 + rand() * 60
    const m = new Mesh(geo, i % 3 === 0 ? farMat : hillMat)
    m.scale.set(r, r * (0.25 + rand() * 0.25), r * (0.8 + rand() * 0.4))
    m.position.set(Math.cos(a) * d, -r * 0.12, Math.sin(a) * d)
    root.add(m)
  }
  // Pyramid-ish mountain behind the pads, like the hazy peak on the skyline.
  const peak = new Mesh(new CylinderGeometry(0, 120, 70, 4, 1), farMat)
  peak.position.set(-60, 30, -340)
  peak.rotation.y = 0.5
  root.add(peak)
}

function buildClouds(root) {
  const rand = mulberry32(2024)
  const geo = new IcosahedronGeometry(1, 2)
  const m = new MeshLambertMaterial({ color: '#ffffff', emissive: '#dcebff', emissiveIntensity: 0.6, fog: false })
  const puffs = []
  for (let i = 0; i < 16; i++) {
    const ang = rand() * Math.PI * 2
    const dist = 260 + rand() * 160
    const cx = Math.cos(ang) * dist
    const cz = Math.sin(ang) * dist
    const cy = 70 + rand() * 60
    const n = 4 + Math.floor(rand() * 3)
    const len = 22 + rand() * 20
    for (let p = 0; p < n; p++) {
      const t = p / (n - 1) - 0.5
      const r = (1 - Math.abs(t) * 1.1) * (8 + rand() * 5)
      const g = geo.clone()
      g.scale(r, r * 0.8, r)
      // Along the tangent so each cloud is seen side-on from the yard.
      g.translate(cx - Math.sin(ang) * t * len, cy + rand() * 3, cz + Math.cos(ang) * t * len)
      puffs.push(g)
    }
  }
  const clouds = new Mesh(mergeGeometries(puffs), m) // one draw call for the whole sky
  root.add(clouds)
}

export function buildGround(scene, preset) {
  const root = new Group()
  scene.add(root)

  // Asphalt yard (a thin slab: its top at y=0; the sides are hidden by the grass).
  const asphaltCanvas = paintAsphalt()
  const w = YARD.maxX - YARD.minX + 4
  const d = YARD.maxZ - YARD.minZ + 4
  const asphaltMat = new MeshStandardMaterial({
    map: tiled(asphaltCanvas, w / YARD.asphaltTile, d / YARD.asphaltTile),
    bumpMap: tiled(asphaltCanvas, w / YARD.asphaltTile, d / YARD.asphaltTile, false),
    bumpScale: 1.2,
    roughness: 0.92,
  })
  const yard = new Mesh(new PlaneGeometry(w, d), asphaltMat)
  yard.rotation.x = -Math.PI / 2
  yard.position.set((YARD.minX + YARD.maxX) / 2, 0, (YARD.minZ + YARD.maxZ) / 2)
  yard.receiveShadow = true
  root.add(yard)

  // Grass beyond the fence.
  const grass = new Mesh(
    new PlaneGeometry(1400, 1400),
    new MeshLambertMaterial({ map: tiled(paintGrassTex(), 1400 / 10), polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 }),
  )
  grass.rotation.x = -Math.PI / 2
  grass.position.y = -0.06
  grass.receiveShadow = true
  root.add(grass)

  // Floor collider (a big box whose top is y=0).
  addFixed(RAPIER.ColliderDesc.cuboid(400, 1, 400), { x: 0, y: -1, z: 0 }, null, { friction: 0.9 })

  buildPaint(root)
  const { minX, maxX, minZ, maxZ } = YARD
  const fence = buildFence(
    root,
    [
      [minX, maxZ, minX, minZ],
      [minX, minZ, maxX, minZ],
      [maxX, minZ, maxX, maxZ],
    ],
    preset.detail,
  )
  const trees = buildTrees(root, 140)
  buildHills(root)
  buildClouds(root)

  return {
    // Fewer trees and no fence shadows on the lower presets.
    setDetail(p) {
      trees.trunks.count = Math.round(trees.max * (0.45 + 0.55 * p.detail))
      trees.leaves.count = trees.trunks.count * 2
      trees.trunks.castShadow = trees.leaves.castShadow = p.detail > 0.4
      fence.mesh.castShadow = p.detail > 0.4
    },
  }
}

