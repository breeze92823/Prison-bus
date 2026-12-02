import { CAMPS, DIFFICULTY, HAZARDS, POTHOLES, SIDEROADS, STATIONS, STOPS, STREAM, TERRAIN, TRIP } from '../config.js'
import { areaNum, dangerAt } from './areas.js'
import { mulberry32 } from '../textures.js'

// The road's path and layout as pure math (no Three): the centreline, the road
// end, chunk indexing and the list of roadside features. Route space = the
// workshop's local frame (scene = WORKSHOP.origin + route - origin). The road
// leaves the yard gate at TRIP.gate and runs along +Z; `centerX(z)` is its
// centreline (local z in, local x out). route.js (the meshes) and trip.js (the
// driving) both read it, and later the chunk streamer builds chunks from it.
const G = TRIP.gate
const L = TRIP.length

export const ROUTE_LENGTH = L
export const roadEnd = G.z + L

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
// Sines of incommensurate wavelengths (TRIP.bends; phases seeded unless given), so
// the road never visibly repeats over 100 km. Flat arrays: centerX runs in hot paths.
const bendRand = mulberry32(STREAM.seed)
const B = TRIP.bends
const BEND_A = B.map((b) => b.a)
const BEND_W = B.map((b) => 1 / b.w)
const BEND_P = B.map((b) => (b.phase ?? bendRand() * Math.PI * 2))
const BEND_F = B.map((b) => b.fade || 0)
const RAMP_IN = 140 // m past the gate: the bends are fully in
const RAMP_OUT = L - 260 // m: they start easing out before the prison gate
// Straight out of the gate, gentle bends in the middle, straight into the prison gate.
export function centerX(z) {
  const s = z - G.z
  const k = smooth(30, RAMP_IN, s) * (1 - smooth(RAMP_OUT, L - 90, s))
  if (k === 0) return G.x
  let x = 0
  for (let n = 0; n < BEND_A.length; n++) {
    const f = BEND_F[n]
    const e = f > 0 ? smooth(RAMP_IN, RAMP_IN + f, s) * (1 - smooth(RAMP_OUT - f, RAMP_OUT, s)) : 1
    if (e > 0) x += e * BEND_A[n] * Math.sin(s * BEND_W[n] + BEND_P[n])
  }
  return G.x + k * x
}

// --- Height: the road climbs and dips, the land rolls around it ---
// riseK(z): 0 on the yard's flat grass and at the prison, 1 in between.
const RI = TRIP.riseIn
const RO = TRIP.riseOut
export const riseK = (z) => smooth(RI[0], RI[1], z) * (1 - smooth(roadEnd - RO[0], roadEnd - RO[1], z))
const R = TRIP.rise
const RISE_A = R.map((r) => r.a)
const RISE_W = R.map((r) => (Math.PI * 2) / r.w)
const RISE_P = R.map((r) => (r.phase ?? bendRand() * Math.PI * 2))
let RISE_Y0 = 0 // the sines' value where the ramp starts, so the road leaves the flat at 0
for (let n = 0; n < RISE_A.length; n++) RISE_Y0 += RISE_A[n] * Math.sin(RI[0] * RISE_W[n] + RISE_P[n])
// The mountain pass (TRIP.pass): one more long sine, only where the area has `pass`.
const PASS_A = TRIP.pass.a
const PASS_W = (Math.PI * 2) / TRIP.pass.w
const PASS_P = mulberry32(STREAM.seed + 77)() * Math.PI * 2
// Height of the road's centreline at route z before the station flats. Each area
// scales the hills (`hills`: flat desert, steep mountains) and the mountain areas
// add the pass, so the road climbs over saddles there and runs level in the desert.
function rawRoadY(z) {
  const k = riseK(z)
  if (k === 0) return 0
  let y = 0
  for (let n = 0; n < RISE_A.length; n++) y += RISE_A[n] * Math.sin(z * RISE_W[n] + RISE_P[n])
  y = y * areaNum(z, 'hills') - RISE_Y0
  const pass = areaNum(z, 'pass')
  if (pass > 0) y += pass * PASS_A * (1 - Math.cos(z * PASS_W + PASS_P)) // 0..2a: always a climb, never a trench
  return k * y
}
// Height of the road's centreline at route z (m above the yard): level through
// each fuel station's forecourt, easing back onto the hills over STATIONS.flatten m.
export function roadY(z) {
  const y = rawRoadY(z)
  const st = stationNear(z, FLAT_REACH)
  if (!st) return y
  const k = flatK(z, st)
  return y + k * (st.y - y)
}

// Cross-slope (rise per metre toward +x): the outside of a bend is higher.
// centerX'' > 0 bends toward +x, so +x is the inside and drops.
const BEND_MAX = 1 / 300 // TRIP.bends curvature rule
// How hard the road bends at z: curvature / the bend rule's max, signed (+ bends toward +x,
// which is the driver's left heading +z). |bendAt| near 1 is the tightest bend there is.
export const bendAt = (z) => (centerX(z + 6) - 2 * centerX(z) + centerX(z - 6)) / 36 / BEND_MAX
export function bankAt(z) {
  let k = riseK(z) // flat on the yard grass and at the prison, like the rise
  if (k === 0) return 0
  const st = stationNear(z, FLAT_REACH)
  if (st) k *= 1 - flatK(z, st) // and level across at the fuel stations
  return -k * Math.max(-1, Math.min(1, bendAt(z))) * TRIP.bank
}
// The road's heading at z as a rotation.y (0 = straight down +z).
export const roadHeading = (z) => Math.atan(centerX(z + 0.5) - centerX(z - 0.5))

