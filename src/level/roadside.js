import { setObstacles } from './obstacles.js'
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  InstancedBufferAttribute,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  PlaneGeometry,
  Color,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { ROADSIDE, STREAM, TRIP } from '../config.js'
import { canvasTexture, signText } from '../lobby/kit.js'
import { centerX, chunkRand, chunkStart, junctionNear, stopNear, landY, roadEnd, roadHeading, roadSurfaceY } from './routepath.js'
import { nearStation, passAt, railAt, signsIn } from './roadplan.js'
import { areaNum } from './areas.js'

// The road's details, streamed with the chunks (chunks.js owns the slots): lane
// paint, white reflector posts where there is no guard rail, signs (chevrons,
// curve warnings, speed limits, mile markers), utility poles with sagging wires
// and field fences. Same pool scheme as chunks.js: one mesh per kind for the whole
// pool, each slot owning a block of it; everything sits in the streamer's `near`
// group (z relative to its anchor) and is re-anchored with it. Where things go is
// roadplan.js; this module only builds them.
const RS = ROADSIDE
const K = RS.k
const C = STREAM.chunk
const G = TRIP.gate
const STEP = 4 // m, paint segments (same rows as the road ribbon)
const RAIL = TRIP.rail

// Per-slot block sizes.
const PAINT_Q = 2 * (C / STEP) * 2 + 2 * Math.ceil(C / (RS.paint.cycle * K)) + 8 // edges + double centre + dashes
const DELIN = 2 * Math.ceil(C / RS.delineator) + 2
const SIGN_Q = 48 // sign faces (front + back + mile digits)
const SIGN_POSTS = 16
const POLES = Math.ceil(C / RS.poles.gap) + 1
const WIRE_SEG = 6
const WIRE_V = POLES * 3 * WIRE_SEG * 2
const FENCE_POSTS = 2 * (Math.ceil(C / RS.fence.gap) + 1)
const FENCE_RAILS = FENCE_POSTS * 2

const PARKED = new Matrix4().makeScale(0, 0, 0)
const e = new Object3D()
const tmp = new Color()

const slope = (z) => centerX(z + 0.5) - centerX(z - 0.5)

// Sign atlas: 4 x 5 cells of 128 px.
const COLS = 4
const ROWS = 5
const TILE = { chevronL: 0, chevronR: 1, back: 2, curveL: 3, curveR: 4, speed: 5, mile: 6, digit: 7, diamondBack: 17 }
const tileUV = (t) => [(t % COLS) / COLS, 1 - (Math.floor(t / COLS) + 1) / ROWS]

