import { ROADSIDE, TRIP } from '../config.js'
import { bendAt, centerX, features, junctionNear, landY, roadEnd, roadSurfaceY, roadY, stopNear } from './routepath.js'

// Where the road's details go, as pure math (no Three): passing zones, which
// stretches get guard rails, and the roadside signs of a stretch of road. Same
// answers every time for the same z (chunks are rebuilt from these), so a chunk
// reloaded later looks identical. roadside.js turns them into meshes.
const RS = ROADSIDE
const K = RS.k
const G = TRIP.gate

// Small per-block memo: blocks are asked about once per row of every chunk fill.
function memo(fn) {
  const cache = new Map()
  return (b, side = 0) => {
    const key = b * 4 + side + 1
    let v = cache.get(key)
    if (v === undefined) {
      if (cache.size > 4096) cache.clear()
      v = fn(b, side)
      cache.set(key, v)
    }
    return v
  }
}

const gantries = features.filter((f) => f.kind === 'gantry').map((f) => f.z)
const nearGantry = (z, d) => gantries.some((g) => Math.abs(g - z) < d)

// --- Passing zones ---
// A block may be passed in when the road ahead is near straight and has no crest.
const passBlock = memo((b) => {
  const P = RS.pass
  const z0 = b * P.block
  if (z0 < G.z + P.from || z0 + P.block > roadEnd - P.until) return false
  for (let z = z0 - 40; z <= z0 + P.block + P.look; z += 20) {
    if (Math.abs(bendAt(z)) > P.bend) return false
    const vc = (roadY(z + 25) - 2 * roadY(z) + roadY(z - 25)) / 625
    if (vc < P.crest) return false
  }
  return true
})
export const passAt = (z) => passBlock(Math.floor(z / RS.pass.block))

// --- Guard rails ---
// side: -1 (the driver's right heading +z) or +1.
const railBlock = memo((b, side) => {
  const R = RS.rail
  const z = (b + 0.5) * R.block
  if (stopNear(z, side, R.block)) return false // the way into a fuel station, diner or garage
  const bend = bendAt(z)
  if (Math.sign(bend) === -side && Math.abs(bend) > R.bend) return true // outside of a sharp bend
  if (nearGantry(z, R.gantry)) return true
  // Land falling away just past the rail (an embankment).
  const s = Math.hypot(1, centerX(z + 0.5) - centerX(z - 0.5))
  const x = centerX(z) + side * (TRIP.rail + R.probe * K) * s
  return roadSurfaceY(z, side * TRIP.rail) - landY(x, z) > R.drop
})
// Is there a rail at z on this side? (A needed block also rails its neighbours.)
export function railAt(z, side) {
  if (stopNear(z, side, 6)) return false
  if (junctionNear(z, 26, side)) return false // a side road leaves here
  const b = Math.floor(z / RS.rail.block)
  return railBlock(b - 1, side) || railBlock(b, side) || railBlock(b + 1, side)
}
// Keep roadside clutter (reflector posts, fences, signs) off a station's side.
export const nearStation = (z, side, pad = 0) => !!stopNear(z, side, pad) || !!junctionNear(z, 24 + pad, side)

// --- Signs ---
// Sign kinds roadside.js knows: chevronL/R (boards round a bend, arrow toward the
// turn), curveL/R (diamond warning before it), speed (limit), mile (marker, `miles` left).
// Each: { z, side, kind, miles? }. side -1 = the driver's right, +1 = the left.
const lattice = (z0, z1, step, out, fn) => {
  for (let z = Math.ceil(z0 / step) * step; z < z1; z += step) fn(z, out)
}
const signsOk = (z) => z > G.z + 300 && z < roadEnd - 160 && !nearGantry(z, 8) && !stopNear(z, -1, 40) && !stopNear(z, 1, 40) && !junctionNear(z, 45)

export function signsIn(z0, z1, out = []) {
  out.length = 0
  // Chevrons on the outside of the bend; a bend toward +x (the driver's left) points left.
  lattice(z0, z1, RS.chevron.gap, out, (z, o) => {
    const b = bendAt(z)
    if (!signsOk(z) || Math.abs(b) < RS.chevron.bend) return
    o.push({ z, side: -Math.sign(b), kind: b > 0 ? 'chevronL' : 'chevronR' })
  })
  // A warning `ahead` m before the bend gets past the chevron threshold.
  const W = RS.warn
  lattice(z0, z1, W.step, out, (z, o) => {
    if (!signsOk(z)) return
    const a = Math.abs(bendAt(z + W.ahead))
    const p = Math.abs(bendAt(z + W.ahead - W.step))
    if (a < W.bend || p >= W.bend) return
    // Skip it when the previous bend's chevrons are still in sight (back-to-back bends).
    if (Math.abs(bendAt(z)) > W.bend * 0.8) return
    o.push({ z, side: -1, kind: bendAt(z + W.ahead + 30) > 0 ? 'curveL' : 'curveR' })
  })
  // Speed limit every so often.
  const S = RS.speed
  lattice(z0 - S.from, z1 - S.from, S.every, out, (zz, o) => {
    const z = zz + S.from
    if (signsOk(z) && z >= z0) o.push({ z, side: -1, kind: 'speed' })
  })
  // Mile markers: where the miles left (as the trip bar counts them) tick over.
  const M = TRIP.displayMiles
  const L = TRIP.length
  for (let m = M - 1; m >= 1; m--) {
    const z = G.z + (1 - m / M) * L
    if (z >= z0 && z < z1 && signsOk(z + 3)) out.push({ z: z + 3, side: -1, kind: 'mile', miles: m })
  }
  return out
}