// --- Fuel stations (STATIONS in config) ---
// Each sits on the driver's right (-x) of the straightest stretch near its
// fraction of the road. Its frame: `a` metres along the road from the station's
// z, `c` metres across (+ toward the driver's left; the lot is at c < 0).
// STATION_LAYOUT is the forecourt plan in that frame (routeprops.js draws it,
// trip.js keeps the bus out of the solid parts, station.js runs the pumps + shop).
const SL = STATIONS.lot
const ROAD_EDGE = TRIP.roadHalf + TRIP.shoulder
export const STATION_LAYOUT = {
  edge: ROAD_EDGE, // the lot starts at c = -edge
  back: ROAD_EDGE + SL.depth, // and ends at c = -back
  half: SL.len / 2, // |a| <= half
  island: { c: -27, half: 15, w: 2.6 }, // pump island (bus pulls up on its road side)
  pumps: [-7, 7], // a of each pump on the island
  canopy: { c: -24, half: 19, w: 26, h: 9.5 }, // roof over the pumps, two pillars on the island
  pillars: [-13, 13],
  shop: { front: -44, back: -56, half: 9, h: 4.8, door: 3.2 }, // shop building, door in the middle of the front
  pedestal: { a: 8.5, c: -39.5 }, // "Unlimited Fuel" stand by the shop door
  pylon: { a: -48, c: -13 }, // price sign by the road
}
// --- Roadside stops: the fuel stations plus the diners and mechanic garages (STOPS) ---
// Every stop is a level lot beside the road in the same kind of frame: `a` along the
// road, `c` across with the lot at c < 0. A stop on the driver's left (+x, side 1) has
// its frame turned round (hd + PI), so its lot is at c < 0 too. Each kind has a layout:
// half (|a| <= half), edge / back (the lot spans c = -edge .. -back) and `blocks`, the
// parts the bus may not drive into (rects { a0, a1, c0, c1 } or circles { a, c, r }).
export const LOT_LAYOUTS = {
  fuel: {
    ...STATION_LAYOUT,
    blocks: [
      { a0: -STATION_LAYOUT.island.half - 0.8, a1: STATION_LAYOUT.island.half + 0.8, c0: STATION_LAYOUT.island.c - STATION_LAYOUT.island.w / 2 - 0.5, c1: STATION_LAYOUT.island.c + STATION_LAYOUT.island.w / 2 + 0.5 },
      { a0: -STATION_LAYOUT.shop.half - 0.6, a1: STATION_LAYOUT.shop.half + 0.6, c0: -999, c1: STATION_LAYOUT.shop.front + 0.6 },
      { a: STATION_LAYOUT.pedestal.a, c: STATION_LAYOUT.pedestal.c, r: 2.4 },
      { a: STATION_LAYOUT.pylon.a, c: STATION_LAYOUT.pylon.c, r: 1.2 },
    ],
  },
  // A roadside diner: the long body with its door in the middle facing the road, a
  // counter along the back inside, booths by the windows; a tall sign by the road.
  diner: {
    edge: ROAD_EDGE,
    back: ROAD_EDGE + STOPS.diner.lot.depth,
    half: STOPS.diner.lot.len / 2,
    body: { front: -31, back: -43, half: 14, h: 5.2, door: 3 },
    counter: { c: -40.2, half: 9 }, // the counter's front face (customers stand at c > this)
    sign: { a: -32, c: -13 },
    blocks: [
      { a0: -14.6, a1: 14.6, c0: -43.6, c1: -30.4 },
      { a: -32, c: -13, r: 1.4 },
    ],
  },
  // A mechanic garage: two open service bays and an office, tyre stacks, a sign pylon.
  garage: {
    edge: ROAD_EDGE,
    back: ROAD_EDGE + STOPS.garage.lot.depth,
    half: STOPS.garage.lot.len / 2,
    body: { front: -38, back: -58, a0: -24, a1: 20, h: 8.5, bays: [-15, -3], bayW: 9, bayH: 6.8 },
    office: { a: 14, door: 2.4 }, // the office's door in the front wall
    sign: { a: 34, c: -13 },
    blocks: [
      { a0: -24.6, a1: 20.6, c0: -58.6, c1: -37.4 },
      { a: 34, c: -13, r: 1.4 },
      { a: 26, c: -42, r: 3.2 }, // tyre stacks
    ],
  },
}
// A police station (after the user's reference shots): a two-storey building with a
// central entrance block (steps up to the doors, an arched window, the POLICE STATION
// banner), hedges, lamp posts, cruisers parked down both sides, a brick and iron fence.
LOT_LAYOUTS.police = {
  edge: ROAD_EDGE,
  back: ROAD_EDGE + STOPS.police.lot.depth,
  half: STOPS.police.lot.len / 2,
  body: { front: -46, back: -60, half: 17, h: 9.6 },
  entrance: { front: -43, half: 5, steps: 3 }, // the block that stands forward, steps out to c = front + steps
  door: { c: -38.5 }, // the transfer desk prompt: in front of the steps
  cars: [{ a: -38, c: -26 }, { a: -38, c: -34 }, { a: 38, c: -26 }, { a: 38, c: -34 }],
  lamps: [{ a: -10, c: -38 }, { a: 10, c: -38 }, { a: -30, c: -20 }, { a: 30, c: -20 }],
  blocks: [
    { a0: -17.6, a1: 17.6, c0: -999, c1: -45.4 },
    { a0: -5.6, a1: 5.6, c0: -999, c1: -39.4 },
    { a: -10, c: -38, r: 0.9 },
    { a: 10, c: -38, r: 0.9 },
    { a: -30, c: -20, r: 0.9 },
    { a: 30, c: -20, r: 0.9 },
    { a0: -41, a1: -35, c0: -38, c1: -22 },
    { a0: 35, a1: 41, c0: -38, c1: -22 },
  ],
}
// The fence stopprops.js draws: along the back, and down both sides to c = -16.
{
  const { back, half, blocks } = LOT_LAYOUTS.police
  blocks.push(
    { a0: -half + 0.5, a1: half - 0.5, c0: -999, c1: -back + 1.5 },
    { a0: -half + 0.5, a1: -half + 1.5, c0: -999, c1: -16 },
    { a0: half - 1.5, a1: half - 0.5, c0: -999, c1: -16 },
  )
}
// A bandit camp (after the user's reference shots): a plank palisade with a gate (tall
// posts hung with red cloth) round a dirt yard: a shed under a blue tarp, an A-frame canvas
// tent, a small green tent, a fire pit with benches, barrels and crates; stepping stones
// from the gate toward the road. `posts`: where the bandits stand guard; `loot`: the spots
// to search (camps.js).
LOT_LAYOUTS.camp = {
  edge: ROAD_EDGE,
  back: ROAD_EDGE + STOPS.camp.lot.depth,
  half: STOPS.camp.lot.len / 2,
  fence: { a0: -20, a1: 20, c0: -60, c1: -26, gate: 3.5 },
  yard: { a0: -14, a1: 13, c0: -56, c1: -32 },
  shed: { a: -9, c: -51, w: 8, d: 6, h: 3 },
  tent: { a: 8, c: -50, len: 8, w: 5, h: 3.4 },
  hut: { a: 14, c: -35 }, // the small green tent
  fire: { a: 0, c: -41 },
  posts: [{ a: -3, c: -38 }, { a: 4, c: -44 }, { a: -12, c: -34 }, { a: 12, c: -45 }, { a: 0, c: -29 }],
  loot: [
    { a: -9, c: -48.5, name: 'Shed' },
    { a: 8, c: -46.2, name: 'Tent' },
    { a: -15.5, c: -40, name: 'Crate' },
    { a: 16, c: -29.5, name: 'Barrel' },
    { a: -7, c: -31, name: 'Crates' },
  ],
  blocks: [{ a0: -21, a1: 21, c0: -61, c1: -25 }],
}
// A bandit village (after the user's reference shots): a lane off the road with a
// sidewalk, four run-down houses on stilts behind blue picket fences (porch with steps and
// a lamp, boarded windows, a mailbox; inside one room: bed, wardrobe, sofa, table and
// chairs, a bookshelf, a picture, a bare bulb), a caravan and a wrecked bus.
LOT_LAYOUTS.village = {
  edge: ROAD_EDGE,
  back: ROAD_EDGE + STOPS.village.lot.depth,
  half: STOPS.village.lot.len / 2,
  lane: { c0: -21, c1: -10 },
  walk: { c0: -23.5, c1: -21 },
  houses: [-48, -16, 16, 48].map((a, i) => ({ a, front: -28, back: -40, half: 5.5, floor: 0.6, porch: 3, door: 1.5, h: 3.2, boarded: i % 2 })),
  trailer: { a: -63, c: -32, len: 9, w: 3 },
  wreck: { a: 63, c: -36 },
  posts: [{ a: -46, c: -26.2 }, { a: -14, c: -26.2 }, { a: 18, c: -26.2 }, { a: 50, c: -26.2 }, { a: -32, c: -18 }, { a: 32, c: -18 }],
  loot: [
    ...[-48, -16, 16, 48].flatMap((a, i) => [
      { a: a - 3.6, c: -38.3, name: 'Wardrobe', floor: 0.6 },
      ...(i % 2 ? [] : [{ a: a + 3.8, c: -38.6, name: 'Drawers', floor: 0.6 }]),
    ]),
    { a: -63, c: -29.8, name: 'Caravan' },
    { a: 63, c: -33.2, name: 'Wrecked Bus' },
  ],
  blocks: [
    ...[-48, -16, 16, 48].map((a) => ({ a0: a - 7, a1: a + 7, c0: -41, c1: -23.5 })),
    { a0: -68, a1: -58, c0: -35, c1: -29 },
    { a0: 56, a1: 70, c0: -40, c1: -32 },
  ],
}
const LOT_SIZE = { fuel: SL, diner: STOPS.diner.lot, garage: STOPS.garage.lot, police: STOPS.police.lot, camp: STOPS.camp.lot, village: STOPS.village.lot }
const MAX_LEN = Math.max(...Object.values(LOT_SIZE).map((l) => l.len))
const FLAT_REACH = MAX_LEN / 2 + 20 + STATIONS.flatten
const flatK = (z, st) => 1 - smooth(st.lot.len / 2 + 20, st.lot.len / 2 + 20 + STATIONS.flatten, Math.abs(z - st.z))
// All the stops, sorted by z. Fuel stations first claim their spots, then the diners and
// garages, each kept STOPS.spacing m from those already placed.
export const STATION_LIST = []
function placeStop(kind, frac, index, count) {
  const lot = LOT_SIZE[kind]
  const z0 = G.z + frac * L
  let best = null
  let bestBend = Infinity
  for (let z = z0 - STATIONS.search; z <= z0 + STATIONS.search; z += 25) {
    if (TRIP.checkpoints.some((f) => Math.abs(G.z + f * L - z) < lot.len / 2 + 60)) continue // clear of the gantries
    if (STATION_LIST.some((st) => Math.abs(st.z - z) < STOPS.spacing)) continue
    let worst = 0
    for (let s = -lot.len / 2 - 80; s <= lot.len / 2 + 80; s += 15) worst = Math.max(worst, Math.abs(bendAt(z + s)))
    if (worst < bestBend) {
      bestBend = worst
      best = z
    }
  }
  if (best === null) return
  const side = kind === 'fuel' ? -1 : STOPS[kind].side
  const t = count > 1 ? index / (count - 1) : 0
  STATION_LIST.push({
    kind,
    side,
    z: best,
    x: centerX(best),
    hd: roadHeading(best) + (side > 0 ? Math.PI : 0),
    y: rawRoadY(best),
    index,
    lot,
    layout: LOT_LAYOUTS[kind],
    price: kind === 'fuel' ? Math.round((STATIONS.price[0] + (STATIONS.price[1] - STATIONS.price[0]) * t) * 100) / 100 : 0,
  })
}
STATIONS.at.forEach((f, i, all) => placeStop('fuel', f, i, all.length))
for (const kind of ['police', 'garage', 'diner', 'camp', 'village']) STOPS[kind].at.forEach((f, i, all) => placeStop(kind, f, i, all.length))
STATION_LIST.sort((a, b) => a.z - b.z)
export const FUEL_STATIONS = STATION_LIST.filter((st) => st.kind === 'fuel')
// Bandit camps and villages (camps.js): each gets `camp` (its index here), `bandits` and
// `bounty` (seeded; more along the route).
export const CAMP_LIST = STATION_LIST.filter((st) => st.kind === 'camp' || st.kind === 'village')
{
  const r = mulberry32(STREAM.seed + 7177)
  CAMP_LIST.forEach((st, i) => {
    const t = (st.z - G.z) / L
    const [n0, n1] = CAMPS.bandits[st.kind]
    const [b0, b1] = CAMPS.bounty[st.kind]
    st.camp = i
    const d = dangerAt(st.z)
    st.bandits = Math.max(2, n0 + Math.floor(r() * (n1 - n0 + 1)) - (d < DIFFICULTY.fewerBelow ? 1 : 0))
    st.bounty = Math.round(((b0 + (b1 - b0) * t) * d) / 10) * 10
  })
}
// The stop whose z is within d m of z (they are kilometres apart), or null.
export function stationNear(z, d) {
  for (const st of STATION_LIST) if (Math.abs(z - st.z) < d) return st
  return null
}
// The stop on `side` (-1 / 1) whose lot (plus pad m) reaches z, or null.
export function stopNear(z, side, pad = 0) {
  for (const st of STATION_LIST) if (st.side === side && Math.abs(z - st.z) < st.lot.len / 2 + pad) return st
  return null
}
// Route (x, z) -> the station's frame { a, c } (into out).
export function stationLocal(st, x, z, out) {
  const dx = x - st.x
  const dz = z - st.z
  const s = Math.sin(st.hd)
  const c = Math.cos(st.hd)
  out.a = dx * s + dz * c
  out.c = dx * c - dz * s
  return out
}
// Station frame (a, c) -> route (x, z) (into out).
export function stationRoute(st, a, c, out) {
  const s = Math.sin(st.hd)
  const k = Math.cos(st.hd)
  out.x = st.x + c * k + a * s
  out.z = st.z - c * s + a * k
  return out
}
const lotTmp = { a: 0, c: 0 }
// 0..1: how much the land at route (x, z) is the station's level lot (1 on it, easing
// out over STATIONS.lot.blend m). `st` from stationNear.
function lotWeight(st, x, z) {
  stationLocal(st, x, z, lotTmp)
  const { a, c } = lotTmp
  if (c > TRIP.rail) return 0
  const wa = 1 - smooth(st.lot.len / 2, st.lot.len / 2 + st.lot.blend, Math.abs(a))
  const wc = 1 - smooth(st.layout.back, st.layout.back + st.lot.blend, -c)
  const wl = c <= 0 ? 1 : 1 - smooth(0, TRIP.rail, c)
  return wa * wc * wl
}
// Is route (x, z) on (or within pad m of) a stop's lot? For keeping trees, fences
// and posts off it.
export function lotZone(x, z, pad = 0) {
  const st = stationNear(z, MAX_LEN / 2 + pad + 80)
  if (!st) return false
  stationLocal(st, x, z, lotTmp)
  return Math.abs(lotTmp.a) < st.lot.len / 2 + pad && lotTmp.c < pad && lotTmp.c > -st.layout.back - pad
}
// Is route (x, z) somewhere on a stop's lot the bus may drive (not into its buildings)?
export function lotDrivable(x, z) {
  const st = stationNear(z, MAX_LEN / 2 + 40)
  if (!st) return false
  stationLocal(st, x, z, lotTmp)
  const { a, c } = lotTmp
  const Y = st.layout
  if (c > 0) return false
  // Only what really stands there is solid (the layout's blocks): a margin round the lot
  // would be an invisible wall across the road at both its ends.
  for (const b of Y.blocks) {
    if (b.r !== undefined) {
      if (Math.hypot(a - b.a, c - b.c) < b.r) return false
    } else if (a > b.a0 && a < b.a1 && c > b.c0 && c < b.c1) return false
  }
  return true
}
// Road surface height u m sideways from the centreline (+x side positive).
export const roadSurfaceY = (z, u) => roadY(z) + u * bankAt(z)