function signAtlas() {
  const S = 128
  const tex = canvasTexture(S * COLS, S * ROWS, (ctx) => {
    const cell = (t, paint) => {
      ctx.save()
      ctx.translate((t % COLS) * S, Math.floor(t / COLS) * S)
      ctx.beginPath()
      ctx.rect(0, 0, S, S)
      ctx.clip()
      paint()
      ctx.restore()
    }
    const chevron = (flip) => () => {
      ctx.fillStyle = '#f2c230'
      ctx.fillRect(0, 0, S, S)
      ctx.strokeStyle = '#111'
      ctx.lineWidth = 6
      ctx.strokeRect(3, 3, S - 6, S - 6)
      if (flip) {
        ctx.translate(S, 0)
        ctx.scale(-1, 1)
      }
      ctx.fillStyle = '#111'
      ctx.beginPath()
      ctx.moveTo(86, 16)
      ctx.lineTo(42, 64)
      ctx.lineTo(86, 112)
      ctx.lineTo(62, 112)
      ctx.lineTo(18, 64)
      ctx.lineTo(62, 16)
      ctx.closePath()
      ctx.fill()
    }
    const diamond = (fill, line) => {
      ctx.beginPath()
      ctx.moveTo(64, 3)
      ctx.lineTo(125, 64)
      ctx.lineTo(64, 125)
      ctx.lineTo(3, 64)
      ctx.closePath()
      ctx.fillStyle = fill
      ctx.fill()
      if (line) {
        ctx.strokeStyle = line
        ctx.lineWidth = 6
        ctx.stroke()
      }
    }
    const curve = (flip) => () => {
      diamond('#f2c230', '#111')
      if (flip) {
        ctx.translate(S, 0)
        ctx.scale(-1, 1)
      }
      ctx.strokeStyle = '#111'
      ctx.lineWidth = 11
      ctx.lineCap = 'butt'
      ctx.beginPath()
      ctx.moveTo(74, 100)
      ctx.bezierCurveTo(74, 72, 74, 60, 54, 50)
      ctx.stroke()
      ctx.fillStyle = '#111'
      ctx.beginPath()
      ctx.moveTo(36, 40)
      ctx.lineTo(62, 34)
      ctx.lineTo(52, 60)
      ctx.closePath()
      ctx.fill()
    }
    cell(TILE.chevronL, chevron(false))
    cell(TILE.chevronR, chevron(true))
    cell(TILE.back, () => {
      ctx.fillStyle = '#8b9098'
      ctx.fillRect(0, 0, S, S)
      ctx.strokeStyle = '#6d727a'
      ctx.lineWidth = 8
      ctx.strokeRect(4, 4, S - 8, S - 8)
    })
    cell(TILE.curveL, curve(false))
    cell(TILE.curveR, curve(true))
    cell(TILE.speed, () => {
      ctx.fillStyle = '#f7f7f2'
      ctx.fillRect(0, 0, S, S)
      ctx.strokeStyle = '#111'
      ctx.lineWidth = 5
      ctx.strokeRect(6, 6, S - 12, S - 12)
      signText(ctx, 'SPEED', 64, 26, 22, { fill: '#111', line: 0 })
      signText(ctx, 'LIMIT', 64, 48, 22, { fill: '#111', line: 0 })
      signText(ctx, String(RS.speed.limit), 64, 92, 56, { fill: '#111', line: 0 })
    })
    cell(TILE.mile, () => {
      ctx.fillStyle = '#1d7a3e'
      ctx.fillRect(0, 0, S, S)
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 6
      ctx.strokeRect(5, 5, S - 10, S - 10)
      signText(ctx, 'MILE', 64, 26, 26, { fill: '#fff', line: 0 })
    })
    for (let d = 0; d < 10; d++) {
      cell(TILE.digit + d, () => {
        ctx.fillStyle = '#1d7a3e'
        ctx.fillRect(0, 0, S, S)
        signText(ctx, String(d), 64, 68, 104, { fill: '#fff', line: 0 })
      })
    }
    cell(TILE.diamondBack, () => diamond('#8b9098', '#6d727a'))
  })
  tex.anisotropy = 8
  return tex
}

// A geometry painted one flat colour (vertex colours), for merging mixed parts.
function colored(geo, hex) {
  const n = geo.attributes.position.count
  const c = new Float32Array(n * 3)
  tmp.set(hex)
  for (let i = 0; i < n; i++) {
    c[i * 3] = tmp.r
    c[i * 3 + 1] = tmp.g
    c[i * 3 + 2] = tmp.b
  }
  geo.setAttribute('color', new BufferAttribute(c, 3))
  return geo
}

// A pool of quads (4 vertices each), indexed once; unused quads are collapsed.
function quadPool(count) {
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(count * 12), 3))
  const nrm = new Float32Array(count * 12)
  for (let k = 1; k < nrm.length; k += 3) nrm[k] = 1
  g.setAttribute('normal', new BufferAttribute(nrm, 3))
  g.setAttribute('color', new BufferAttribute(new Float32Array(count * 12), 3))
  const idx = new Uint32Array(count * 6)
  for (let q = 0; q < count; q++) {
    const a = q * 4
    idx.set([a, a + 2, a + 1, a + 1, a + 2, a + 3], q * 6)
  }
  g.setIndex(new BufferAttribute(idx, 1))
  return g
}

