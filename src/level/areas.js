import { AREAS, DIFFICULTY, TRIP } from '../config.js'

// Areas along the road as pure math (no Three): which area a route z is in and
// how it blends into the next one (AREAS in config). Everything that differs per
// area (land colour and relief, plants, fences, haze, distant mountains) reads
// these, so a chunk rebuilt later gets the same answers.
const G = TRIP.gate
const HB = AREAS.blend / 2

// sRGB hex -> linear [r, g, b] (Three's vertex colours and fog work in linear).
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
function linear(hex) {
  const n = parseInt(hex.slice(1), 16)
  return [toLinear(((n >> 16) & 255) / 255), toLinear(((n >> 8) & 255) / 255), toLinear((n & 255) / 255)]
}

const PLANTS = ['pine', 'round', 'dead', 'cactus', 'bush', 'rock']
export const PLANT_KINDS = PLANTS

const LIST = AREAS.list.map((a) => {
  const w = PLANTS.map((k) => a.plants[k] || 0)
  const sum = w.reduce((x, y) => x + y, 0) || 1
  let acc = 0
  return {
    ...a,
    z0: G.z + a.at * 1000,
    groundRGB: linear(a.ground),
    steepRGB: linear(a.steep),
    rockRGB: linear(a.rock),
    bushRGB: linear(a.bush),
    hazeRGB: linear(a.haze.color),
    hazeK: a.haze.k,
    peakH: a.peaks.h,
    mesa: a.peaks.mesa,
    peakRGB: linear(a.peaks.color),
    plantCdf: w.map((x) => (acc += x / sum)),
  }
})
export const AREA_COUNT = LIST.length

const smooth = (t) => {
  const x = Math.min(1, Math.max(0, t))
  return x * x * (3 - 2 * x)
}

// The two areas at z and how far into the second (0..1). Written into one shared
// scratch object (no allocation: landY asks this for every land vertex).
const M = { a: 0, b: 0, t: 0 }
export function areaMix(z) {
  let i = 0
  while (i + 1 < LIST.length && z >= LIST[i + 1].z0) i++
  if (i + 1 < LIST.length && z > LIST[i + 1].z0 - HB) {
    M.a = i
    M.b = i + 1
    M.t = smooth((z - (LIST[i + 1].z0 - HB)) / (2 * HB))
  } else if (i > 0 && z < LIST[i].z0 + HB) {
    M.a = i - 1
    M.b = i
    M.t = smooth((z - (LIST[i].z0 - HB)) / (2 * HB))
  } else {
    M.a = M.b = i
    M.t = 0
  }
  return M
}

// How hard the road is at route z (DIFFICULTY): very easy out of the gate, climbing
// exponentially to the prison.
const DK = DIFFICULTY.k
const DSPAN = Math.expm1(DK)
export function dangerAt(z) {
  const f = Math.min(1, Math.max(0, (z - G.z) / TRIP.length))
  return DIFFICULTY.min + ((DIFFICULTY.max - DIFFICULTY.min) * Math.expm1(DK * f)) / DSPAN
}
// Hazard pay at route z: x (1 - payK + payK x danger).
export const payScale = (z) => 1 - DIFFICULTY.payK + DIFFICULTY.payK * dangerAt(z)

// A blended number (relief, ridge, density, spread, fences, hazeK, peakH, mesa).
export function areaNum(z, key) {
  const m = areaMix(z)
  const a = LIST[m.a][key]
  return a + (LIST[m.b][key] - a) * m.t
}

// A blended linear colour (groundRGB, steepRGB, rockRGB, bushRGB, hazeRGB, peakRGB) into out.
export function areaRGB(z, key, out) {
  const m = areaMix(z)
  const a = LIST[m.a][key]
  const b = LIST[m.b][key]
  for (let k = 0; k < 3; k++) out[k] = a[k] + (b[k] - a[k]) * m.t
  return out
}

// Which plant grows here: r1 picks the area across a blend (so the two mix
// naturally), r2 the kind from that area's weights. Returns an index into PLANT_KINDS.
export function areaPlant(z, r1, r2) {
  const m = areaMix(z)
  const cdf = LIST[r1 < m.t ? m.b : m.a].plantCdf
  for (let k = 0; k < cdf.length; k++) if (r2 < cdf[k]) return k
  return cdf.length - 1
}

// The area a driver would say they are in (the nearer one across a blend).
export function areaLabel(z) {
  const m = areaMix(z)
  return LIST[m.t < 0.5 ? m.a : m.b].label
}

// The area entry (config AREAS, with z0) a driver would say they are in: weather.js
// reads its `weather` weights, the HUD its label.
export function areaAt(z) {
  const m = areaMix(z)
  return LIST[m.t < 0.5 ? m.a : m.b]
}