// Value noise in [-1, 1] on a unit grid (seeded), smooth between lattice points.
const NSEED = STREAM.seed * 7919
function lattice(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263) + NSEED
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return ((h >>> 0) / 4294967295) * 2 - 1
}
function vnoise(x, z) {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  let fx = x - ix
  let fz = z - iz
  fx = fx * fx * (3 - 2 * fx)
  fz = fz * fz * (3 - 2 * fz)
  const a = lattice(ix, iz)
  const b = lattice(ix + 1, iz)
  const c = lattice(ix, iz + 1)
  const d = lattice(ix + 1, iz + 1)
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz
}
const T = TERRAIN
const REL_W = T.relief.map((o) => 1 / o.w)
const REL_A = T.relief.map((o) => o.a)
const HALF = TRIP.roadHalf + TRIP.shoulder

// Height of the land at route (x, z). Near the road it sits just under the road
// surface (banked with it), eases onto the rolling relief past T.flat (embankments
// where the land drops away, cuttings where it rises), with a ditch past the rails
// and valley walls far out. Flat (-0.06, the yard grass) where riseK is 0.
// Signed distance from the centreline across the road (perpendicular, +x side
// positive) for a route point (x, z): the road can run at up to ~45° to z.
export function crossOffset(x, z) {
  const s = centerX(z + 0.5) - centerX(z - 0.5)
  return (x - centerX(z)) / Math.hypot(1, s)
}