// near: the streamer's anchored group; inst(geo, mat, per, castShadow): a pooled
// InstancedMesh (all parked); slots: pool size. Returns the parts chunks.js
// re-anchors ({ instanced, per, strips }) and fill / release / setDetail.
export function createRoadside(near, inst, slots) {
  // --- Paint ---
  const paintGeo = quadPool(PAINT_Q * slots)
  const paint = new Mesh(
    paintGeo,
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }),
  )
  paint.frustumCulled = false
  paint.receiveShadow = true
  near.add(paint)
  const WHITE = new Color('#f1f1ea')
  const YELLOW = new Color('#f0bd2a')

  // --- Instanced parts ---
  const delinGeo = mergeGeometries([
    colored(new BoxGeometry(0.1, 1.1, 0.08).translate(0, 0.55, 0), '#f4f4f0'),
    colored(new BoxGeometry(0.104, 0.22, 0.084).translate(0, 0.86, 0), '#1c1c1c'),
    colored(new BoxGeometry(0.07, 0.09, 0.02).translate(0, 0.86, -0.05), '#ffe7a3'),
  ]).scale(K, K, K)
  const vc = new MeshStandardMaterial({ vertexColors: true, roughness: 0.7 })
  const delins = inst(delinGeo, vc, DELIN, false)

  const atlas = signAtlas()
  const signMat = new MeshStandardMaterial({ map: atlas, roughness: 0.55, alphaTest: 0.5 })
  const [tu, tv] = [1 / COLS, 1 / ROWS]
  signMat.onBeforeCompile = (sh) => {
    sh.vertexShader = 'attribute vec2 aTile;\n' + sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>\n  vMapUv = vMapUv * vec2(${tu.toFixed(6)}, ${tv.toFixed(6)}) + aTile;`)
  }
  signMat.customProgramCacheKey = () => 'roadside-sign-atlas'
  const signGeo = new PlaneGeometry(1, 1)
  const tiles = new InstancedBufferAttribute(new Float32Array(SIGN_Q * slots * 2), 2)
  signGeo.setAttribute('aTile', tiles)
  const signs = inst(signGeo, signMat, SIGN_Q, false)
  const postGeo = new BoxGeometry(1, 1, 1).translate(0, 0.5, 0)
  const signPosts = inst(postGeo, new MeshStandardMaterial({ color: '#9aa0a7', roughness: 0.45, metalness: 0.6 }), SIGN_POSTS, false)

  const P = RS.poles
  const poleGeo = mergeGeometries([
    colored(new CylinderGeometry(0.13, 0.18, P.h, 7).translate(0, P.h / 2, 0), '#6e5238'),
    colored(new BoxGeometry(2.6, 0.14, 0.14).translate(0, P.h - 0.5, 0), '#5d452f'),
    ...[-1.1, 0, 1.1].map((x) => colored(new CylinderGeometry(0.05, 0.07, 0.26, 6).translate(x, P.h - 0.3, 0), '#cfd4d8')),
  ]).scale(K, K, K)
  const poles = inst(poleGeo, vc, POLES, true)
  const wireGeo = new BufferGeometry()
  wireGeo.setAttribute('position', new BufferAttribute(new Float32Array(WIRE_V * slots * 3), 3))
  const wires = new LineSegments(wireGeo, new LineBasicMaterial({ color: '#2b2d30' }))
  wires.frustumCulled = false
  near.add(wires)

  const wood = new MeshStandardMaterial({ color: '#8a6a4a', roughness: 0.9 })
  const fencePosts = inst(new BoxGeometry(0.13 * K, 1.25 * K, 0.13 * K).translate(0, 0.55 * K, 0), wood, FENCE_POSTS, false)
  const fenceRails = inst(new BoxGeometry(0.05 * K, 0.11 * K, 1), wood, FENCE_RAILS, false)

  const instanced = [delins, signs, signPosts, poles, fencePosts, fenceRails]
  const per = [DELIN, SIGN_Q, SIGN_POSTS, POLES, FENCE_POSTS, FENCE_RAILS]

  // --- Helpers ---
  // Route point u m across the road (perpendicular, +x side) at z, into out [x, z].
  const across = (z, u, out) => {
    const dx = slope(z)
    const n = Math.hypot(dx, 1)
    out[0] = centerX(z) + u / n
    out[1] = z - (dx * u) / n
    return out
  }
  const pt = [0, 0]
  const pt2 = [0, 0]

  // --- Paint ---
  function fillPaint(slot, i, z0) {
    const cs = chunkStart(i)
    const pos = paintGeo.attributes.position.array
    const col = paintGeo.attributes.color.array
    const base = slot.index * PAINT_Q
    let q = 0
    const quad = (za, zb, u0, u1, c) => {
      if (q >= PAINT_Q) return
      const o = (base + q++) * 12
      let k = o
      for (const z of [za, zb]) {
        for (const u of [u0, u1]) {
          across(z, u, pt)
          pos[k] = pt[0]
          pos[k + 1] = roadSurfaceY(z, u) + 0.03
          pos[k + 2] = pt[1] - z0
          col[k] = c.r
          col[k + 1] = c.g
          col[k + 2] = c.b
          k += 3
        }
      }
    }
    const A = RS.paint
    const edgeIn = TRIP.roadHalf - A.edgeIn * K
    const edgeOut = edgeIn - A.edge * K
    const g0 = (A.gap / 2) * K
    const g1 = g0 + A.line * K
    for (let r = 1; r <= C / STEP; r++) {
      const za = Math.min(roadEnd, Math.max(G.z, cs + (r - 1) * STEP))
      const zb = Math.min(roadEnd, Math.max(G.z, cs + r * STEP))
      if (zb - za < 0.01) continue
      quad(za, zb, -edgeIn, -edgeOut, WHITE)
      quad(za, zb, edgeOut, edgeIn, WHITE)
      if (!passAt((za + zb) / 2)) {
        quad(za, zb, -g1, -g0, YELLOW)
        quad(za, zb, g0, g1, YELLOW)
      }
    }
    // Passing zones: one broken line down the middle.
    const cyc = A.cycle * K
    const half = (A.line / 2) * K
    for (let z = G.z + Math.ceil((cs - G.z) / cyc) * cyc; z < cs + C; z += cyc) {
      if (z + A.dash * K > roadEnd || !passAt(z + A.dash * K * 0.5)) continue
      quad(z, z + A.dash * K, -half, half, YELLOW)
    }
    pos.fill(0, (base + q) * 12, (base + PAINT_Q) * 12)
    paintGeo.attributes.position.needsUpdate = paintGeo.attributes.color.needsUpdate = true
  }

  // --- Reflector posts (only where there is no rail) ---
  function fillDelineators(slot, i, z0) {
    const cs = chunkStart(i)
    const at = slot.index * DELIN
    let n = 0
    const gap = RS.delineator
    for (let z = Math.ceil(cs / gap) * gap; z < cs + C; z += gap) {
      if (z < G.z + 20 || z > roadEnd - 30) continue
      for (const s of [-1, 1]) {
        if (railAt(z, s) || nearStation(z, s, 4) || n >= DELIN) continue
        const u = s * (RAIL + 0.1)
        across(z, u, pt)
        e.position.set(pt[0], roadSurfaceY(z, u), pt[1] - z0)
        e.rotation.set(0, roadHeading(z), 0)
        e.scale.setScalar(1)
        e.updateMatrix()
        delins.setMatrixAt(at + n++, e.matrix)
      }
    }
    for (; n < DELIN; n++) delins.setMatrixAt(at + n, PARKED)
    delins.instanceMatrix.needsUpdate = true
  }

  // --- Signs ---
  const SIZE = {
    chevronL: [0.6, 0.75, 1.45],
    chevronR: [0.6, 0.75, 1.45],
    curveL: [0.9, 0.9, 2.1],
    curveR: [0.9, 0.9, 2.1],
    speed: [0.75, 0.95, 2.0],
    mile: [0.46, 0.92, 1.4],
  }
  const list = []
  function fillSigns(slot, i, z0) {
    const cs = chunkStart(i)
    signsIn(cs, cs + C, list)
    const at = slot.index * SIGN_Q
    const atP = slot.index * SIGN_POSTS
    let n = 0
    let np = 0
    const face = (x, y, z, rot, w, h, tile) => {
      if (n >= SIGN_Q) return
      e.position.set(x, y, z)
      e.rotation.set(0, rot, 0)
      e.scale.set(w, h, 1)
      e.updateMatrix()
      signs.setMatrixAt(at + n, e.matrix)
      const [u, v] = tileUV(tile)
      tiles.setXY(at + n++, u, v)
    }
    for (const s of list) {
      if (np >= SIGN_POSTS) break
      const [w0, h0, y0] = SIZE[s.kind]
      const w = w0 * K
      const h = h0 * K
      const cy = y0 * K
      const u = s.side * (RAIL + 0.8 * K)
      across(s.z, u, pt)
      const hd = roadHeading(s.z)
      const fx = Math.sin(hd)
      const fz = Math.cos(hd)
      const gy = roadSurfaceY(s.z, s.side * RAIL)
      const x = pt[0]
      const z = pt[1] - z0
      // Post behind the board, from the ground to near its top.
      e.position.set(x + fx * 0.05 * K, gy - 0.3, z + fz * 0.05 * K)
      e.rotation.set(0, hd, 0)
      e.scale.set(0.07 * K, cy + h * 0.35 + 0.3, 0.07 * K)
      e.updateMatrix()
      signPosts.setMatrixAt(atP + np++, e.matrix)
      // Front faces the driver coming up the road (-z); the back is a plain panel.
      const diamond = s.kind === 'curveL' || s.kind === 'curveR'
      face(x, gy + cy, z, hd + Math.PI, w, h, TILE[s.kind])
      face(x + fx * 0.02, gy + cy, z + fz * 0.02, hd, w, h, diamond ? TILE.diamondBack : TILE.back)
      if (s.kind === 'mile') {
        // Two digits (one when under 10) over the lower part of the board.
        const digits = String(s.miles)
        const rx = -Math.cos(hd) // the board's right, as the driver sees it
        const rz = Math.sin(hd)
        for (let d = 0; d < digits.length; d++) {
          const off = digits.length === 1 ? 0 : (d === 0 ? -0.21 : 0.21) * w
          face(x + rx * off - fx * 0.012, gy + cy - h * 0.12, z + rz * off - fz * 0.012, hd + Math.PI, w * (digits.length === 1 ? 0.6 : 0.42), h * 0.5, TILE.digit + Number(digits[d]))
        }
      }
    }
    for (; n < SIGN_Q; n++) signs.setMatrixAt(at + n, PARKED)
    for (; np < SIGN_POSTS; np++) signPosts.setMatrixAt(atP + np, PARKED)
    signs.instanceMatrix.needsUpdate = signPosts.instanceMatrix.needsUpdate = true
    tiles.needsUpdate = true
  }

  // --- Utility poles and wires (driver's left, +x) ---
  const poleAt = (z, out) => {
    const u = RAIL + P.off * K
    across(z, u, pt2)
    out.x = pt2[0]
    out.z = pt2[1]
    out.y = landY(pt2[0], pt2[1]) - 0.15
    out.h = roadHeading(z)
    return out
  }
  const pa = { x: 0, y: 0, z: 0, h: 0 }
  const pb = { x: 0, y: 0, z: 0, h: 0 }
  const poleOk = (z) => z >= G.z + P.from && z <= roadEnd - 150 && !junctionNear(z, 40, 1) && !stopNear(z, 1, 30) // not across a side road or a stop
  const poleSolid = []
  function fillPoles(slot, i, z0) {
    const cs = chunkStart(i)
    const at = slot.index * POLES
    const wp = wireGeo.attributes.position.array
    const wbase = slot.index * WIRE_V * 3
    let n = 0
    let w = wbase
    const top = (P.h - 0.32) * K
    poleSolid.length = 0
    for (let z = Math.ceil(cs / P.gap) * P.gap; z < cs + C; z += P.gap) {
      if (!poleOk(z) || n >= POLES) continue
      poleAt(z, pa)
      poleSolid.push(pa.x, pa.z, 0.35 * K) // the bus hits poles (obstacles.js)
      e.position.set(pa.x, pa.y, pa.z - z0)
      e.rotation.set(0, pa.h, 0)
      e.scale.setScalar(1)
      e.updateMatrix()
      poles.setMatrixAt(at + n++, e.matrix)
      if (!poleOk(z + P.gap)) continue
      poleAt(z + P.gap, pb)
      // Three wires from the insulators (along the crossarm, the pole's local x).
      for (const lx of [-1.1 * K, 0, 1.1 * K]) {
        const ax = pa.x + Math.cos(pa.h) * lx
        const az = pa.z - Math.sin(pa.h) * lx
        const bx = pb.x + Math.cos(pb.h) * lx
        const bz = pb.z - Math.sin(pb.h) * lx
        let px = ax
        let py = pa.y + top
        let pz = az
        for (let k = 1; k <= WIRE_SEG; k++) {
          const t = k / WIRE_SEG
          const x = ax + (bx - ax) * t
          const y = pa.y + top + (pb.y - pa.y) * t - P.sag * K * 4 * t * (1 - t)
          const zz = az + (bz - az) * t
          wp[w++] = px
          wp[w++] = py
          wp[w++] = pz - z0
          wp[w++] = x
          wp[w++] = y
          wp[w++] = zz - z0
          px = x
          py = y
          pz = zz
        }
      }
    }
    setObstacles(i, 'poles', poleSolid)
    for (; n < POLES; n++) poles.setMatrixAt(at + n, PARKED)
    wp.fill(0, w, wbase + WIRE_V * 3)
    poles.instanceMatrix.needsUpdate = true
    wireGeo.attributes.position.needsUpdate = true
  }

  // --- Field fences (stretches of post and rail, either side) ---
  const F = RS.fence
  const fenceOn = (z, side) => {
    const b = Math.floor(z / F.block)
    const z1 = (b + 1) * F.block
    if (b * F.block < G.z + F.from || z1 > roadEnd - 200) return false
    if (nearStation(b * F.block, side, F.block + 40) || nearStation(z1, side, 40)) return false // off the fuel station lot
    return chunkRand(b, 40 + side)() < F.chance * areaNum((b + 0.5) * F.block, 'fences') // fewer in forest and desert
  }
  const fenceAt = (z, side, out) => {
    across(z, side * (RAIL + F.off * K), pt2)
    out.x = pt2[0]
    out.z = pt2[1]
    out.y = landY(pt2[0], pt2[1])
    return out
  }
  function fillFences(slot, i, z0) {
    const cs = chunkStart(i)
    const atP = slot.index * FENCE_POSTS
    const atR = slot.index * FENCE_RAILS
    let np = 0
    let nr = 0
    for (const side of [-1, 1]) {
      for (let z = Math.ceil(cs / F.gap) * F.gap; z < cs + C; z += F.gap) {
        if (!fenceOn(z, side) || np >= FENCE_POSTS) continue
        fenceAt(z, side, pa)
        e.position.set(pa.x, pa.y - 0.1, pa.z - z0)
        e.rotation.set(0, roadHeading(z), 0)
        e.scale.setScalar(1)
        e.updateMatrix()
        fencePosts.setMatrixAt(atP + np++, e.matrix)
        if (!fenceOn(z + F.gap, side) || nr + 2 > FENCE_RAILS) continue
        fenceAt(z + F.gap, side, pb)
        const len = Math.hypot(pb.x - pa.x, pb.y - pa.y, pb.z - pa.z)
        for (const hgt of [0.45 * K, 0.95 * K]) {
          e.position.set((pa.x + pb.x) / 2, (pa.y + pb.y) / 2 + hgt, (pa.z + pb.z) / 2 - z0)
          e.rotation.set(0, 0, 0)
          e.scale.set(1, 1, 1)
          e.lookAt(pb.x, pb.y + hgt, pb.z - z0)
          e.scale.set(1, 1, len)
          e.updateMatrix()
          fenceRails.setMatrixAt(atR + nr++, e.matrix)
        }
      }
    }
    for (; np < FENCE_POSTS; np++) fencePosts.setMatrixAt(atP + np, PARKED)
    for (; nr < FENCE_RAILS; nr++) fenceRails.setMatrixAt(atR + nr, PARKED)
    fencePosts.instanceMatrix.needsUpdate = fenceRails.instanceMatrix.needsUpdate = true
  }

  return {
    instanced,
    per,
    strips: [paintGeo.attributes.position, wireGeo.attributes.position],
    fill(slot, i, z0) {
      fillPaint(slot, i, z0)
      fillDelineators(slot, i, z0)
      fillSigns(slot, i, z0)
      fillPoles(slot, i, z0)
      fillFences(slot, i, z0)
    },
    // Instances are parked by chunks.js (they are in `instanced`); collapse the strips.
    release(slot) {
      const p = paintGeo.attributes.position
      p.array.fill(0, slot.index * PAINT_Q * 12, (slot.index + 1) * PAINT_Q * 12)
      p.needsUpdate = true
      const w = wireGeo.attributes.position
      w.array.fill(0, slot.index * WIRE_V * 3, (slot.index + 1) * WIRE_V * 3)
      w.needsUpdate = true
    },
    setDetail(p) {
      wires.visible = p.detail > 0
      fenceRails.visible = p.detail > 0
      for (const m of [poles]) m.castShadow = p.detail > 0.4
    },
  }
}
