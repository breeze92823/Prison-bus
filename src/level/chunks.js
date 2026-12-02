import { BufferAttribute, BufferGeometry, Group, InstancedMesh, Matrix4, Mesh, Object3D, Color, Quaternion, Vector3 } from 'three'
import { FOG, POTHOLES, ROADSIDE, STREAM, TERRAIN, TRIP } from '../config.js'
import { bankAt, centerX, chunkCount, chunkIndex, chunkRand, chunkStart, featuresIn, landY, lotZone, potholesIn, roadEnd, sideZone, roadSurfaceY, roadY } from './routepath.js'
import { PROP_BUILDERS } from './routeprops.js'
import { railAt } from './roadplan.js'
import { areaNum, areaPlant, areaRGB } from './areas.js'
import { createRoadside } from './roadside.js'
import { clearObstacles, setObstacles } from './obstacles.js'

// Chunk streaming: the road is cut into STREAM.chunk-metre chunks and only a
// window around the focus (the bus, or the player on foot) is live. A fixed pool
// of slots is created once; loading a chunk rewrites a slot's buffers in place
// (no allocation, no dispose), so memory stays flat however long the road is.
//
// Draw calls: one mesh per chunk per kind would cost ~8 calls a chunk, more than
// the old one-shot road. So every kind is ONE mesh shared by the whole pool, in
// which each slot owns a fixed block: the road ribbon and the rail beams (a block
// of strips each), posts and the plant meshes (a block of instances each; what
// grows comes from the area, areas.js), plus the land: a height grid per slot (dense near the road, following
// its bends, coarse out to the valley walls). A released slot's block
// is collapsed / parked (degenerate, never rasterised). These meshes live in
// `near`, a group anchored at the window's first chunk and re-anchored when the
// window moves, so vertex and instance floats stay small whatever the chunk index.
//
// Roadside props (gantries, the prison) come from routeprops.js builders when
// their chunk loads and are disposed when it unloads; they sit in the slot's own
// group at chunkStart(i). Props beyond the fog are not drawn.
const G = TRIP.gate
const C = STREAM.chunk
const STEP = 4 // m between ribbon rows (C is a multiple of 4, 8 and 16, so rows, posts and the road texture line up across seams)
const ROWS = C / STEP + 1
const POST_GAP = 8
const POSTS = (C / POST_GAP) * 2 // per slot, both sides
const TREES = STREAM.treesPerChunk
const HOLES = POTHOLES.max
const LAND_Z0 = 300 // route z where the land starts (the workshop's own grass square ends there)
const LAND_STEP = TERRAIN.rowStep
const LAND_ROWS = C / LAND_STEP + 1
const LAND_COLS = [...TERRAIN.cols.map((c) => -c).reverse(), ...TERRAIN.cols]
const NC = LAND_COLS.length
const LAND_V = LAND_ROWS * NC // vertices per slot
const TEX_MEAN = 0.81 // the neutral grass texture's mean (linear): area colours are divided by it
const VERGE = new Color(ROADSIDE.verge)
const RK = ROADSIDE.k // rails and posts scale with the road
const ROAD_TILE = 64 // m of road per asphalt texture repeat (C is a multiple of it)
const RAIL_Z0 = G.z + 6
const RAIL_Z1 = roadEnd - 24
const TREE_Z0 = G.z + 30
const TREE_Z1 = roadEnd - 90
// Chunk indices that get built: the road's chunks plus one plain tail chunk past
// the prison, so the land does not stop at the horizon.
const LAST = chunkCount
const DRAW = FOG.far + STREAM.drawPad // m from the focus past which everything is fully fogged

// Scale-0 matrix: a hidden instance (degenerate, never rasterised).
const PARKED = new Matrix4().makeScale(0, 0, 0)
const e = new Object3D()
const tint = new Color()
const props = []

const slope = (z) => centerX(z + 0.5) - centerX(z - 0.5)
const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

function ribbonGeometry(rows, strips) {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(rows * strips * 2 * 3), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(rows * strips * 2 * 3), 3))
  const idx = []
  for (let s = 0; s < strips; s++) {
    for (let i = 1; i < rows; i++) {
      const a = (s * rows + i - 1) * 2
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
  }
  g.setIndex(idx)
  return g
}