function baseLandY(x, z) {
  const k = riseK(z)
  if (k === 0) return -0.06
  const u = crossOffset(x, z)
  const d = Math.abs(u)
  let relief = 0
  for (let n = 0; n < REL_A.length; n++) relief += REL_A[n] * vnoise(x * REL_W[n] + n * 17.3, z * REL_W[n])
  // Each area sets how hilly it is (areas.js: flat-ish desert, steep forest).
  relief *= smooth(T.reliefIn[0], T.reliefIn[1], d) * areaNum(z, 'relief')
  const rg = T.ridge
  if (d > rg.from) relief += smooth(rg.from, rg.to, d) * rg.h * areaNum(z, 'ridge') * (0.65 + 0.35 * vnoise(z / rg.w, u > 0 ? 3.7 : -5.1))
  const dt = (d - T.ditch.at) / T.ditch.width
  const ditch = T.ditch.depth * Math.exp(-dt * dt)
  const road = roadSurfaceY(z, Math.max(-T.flat, Math.min(T.flat, u)))
  const y = road + k * (relief * smooth(T.flat, T.flat + T.blend, d) - ditch) - 0.06
  // A fuel station's lot: level with the (levelled) road there.
  const st = stationNear(z, MAX_LEN / 2 + 40 + 80)
  if (!st) return y
  const w = lotWeight(st, x, z)
  return w > 0 ? y + w * (st.y - 0.06 - y) : y
}

// --- Side roads (SIDEROADS in config) ---
// Each: { index, kind, side, z (junction), pts: [x, z, ...] polyline from the road's
// edge outwards, h0 / h1 (height at the junction / the lot), lot: { x, z } (centre),
// dir: [dx, dz] (the road's last heading), box: [x0, z0, x1, z1] (influence bounds) }.
// The height along the road eases from h0 to h1 (s = 0..1 along it); the land is cut
// and filled to it within `flat` m and round the lot, easing back over the blends.
const SR = SIDEROADS
const SR_REACH = SR.flat + SR.blend
const LOT_REACH = SR.lot.r + SR.lot.blend
function placeSideRoad(z0, index) {
  // The straightest stretch nearby, clear of fuel stations and checkpoint gantries.
  let best = null
  let bestBend = Infinity
  for (let z = z0 - SR.search; z <= z0 + SR.search; z += 20) {
    if (STATION_LIST.some((st) => Math.abs(st.z - z) < st.lot.len / 2 + 500)) continue
    if (TRIP.checkpoints.some((f) => Math.abs(G.z + f * L - z) < 150)) continue
    let worst = 0
    for (let s = -60; s <= 60; s += 15) worst = Math.max(worst, Math.abs(bendAt(z + s)))
    if (worst < bestBend) {
      bestBend = worst
      best = z
    }
  }
  if (best === null) return null
  const side = index % 2 ? -1 : 1
  const hr = roadHeading(best)
  const fx = Math.sin(hr)
  const fz = Math.cos(hr)
  const nx = side * Math.cos(hr) // toward this side of the road
  const nz = -side * Math.sin(hr)
  const edge = TRIP.roadHalf + TRIP.shoulder - 1
  let x = centerX(best) + nx * edge
  let z = best + nz * edge
  const pts = [x, z]
  const steps = Math.round(SR.length / SR.step)
  let dx = 0
  let dz = 0
  for (let i = 1; i <= steps; i++) {
    const a = SR.angle + (SR.angleEnd - SR.angle) * smooth(0, 1, i / steps)
    dx = fx * Math.cos(a) + nx * Math.sin(a)
    dz = fz * Math.cos(a) + nz * Math.sin(a)
    x += dx * SR.step
    z += dz * SR.step
    pts.push(x, z)
  }
  const lot = { x: x + dx * SR.lot.r * 0.85, z: z + dz * SR.lot.r * 0.85 }
  const h0 = roadSurfaceY(best, side * edge)
  const h1 = Math.max(h0 - SR.grade * SR.length, Math.min(h0 + SR.grade * SR.length, baseLandY(lot.x, lot.z)))
  const box = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < pts.length; i += 2) {
    box[0] = Math.min(box[0], pts[i] - SR_REACH)
    box[1] = Math.min(box[1], pts[i + 1] - SR_REACH)
    box[2] = Math.max(box[2], pts[i] + SR_REACH)
    box[3] = Math.max(box[3], pts[i + 1] + SR_REACH)
  }
  box[0] = Math.min(box[0], lot.x - LOT_REACH)
  box[1] = Math.min(box[1], lot.z - LOT_REACH)
  box[2] = Math.max(box[2], lot.x + LOT_REACH)
  box[3] = Math.max(box[3], lot.z + LOT_REACH)
  return { index, kind: SR.kinds[index % SR.kinds.length], side, z: best, pts, h0, h1, lot, dir: [dx, dz], box, solids: [] }
}
export const SIDE_ROADS = []
for (let z = G.z + SR.start, i = 0; z < roadEnd - 3000; z += SR.every, i++) {
  const r = placeSideRoad(z, i)
  if (r) SIDE_ROADS.push(r)
}
// Height of side road r at s (0 = the junction, 1 = the lot).
export const sideRoadY = (r, s) => r.h0 + (r.h1 - r.h0) * smooth(0, 1, s)
// Nearest point of r's centreline to (x, z): { d, s } (into out).
export function sideRoadDist(r, x, z, out) {
  const p = r.pts
  let bd = Infinity
  let bs = 0
  const n = p.length / 2 - 1
  for (let i = 0; i < n; i++) {
    const ax = p[i * 2]
    const az = p[i * 2 + 1]
    const ex = p[i * 2 + 2] - ax
    const ez = p[i * 2 + 3] - az
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)))
    const d = Math.hypot(x - ax - ex * t, z - az - ez * t)
    if (d < bd) {
      bd = d
      bs = (i + t) / n
    }
  }
  out.d = bd
  out.s = bs
  return out
}
const sdTmp = { d: 0, s: 0 }
// The side road whose influence box holds (x, z) (they are kilometres apart), or null.
export function sideRoadAt(x, z) {
  for (const r of SIDE_ROADS) {
    const b = r.box
    if (x >= b[0] && x <= b[2] && z >= b[1] && z <= b[3]) return r
  }
  return null
}
// Is route (x, z) on a side road or its lot (inside by `pad` m), clear of the lot's
// buildings (r.solids, filled in by routeprops.js)? For the bus (trip.js pointOk).
export function onSideRoad(x, z, pad = 0.6) {
  const r = sideRoadAt(x, z)
  if (!r) return false
  for (const s of r.solids) if (Math.hypot(x - s.x, z - s.z) < s.r) return false
  if (Math.hypot(x - r.lot.x, z - r.lot.z) < SR.lot.r - pad) return true
  return sideRoadDist(r, x, z, sdTmp).d < SR.halfWidth - pad
}
// Is (x, z) on (or within pad m of) a side road or its lot? Keeps trees and fences off them.
// Is route (x, z) inside one of a side road's buildings (farm barn, quarry cabin...)?
export function sideSolidAt(x, z) {
  const r = sideRoadAt(x, z)
  if (!r) return false
  for (const s of r.solids) if (Math.hypot(x - s.x, z - s.z) < s.r) return true
  return false
}
export function sideZone(x, z, pad = 0) {
  const r = sideRoadAt(x, z)
  if (!r) return false
  if (Math.hypot(x - r.lot.x, z - r.lot.z) < SR.lot.r + pad) return true
  return sideRoadDist(r, x, z, sdTmp).d < SR.halfWidth + pad
}
// A side road's junction within d m of z on `side` (or either side when side is 0), or null.
export function junctionNear(z, d, side = 0) {
  for (const r of SIDE_ROADS) if (Math.abs(r.z - z) < d && (!side || r.side === side)) return r
  return null
}