// shared: { roadMat, railMat, postMat, trunkMat, leafMat, rockMat, grassMat, trunkGeo, pineGeo, roundGeo, deadGeo, cactusGeo, bushGeo, rockGeo, postGeo }
export function createStreamer(root, shared, preset) {
  const SLOTS = STREAM.behind + STREAM.ahead + 2
  let detail = preset
  let thin = 1 // fraction of trees drawn (from detail)
  let base = 0 // chunk index `near` is anchored at
  let first = 0
  let last = -1
  let fills = 0
  let lastMs = 0
  let maxMs = 0

  // --- Shared (pool-wide) meshes ---
  const near = new Group()
  near.position.z = chunkStart(base)
  root.add(near)
  const shadowy = []
  const inst = (geo, mat, per, castShadow) => {
    const m = new InstancedMesh(geo, mat, per * SLOTS)
    for (let j = 0; j < per * SLOTS; j++) m.setMatrixAt(j, PARKED)
    m.frustumCulled = false // spans the whole window; it is always in view anyway
    if (castShadow) shadowy.push(m)
    near.add(m)
    return m
  }
  const posts = inst(shared.postGeo, shared.postMat, POSTS, false)
  const trunks = inst(shared.trunkGeo, shared.trunkMat, TREES, true)
  const pines = inst(shared.pineGeo, shared.leafMat, TREES, true)
  const rounds = inst(shared.roundGeo, shared.leafMat, TREES, true)
  const deads = inst(shared.deadGeo, shared.trunkMat, TREES, true)
  const cacti = inst(shared.cactusGeo, shared.leafMat, TREES, true)
  const bushes = inst(shared.bushGeo, shared.leafMat, TREES, false)
  const rocks = inst(shared.rockGeo, shared.rockMat, TREES, false)
  for (const m of [pines, rounds, cacti, bushes, rocks]) m.setColorAt(0, tint.set('#ffffff')) // creates instanceColor once
  // One mesh per plant kind, in areas.js PLANT_KINDS order: pine, round, dead, cactus, bush, rock.
  const plantMesh = [pines, rounds, deads, cacti, bushes, rocks]
  const plants = [trunks, ...plantMesh]
  // Lane paint, reflector posts, signs, utility poles, fences (roadside.js).
  const side = createRoadside(near, inst, SLOTS)
  // Pothole decals (routepath.js potholesIn), lying on the road surface.
  const holes = inst(shared.potholeGeo, shared.potholeMat, HOLES, false)
  holes.receiveShadow = true
  holes.renderOrder = 1
  const instanced = [posts, holes, ...plants, ...side.instanced]
  const PER = [POSTS, HOLES, ...plants.map(() => TREES), ...side.per] // instances per slot, same order

  // Land: a LAND_ROWS x NC height grid per slot (vertex-coloured grass, UVs in metres).
  const landGeo = new BufferGeometry()
  landGeo.setAttribute('position', new BufferAttribute(new Float32Array(SLOTS * LAND_V * 3), 3))
  landGeo.setAttribute('normal', new BufferAttribute(new Float32Array(SLOTS * LAND_V * 3), 3))
  landGeo.setAttribute('color', new BufferAttribute(new Float32Array(SLOTS * LAND_V * 3).fill(1), 3))
  landGeo.setAttribute('uv', new BufferAttribute(new Float32Array(SLOTS * LAND_V * 2), 2))
  {
    const idx = []
    for (let s = 0; s < SLOTS; s++) {
      for (let r = 1; r < LAND_ROWS; r++) {
        for (let c = 1; c < NC; c++) {
          const a = s * LAND_V + (r - 1) * NC + c - 1
          idx.push(a, a + NC, a + 1, a + 1, a + NC, a + NC + 1)
        }
      }
    }
    landGeo.setIndex(idx)
  }
  const land = new Mesh(landGeo, shared.grassMat)
  land.receiveShadow = true
  land.frustumCulled = false
  near.add(land)

  // Road ribbon (one strip per slot) and rail beams (two strips per slot).
  const roadGeo = ribbonGeometry(ROWS, SLOTS)
  roadGeo.setAttribute('uv', new BufferAttribute(new Float32Array(ROWS * SLOTS * 2 * 2), 2))
  const rn = roadGeo.attributes.normal.array
  for (let k = 1; k < rn.length; k += 3) rn[k] = 1 // flat road: normals up
  const road = new Mesh(roadGeo, shared.roadMat)
  road.receiveShadow = true
  road.frustumCulled = false
  const railGeo = ribbonGeometry(ROWS, SLOTS * 2)
  const rail = new Mesh(railGeo, shared.railMat)
  rail.frustumCulled = false
  near.add(road, rail)
  const strips = [roadGeo.attributes.position, railGeo.attributes.position, landGeo.attributes.position, ...side.strips] // re-anchored with the instances

  // --- Slots: a chunk index, its blocks in the shared meshes, its props ---
  const slots = []
  for (let s = 0; s < SLOTS; s++) {
    const group = new Group()
    group.visible = false
    root.add(group)
    slots.push({ index: s, chunk: -1, group, props: [] })
  }

  // --- Fill functions: (slot, i) -> rewrite the slot's buffers for chunk i ---
  function fillRoad(slot, i) {
    const cs = chunkStart(i)
    const z0 = nearZ()
    const half = TRIP.roadHalf + TRIP.shoulder
    const pos = roadGeo.attributes.position
    const nrm = roadGeo.attributes.normal
    const uv = roadGeo.attributes.uv
    const p = pos.array
    const q = nrm.array
    const t = uv.array
    // Past the road end every row clamps to roadEnd: a zero-area strip.
    for (let r = 0; r < ROWS; r++) {
      const z = Math.min(roadEnd, Math.max(G.z, cs + r * STEP))
      const x = centerX(z)
      const dx = slope(z)
      const n = Math.hypot(dx, 1)
      const nx = 1 / n
      const nz = -dx / n
      const lz = z - z0
      const row = slot.index * ROWS + r
      const o = row * 6
      const y = roadY(z) + 0.02
      const bank = bankAt(z)
      p[o] = x - nx * half
      p[o + 1] = y - bank * half
      p[o + 2] = lz - nz * half
      p[o + 3] = x + nx * half
      p[o + 4] = y + bank * half
      p[o + 5] = lz + nz * half
      // Up the slope: the climb along the road plus the bank across it.
      const g = (roadY(z + 1) - roadY(z - 1)) / 2
      const gx = (g * dx) / n + bank * nx
      const gz = g / n + bank * nz
      const gl = Math.hypot(gx, 1, gz)
      q[o] = q[o + 3] = -gx / gl
      q[o + 1] = q[o + 4] = 1 / gl
      q[o + 2] = q[o + 5] = -gz / gl
      // 1 texture repeat per ROAD_TILE m from the chunk start; C is a multiple of it so v lines up at the seams.
      const v = (z - cs) / ROAD_TILE
      t[row * 4] = 0
      t[row * 4 + 1] = v
      t[row * 4 + 2] = 1
      t[row * 4 + 3] = v
    }
    pos.needsUpdate = nrm.needsUpdate = uv.needsUpdate = true
  }

  // Rail beams (two-sided strips) where roadplan.js wants them: on drops, outside sharp
  // bends and round gantries. A row without rail pulls the beam down to the ground, so
  // each run ends in a sloped terminal and the stretches between collapse to nothing.
  function fillRails(slot, i) {
    const cs = chunkStart(i)
    const z0 = nearZ()
    const p = railGeo.attributes.position.array
    const nr = railGeo.attributes.normal.array
    for (let s = 0; s < 2; s++) {
      const sd = s ? 1 : -1
      const off = sd * TRIP.rail
      for (let r = 0; r < ROWS; r++) {
        const z = Math.min(RAIL_Z1, Math.max(RAIL_Z0, cs + r * STEP))
        const dx = slope(z)
        const n = Math.hypot(dx, 1)
        const x = centerX(z) + off / n
        const lz = z - z0 - (dx * off) / n
        const o = ((slot.index * 2 + s) * ROWS + r) * 6
        const y = roadSurfaceY(z, off)
        const on = z > RAIL_Z0 && z < RAIL_Z1 && railAt(z, sd)
        p[o] = p[o + 3] = x
        p[o + 1] = on ? y + 0.55 * RK : y - 0.05
        p[o + 4] = on ? y + 0.85 * RK : y - 0.05
        p[o + 2] = p[o + 5] = lz
        // Same facing computeVertexNormals gave the one-shot build (the material is two-sided).
        nr[o] = nr[o + 3] = -1 / n
        nr[o + 1] = nr[o + 4] = 0
        nr[o + 2] = nr[o + 5] = dx / n
      }
    }
    railGeo.attributes.position.needsUpdate = railGeo.attributes.normal.needsUpdate = true
  }

  // The land under chunk i: rows every LAND_STEP m, columns at LAND_COLS across the
  // road (square to it near the road, easing to plain x far out so the wide grid
  // never folds on the inside of a bend). Rows before LAND_Z0 collapse onto it.
  function fillLand(slot, i) {
    const cs = chunkStart(i)
    const z0 = nearZ()
    const pos = landGeo.attributes.position.array
    const nrm = landGeo.attributes.normal.array
    const col = landGeo.attributes.color.array
    const uv = landGeo.attributes.uv.array
    const T = TERRAIN.tile
    for (let r = 0; r < LAND_ROWS; r++) {
      const z = Math.max(LAND_Z0, cs + r * LAND_STEP)
      const cx = centerX(z)
      const dx = slope(z)
      const n = Math.hypot(dx, 1)
      areaRGB(z, 'groundRGB', GROUND)
      areaRGB(z, 'steepRGB', STEEP)
      for (let c = 0; c < NC; c++) {
        const off = LAND_COLS[c]
        const w = smooth(20, 150, Math.abs(off))
        let ax = (1 - w) / n + w
        let az = (-(1 - w) * dx) / n
        const al = Math.hypot(ax, az)
        ax /= al
        az /= al
        const x = cx + ax * off
        const zz = z + az * off
        const y = landY(x, zz)
        const hx = (landY(x + 1, zz) - landY(x - 1, zz)) / 2
        const hz = (landY(x, zz + 1) - landY(x, zz - 1)) / 2
        const hl = Math.hypot(hx, 1, hz)
        const v = slot.index * LAND_V + r * NC + c
        const o = v * 3
        pos[o] = x
        pos[o + 1] = y
        pos[o + 2] = zz - z0
        nrm[o] = -hx / hl
        nrm[o + 1] = 1 / hl
        nrm[o + 2] = -hz / hl
        // The area's ground (grass, sand, dry grass); steep faces turn to its dirt or rock;
        // broad patches vary it a little; a worn gravel verge beside the road.
        const st = smooth(0.12, 0.42, 1 - 1 / hl)
        const patch = (0.95 + 0.07 * Math.sin(x * 0.031 + Math.sin(zz * 0.017) * 2) * Math.sin(zz * 0.023)) / TEX_MEAN
        const vg = Math.abs(off) <= TERRAIN.flat + 0.5 ? 0.75 : 0
        for (let k = 0; k < 3; k++) {
          const g = GROUND[k] * patch
          col[o + k] = (g + (STEEP[k] / TEX_MEAN - g) * st) * (1 - vg) + (VERGE[RGB[k]] / TEX_MEAN) * vg
        }
        // C is a multiple of the tile, so v lines up across chunk seams.
        uv[v * 2] = x / T
        uv[v * 2 + 1] = (zz - cs) / T
      }
    }
    const A = landGeo.attributes
    A.position.needsUpdate = A.normal.needsUpdate = A.color.needsUpdate = A.uv.needsUpdate = true
  }

  // Instance z is relative to the `near` anchor.
  const nearZ = () => chunkStart(base)
  const GROUND = [0, 0, 0]
  const STEEP = [0, 0, 0]
  const RGB = ['r', 'g', 'b']

  function fillPosts(slot, i) {
    const cs = chunkStart(i)
    const z0 = nearZ()
    const at = slot.index * POSTS
    let n = 0
    let z = RAIL_Z0 + POST_GAP * Math.max(0, Math.ceil((cs - RAIL_Z0) / POST_GAP))
    for (; z < cs + C && z < RAIL_Z1; z += POST_GAP) {
      const dx = slope(z)
      const len = Math.hypot(dx, 1)
      for (let s = -1; s <= 1; s += 2) {
        if (!railAt(z, s)) continue
        // Posts stand just behind the beam so they never share a face with it.
        const u = s * (TRIP.rail + 0.1)
        e.position.set(centerX(z) + u / len, roadSurfaceY(z, u), z - z0 - (dx * u) / len)
        e.rotation.set(0, 0, 0)
        e.scale.setScalar(RK)
        e.updateMatrix()
        posts.setMatrixAt(at + n++, e.matrix)
      }
    }
    for (; n < POSTS; n++) posts.setMatrixAt(at + n, PARKED)
    posts.instanceMatrix.needsUpdate = true
  }

  // Potholes: one decal per hole, tilted to the road's grade and bank there.
  const UP = new Vector3(0, 1, 0)
  const nrm = new Vector3()
  const qTilt = new Quaternion()
  const qSpin = new Quaternion()
  function fillHoles(slot, i) {
    const z0 = nearZ()
    const at = slot.index * HOLES
    const list = potholesIn(i)
    let n = 0
    for (const h of list) {
      if (n >= HOLES) break
      const g = (roadY(h.z + 1) - roadY(h.z - 1)) / 2
      const bank = bankAt(h.z)
      const dx = slope(h.z)
      const len = Math.hypot(dx, 1)
      // Up the slope: the climb along the road plus the bank across it (as fillRoad).
      nrm.set(-((g * dx) / len + bank / len), 1, -(g / len - (bank * dx) / len)).normalize()
      qTilt.setFromUnitVectors(UP, nrm)
      qSpin.setFromAxisAngle(UP, h.rot)
      e.quaternion.copy(qTilt).multiply(qSpin)
      e.position.set(h.x, roadSurfaceY(h.z, h.u) + 0.035, h.z - z0)
      e.scale.setScalar(h.r / shared.holeIn)
      e.updateMatrix()
      holes.setMatrixAt(at + n++, e.matrix)
    }
    for (; n < HOLES; n++) holes.setMatrixAt(at + n, PARKED)
    holes.instanceMatrix.needsUpdate = true
    e.quaternion.identity()
  }

  // Plants: TREES random draws per chunk (always the same for a chunk; every draw
  // takes the same randoms whether it grows or not, so the stream never shifts).
  // The area decides how many grow (density), how far out (spread) and what
  // (areaPlant: across a blend the two areas' plants mix). The first `thin` of the
  // draws are used, so lower detail thins them evenly.
  // Per kind (PLANT_KINDS order): scale range, extra metres nearer the road it may stand, trunk?
  const KIND = [
    { s0: 0.8, s1: 0.8, near: 0, trunk: true }, // pine
    { s0: 0.8, s1: 0.8, near: 0, trunk: true }, // round
    { s0: 0.75, s1: 0.6, near: 0, trunk: false }, // dead
    { s0: 0.7, s1: 0.6, near: 1, trunk: false }, // cactus
    { s0: 0.6, s1: 0.9, near: 2, trunk: false }, // bush
    { s0: 0.5, s1: 1.6, near: 2, trunk: false }, // rock
  ]
  const count = [0, 0, 0, 0, 0, 0]
  // Collision radius per unit scale, PLANT_KINDS order (bushes: none, the bus flattens them).
  const SOLID_R = [0.5, 0.5, 0.35, 0.45, 0, 0.95]
  const solid = []
  const RCOL = [0, 0, 0]
  function fillTrees(slot, i) {
    const rand = chunkRand(i, 1)
    const cs = chunkStart(i)
    const z0 = nearZ()
    const at = slot.index * TREES
    const show = Math.round(TREES * thin)
    let nT = 0
    count.fill(0)
    solid.length = 0
    for (let k = 0; k < TREES; k++) {
      const z = cs + rand() * C
      const side = rand() < 0.5 ? -1 : 1
      const rOff = rand()
      const rs = rand()
      const ry = rand() * 6.28
      const r1 = rand()
      const r2 = rand()
      const hue = rand()
      const light = rand()
      const keep = rand()
      if (z < TREE_Z0 || z > TREE_Z1) continue
      if (keep > areaNum(z, 'density')) continue
      const kind = areaPlant(z, r1, r2)
      const K = KIND[kind]
      const off = TRIP.rail + (4 - K.near) * RK + Math.pow(rOff, 1.6) * 70 * areaNum(z, 'spread')
      const tx = centerX(z) + side * off
      if (lotZone(tx, z, 10) || sideZone(tx, z, 9)) continue // nothing grows on a fuel station's lot or a side road
      // The bus hits trunks, cacti and big rocks (obstacles.js), whatever the detail level draws.
      const sc = K.s0 + rs * K.s1
      if (SOLID_R[kind] && (kind !== 5 || sc > 0.85)) solid.push(tx, z, SOLID_R[kind] * sc)
      if (k >= show) continue
      e.position.set(tx, landY(tx, z) - 0.04, z - z0)
      e.rotation.set(0, ry, 0)
      e.scale.setScalar(K.s0 + rs * K.s1)
      if (kind === 5) e.scale.y *= 0.7 + light * 0.5 // rocks: flatter or taller
      e.updateMatrix()
      if (K.trunk) trunks.setMatrixAt(at + nT++, e.matrix)
      const m = plantMesh[kind]
      const j = at + count[kind]++
      m.setMatrixAt(j, e.matrix)
      if (kind === 0) m.setColorAt(j, tint.setHSL(0.33 + hue * 0.04, 0.35, 0.27 + light * 0.06))
      else if (kind === 1) m.setColorAt(j, tint.setHSL(0.26 + hue * 0.05, 0.42, 0.3 + light * 0.08))
      else if (kind === 3) m.setColorAt(j, tint.setHSL(0.29 + hue * 0.05, 0.38, 0.3 + light * 0.06))
      else if (kind === 4 || kind === 5) {
        areaRGB(z, kind === 4 ? 'bushRGB' : 'rockRGB', RCOL)
        const v = 0.85 + light * 0.3
        m.setColorAt(j, tint.setRGB(RCOL[0] * v, RCOL[1] * v, RCOL[2] * v))
      }
    }
    setObstacles(i, 'trees', solid)
    for (; nT < TREES; nT++) trunks.setMatrixAt(at + nT, PARKED)
    for (let kind = 0; kind < plantMesh.length; kind++) {
      const m = plantMesh[kind]
      for (let j = count[kind]; j < TREES; j++) m.setMatrixAt(at + j, PARKED)
    }
    for (const m of plants) {
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    }
  }

  function fillProps(slot, i) {
    const cs = chunkStart(i)
    featuresIn(cs, cs + C, props)
    for (const f of props) {
      const build = PROP_BUILDERS[f.kind]
      if (!build) continue
      const prop = build(f)
      // On the road's height, sunk by the bank's drop at the rails so no leg floats.
      prop.object.position.set(0, roadY(f.z) - Math.abs(bankAt(f.z)) * TRIP.rail, f.z - cs)
      prop.z = f.z
      prop.setDetail?.(detail)
      slot.group.add(prop.object)
      slot.props.push(prop)
    }
  }

  function fill(slot, i) {
    const t0 = performance.now()
    slot.chunk = i
    slot.group.position.set(0, 0, chunkStart(i))
    fillRoad(slot, i)
    fillLand(slot, i)
    fillRails(slot, i)
    fillPosts(slot, i)
    fillHoles(slot, i)
    fillTrees(slot, i)
    side.fill(slot, i, nearZ())
    fillProps(slot, i)
    slot.group.visible = true
    fills++
    lastMs = performance.now() - t0
    if (lastMs > maxMs) maxMs = lastMs
  }

  function release(slot) {
    if (slot.chunk >= 0) clearObstacles(slot.chunk)
    slot.chunk = -1
    slot.group.visible = false
    for (const prop of slot.props) {
      slot.group.remove(prop.object)
      prop.dispose()
    }
    slot.props.length = 0
    for (let k = 0; k < instanced.length; k++) {
      const m = instanced[k]
      const per = PER[k]
      for (let j = 0; j < per; j++) m.setMatrixAt(slot.index * per + j, PARKED)
      m.instanceMatrix.needsUpdate = true
    }
    // Collapse the slot's road strip and rail strips to a point.
    collapse(roadGeo.attributes.position, slot.index * ROWS * 2, ROWS * 2)
    collapse(railGeo.attributes.position, slot.index * 2 * ROWS * 2, 2 * ROWS * 2)
    collapse(landGeo.attributes.position, slot.index * LAND_V, LAND_V)
    side.release(slot)
  }
  function collapse(attr, from, count) {
    attr.array.fill(0, from * 3, (from + count) * 3)
    attr.needsUpdate = true
  }

  // Move the `near` anchor to chunk b: shift every shared instance and strip vertex by the difference.
  function reanchor(b) {
    if (b === base) return
    const dz = chunkStart(b) - chunkStart(base)
    base = b
    near.position.z = chunkStart(b)
    for (const m of instanced) {
      const a = m.instanceMatrix.array
      for (let o = 14; o < a.length; o += 16) a[o] -= dz
      m.instanceMatrix.needsUpdate = true
    }
    for (const attr of strips) {
      const a = attr.array
      for (let o = 2; o < a.length; o += 3) a[o] -= dz
      attr.needsUpdate = true
    }
  }

  const loaded = (i) => {
    for (const s of slots) if (s.chunk === i) return true
    return false
  }
  const freeSlot = () => {
    for (const s of slots) if (s.chunk < 0) return s
    return null
  }

  // Recompute the window; unload what fell out, re-anchor.
  function setWindow(focusZ) {
    const c = chunkIndex(focusZ)
    const f = Math.max(0, Math.min(LAST, c - STREAM.behind))
    const l = Math.max(0, Math.min(LAST, c + STREAM.ahead))
    if (f === first && l === last) return
    first = f
    last = l
    for (const s of slots) if (s.chunk >= 0 && (s.chunk < first || s.chunk > last)) release(s)
    reanchor(first)
  }

  // Next chunk to fill: nearest to the focus chunk first (ahead before behind).
  function nextMissing(focusZ) {
    const c = Math.max(first, Math.min(last, chunkIndex(focusZ)))
    for (let d = 0; d <= last - first; d++) {
      if (c + d <= last && !loaded(c + d)) return c + d
      if (d > 0 && c - d >= first && !loaded(c - d)) return c - d
    }
    return -1
  }

  function fillMissing(focusZ, max) {
    for (let k = 0; k < max; k++) {
      const i = nextMissing(focusZ)
      if (i < 0) return
      const slot = freeSlot()
      if (!slot) return
      fill(slot, i)
    }
  }

  // Props wholly beyond the fog are not drawn (the fog colour is the sky's
  // horizon colour, so they would draw as plain fog anyway). z distance only: it
  // never exceeds the true distance, so nothing visible is hidden.
  function cullFogged(focusZ) {
    for (const s of slots) {
      for (const prop of s.props) prop.object.visible = Math.max(0, prop.z - focusZ, focusZ - (prop.z + prop.depth)) < DRAW
    }
  }

  return {
    // Per frame while in the workshop: time-sliced (STREAM.fillsPerFrame).
    update(focusZ) {
      setWindow(focusZ)
      fillMissing(focusZ, STREAM.fillsPerFrame)
      cullFogged(focusZ)
    },
    // Fill the whole window now (entering the workshop, warps: behind a blackout).
    prewarm(focusZ) {
      setWindow(focusZ)
      fillMissing(focusZ, SLOTS)
      cullFogged(focusZ)
    },
    setDetail(p) {
      detail = p
      thin = 0.35 + 0.65 * p.detail
      posts.visible = p.detail > 0
      for (const m of shadowy) m.castShadow = p.detail > 0.4
      side.setDetail(p)
      for (const s of slots) {
        if (s.chunk < 0) continue
        fillTrees(s, s.chunk)
        for (const prop of s.props) prop.setDetail?.(p)
      }
    },
    stats(out = {}) {
      let live = 0
      for (const s of slots) if (s.chunk >= 0) live++
      out.live = live
      out.slots = SLOTS
      out.fills = fills
      out.first = first
      out.last = last
      out.ms = lastMs
      out.maxMs = maxMs
      return out
    },
  }
}