// Height of the land at route (x, z): the rolling land, the fuel stations' lots, and
// cut and filled flat along the side roads and round their lots.
export function landY(x, z) {
  const y = baseLandY(x, z)
  const r = sideRoadAt(x, z)
  if (!r) return y
  sideRoadDist(r, x, z, sdTmp)
  const wc = 1 - smooth(SR.flat, SR_REACH, sdTmp.d)
  const dl = Math.hypot(x - r.lot.x, z - r.lot.z)
  const wl = 1 - smooth(SR.lot.r, LOT_REACH, dl)
  if (wc <= 0 && wl <= 0) return y
  let out = y + wc * (sideRoadY(r, sdTmp.s) - 0.06 - y)
  out += wl * (r.h1 - 0.06 - out)
  return out
}

// What a wheel at route (x, z) rests on: the road surface (less any pothole), else the land.
export function groundY(x, z) {
  const u = crossOffset(x, z)
  if (Math.abs(u) <= HALF) return roadSurfaceY(z, u) - potholeY(x, z)
  return landY(x, z) + 0.06
}
// The smooth surface only (no potholes): the bus's grade and the body's rest pose.
export function smoothGroundY(x, z) {
  const u = crossOffset(x, z)
  if (Math.abs(u) <= HALF) return roadSurfaceY(z, u)
  return landY(x, z) + 0.06
}
// Is route (x, z) on the tarmac (not the gravel shoulder or beyond)?
export const onTarmac = (x, z) => Math.abs(crossOffset(x, z)) <= TRIP.roadHalf
// Smooth value noise in [-1, 1] (seeded): road roughness for the bus's suspension.
export const roadNoise = (x, z) => vnoise(x, z)

// --- Potholes (POTHOLES in config) ---
// Seeded per chunk (the same holes every trip), in clusters in one lane, more in
// rough areas and further down the road. Each: { x, z, u, r, d, rot } (route x / z,
// u across the road, radius, depth, a turn for the decal). Kept off stops, junctions,
// hazards, gantries and the depot road; a cluster stays inside its chunk.
const PH = POTHOLES
const holeCache = new Map()
const NO_HOLES = []
export function potholesIn(i) {
  if (i < 0 || i >= chunkCount) return NO_HOLES
  let list = holeCache.get(i)
  if (list) return list
  list = []
  const r = chunkRand(i, 9091)
  const cs = chunkStart(i)
  const C = STREAM.chunk
  const mid = cs + C / 2
  const along = Math.max(0, Math.min(1, (mid - G.z) / L))
  const mean = PH.perChunk * areaNum(mid, 'potholes') * (1 + PH.grow * along)
  const clusters = Math.floor(mean + r() * 1.6 - 0.3)
  for (let c = 0; c < clusters && list.length < PH.max; c++) {
    const z = cs + 8 + r() * (C - 16)
    const lane = r() < 0.5 ? -1 : 1
    const u0 = lane * (1.2 + r() * (TRIP.roadHalf - 2.6))
    const n = 1 + Math.floor(r() * PH.cluster)
    const rs = [r(), r(), r(), r(), r(), r(), r(), r(), r(), r(), r(), r(), r(), r(), r(), r()]
    if (z - G.z < PH.start || z > roadEnd - 400) continue
    if (stationNear(z, MAX_LEN / 2 + PH.clear) || junctionNear(z, PH.clear)) continue
    if (HAZARD_LIST.some((h) => Math.abs(h.z - z) < PH.clear)) continue
    if (TRIP.checkpoints.some((f) => Math.abs(G.z + f * L - z) < PH.clear)) continue
    for (let k = 0; k < n && list.length < PH.max; k++) {
      const hz = z + (k === 0 ? 0 : (rs[k * 3] - 0.5) * 9)
      const hu = Math.max(-TRIP.roadHalf + 0.8, Math.min(TRIP.roadHalf - 0.8, u0 + (k === 0 ? 0 : (rs[k * 3 + 1] - 0.5) * 3.2)))
      const big = k === 0 ? 1 : 0.55 + rs[k * 3 + 2] * 0.45
      const rad = (PH.r[0] + (PH.r[1] - PH.r[0]) * rs[15 - k]) * big
      const dz = centerX(hz + 0.5) - centerX(hz - 0.5)
      const len = Math.hypot(dz, 1)
      list.push({ x: centerX(hz) + hu / len, z: hz - (dz * hu) / len, u: hu, r: rad, d: PH.d[0] + (PH.d[1] - PH.d[0]) * Math.min(1, rad / PH.r[1]) * (0.6 + 0.4 * rs[14 - k]), rot: rs[13 - k] * Math.PI * 2 })
    }
  }
  list.sort((a, b) => a.z - b.z)
  holeCache.set(i, list)
  return list
}
// How deep the road is holed at route (x, z) (0 = whole tarmac). A flat-bottomed bowl
// with a steep, slightly ragged rim, so a wheel drops in and thumps out the far side.
export function potholeY(x, z) {
  const list = potholesIn(chunkIndex(z))
  let d = 0
  for (let k = 0; k < list.length; k++) {
    const h = list[k]
    const dz = z - h.z
    if (dz > h.r * 1.2) continue
    if (dz < -h.r * 1.2) break
    const dx = x - h.x
    const q = dx * dx + dz * dz
    const rr = h.r * 1.15
    if (q >= rr * rr) continue
    const a = Math.atan2(dz, dx)
    const edge = h.r * (1 + 0.12 * Math.sin(3 * a + h.rot) + 0.06 * Math.sin(5 * a - h.rot))
    const t = Math.sqrt(q) / edge
    if (t >= 1) continue
    const s = Math.min(1, (1 - t) / 0.35) // the rim drops over the outer 35%
    d = Math.max(d, h.d * s * s * (3 - 2 * s))
  }
  return d
}

// --- Chunks: STREAM.chunk metres of road each, chunk 0 starts at the gate ---
export const chunkStart = (i) => G.z + i * STREAM.chunk
export const chunkIndex = (z) => Math.floor((z - G.z) / STREAM.chunk)
// Chunks that hold road (the last one also holds the prison at roadEnd).
export const chunkCount = chunkIndex(roadEnd) + 1

// Integer hash of (a, b, c), so the same chunk always gets the same random stream.
function hash(a, b, c) {
  let h = 2166136261
  h = Math.imul(h ^ (a | 0), 16777619)
  h ^= h >>> 15
  h = Math.imul(h ^ (b | 0), 2246822519)
  h ^= h >>> 13
  h = Math.imul(h ^ (c | 0), 3266489917)
  h ^= h >>> 16
  return h >>> 0
}
// Seeded generator for chunk i (salt picks the stream: trees, hills, ...); a chunk
// rebuilt later gets exactly the same numbers.
export const chunkRand = (i, salt = 0) => mulberry32(hash(STREAM.seed, i, salt))

// --- Road hazards (HAZARDS in config; hazards.js runs them, hazardprops.js draws them) ---
// Seeded, so every trip meets the same ones. Each: { kind: 'roadblock' | 'spikes', z,
// index, ... }: a roadblock has `bandits`, `toll`; a spike strip spans u0..u1 across the
// road (u: metres from the centreline, + toward the driver's left).
const HZ = HAZARDS
export const HAZARD_LIST = []
{
  const r = mulberry32(STREAM.seed + 4421)
  const ok = (z) =>
    z < roadEnd - 3000 &&
    !stationNear(z, MAX_LEN / 2 + HZ.clear) &&
    !junctionNear(z, HZ.clear) &&
    !TRIP.checkpoints.some((f) => Math.abs(G.z + f * L - z) < 200) &&
    !HAZARD_LIST.some((h) => Math.abs(h.z - z) < 500)
  const strip = (z, full) => {
    const lane = r() < 0.5 ? -1 : 1
    const u0 = full ? -TRIP.roadHalf : lane < 0 ? -TRIP.roadHalf : 0.4
    const u1 = full ? TRIP.roadHalf : lane < 0 ? -0.4 : TRIP.roadHalf
    HAZARD_LIST.push({ kind: 'spikes', z, u0, u1, full, index: HAZARD_LIST.length })
  }
  // The road's danger (DIFFICULTY): hazards come that much more often, dearer and better manned.
  const danger = dangerAt
  for (let z = G.z + HZ.start; z < roadEnd; z += (HZ.roadblockEvery + (r() * 2 - 1) * HZ.jitter) / danger(z)) {
    let at = z
    for (let k = 0; k < 12 && !ok(at); k++) at += 230
    if (!ok(at)) continue
    const t = (at - G.z) / L
    const d = danger(at)
    const n = HZ.bandits[0] + Math.floor(r() * (HZ.bandits[1] - HZ.bandits[0] + 1)) + (d >= DIFFICULTY.moreFrom ? 1 : 0) - (d < DIFFICULTY.fewerBelow ? 1 : 0)
    HAZARD_LIST.push({ kind: 'roadblock', z: at, bandits: Math.max(1, n), danger: d, toll: Math.round(((HZ.toll[0] + (HZ.toll[1] - HZ.toll[0]) * t) * d) / 10) * 10, index: HAZARD_LIST.length })
    if (r() < HZ.beforeBlock) strip(at - (HZ.beforeGap[0] + r() * (HZ.beforeGap[1] - HZ.beforeGap[0])), r() < HZ.fullWidth)
  }
  for (let z = G.z + HZ.start * 0.6; z < roadEnd; z += (HZ.spikesEvery + (r() * 2 - 1) * HZ.jitter) / danger(z)) {
    let at = z
    for (let k = 0; k < 12 && !ok(at); k++) at += 230
    if (ok(at)) strip(at, r() < HZ.fullWidth)
  }
  // Rockslides where the area has `rocks`: boulders across one lane (kept off the others).
  for (let z = G.z + HZ.start; z < roadEnd; z += HZ.rocksEvery * (0.7 + r() * 0.6)) {
    if (areaNum(z, 'rocks') < 0.5 || r() > areaNum(z, 'rocks')) continue
    let at = z
    for (let k = 0; k < 12 && !ok(at); k++) at += 230
    if (!ok(at) || areaNum(at, 'rocks') < 0.5) continue
    const lane = r() < 0.5 ? -1 : 1
    HAZARD_LIST.push({ kind: 'rocks', z: at, lane, u0: lane < 0 ? -HZ.rockLane[1] : HZ.rockLane[0], u1: lane < 0 ? -HZ.rockLane[0] : HZ.rockLane[1], index: HAZARD_LIST.length })
  }
  HAZARD_LIST.sort((a, b) => a.z - b.z)
  HAZARD_LIST.forEach((h, i) => {
    h.index = i
    // The nearest camp within CAMPS.territory runs it (cleared with the camp), else none.
    let best = null
    for (const st of CAMP_LIST) if (Math.abs(st.z - h.z) < CAMPS.territory && (!best || Math.abs(st.z - h.z) < Math.abs(best.z - h.z))) best = st
    h.camp = best && h.kind !== 'rocks' ? best.camp : -1
  })
}
export const ROCK_LIST = HAZARD_LIST.filter((h) => h.kind === 'rocks')
// Is route (x, z) inside a rockslide's boulders (the bus may not drive there)?
export function rockAt(x, z) {
  for (const h of ROCK_LIST) {
    if (Math.abs(z - h.z) > 3.2) continue
    const u = crossOffset(x, z)
    if (u > h.u0 && u < h.u1) return true
  }
  return false
}

// Roadside features, sorted by z: { z, kind, data }. Gantries at the checkpoints
// (generated in config.js, one every TRIP.checkpointEvery m), the prison at the road end (fuel stations, villages, more prisons later).
export const features = [
  ...TRIP.checkpoints.map((frac, index) => ({ z: G.z + frac * L, kind: 'gantry', data: { frac, index } })),
  ...STATION_LIST.map((st) => ({ z: st.z, kind: st.kind === 'fuel' ? 'station' : st.kind, data: st })),
  ...SIDE_ROADS.map((r) => ({ z: r.z, kind: 'sideroad', data: r })),
  ...HAZARD_LIST.map((h) => ({ z: h.z, kind: h.kind, data: h })),
  { z: roadEnd, kind: 'prison', data: {} },
].sort((a, b) => a.z - b.z)

// Features with z0 <= z < z1 (into `out`, which is cleared first).
export function featuresIn(z0, z1, out = []) {
  out.length = 0
  for (const f of features) {
    if (f.z >= z1) break
    if (f.z >= z0) out.push(f)
  }
  return out
}
