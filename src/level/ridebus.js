import { BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, SphereGeometry, TorusGeometry } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { CHARACTER_COLORS } from '../config.js'
import { bake } from '../bake.js'
import { neon } from '../propkit.js'
import { BUS, makeBus, STEPS } from '../lobby/bus.js'
import { box, canvasTexture, cyl, INSET, mat, roundRect, signText } from '../lobby/kit.js'

// The drivable bus: the hollow rusty shell (bus.js `hollow`, 2.4x a real bus)
// with its cabin on the shell's low floor. You walk straight in through the wide
// front door on the bus's right (-X), no stairs. Inside, modelled on the
// first-person reference shots: a plain floor, forward-facing benches either
// side of an aisle one player wide, every bench seating two players side by
// side (8 rows x 4 + a 4-seat back bench = 36 seats), rear wheel wells by the
// walls, one long light strip down the ceiling with grab rails either side,
// and the driver's corner front-left (+X) on a raised platform (two steps up,
// so the driver sees over the hood): blue seat, steering wheel with the
// driver's hands, binnacle with fuel and speed gauges (live needle), radio by
// the side window, the order monitor (ACCEPT / DECLINE) on the dash between
// the driver and the door, a printer, and a cage behind the driver.
// Faces +Z like every bus; metres in the bus frame. Static parts are baked; the
// steering wheel, hands, speedo needle, front wheels and door leaves move.
const WHEEL_MESH = [1, 0, 3, 2] // suspension.js wheel -> bus.js wheel
const DS = BUS.door.side // -1: door on -X, the driver on +X
const HW = BUS.W / 2
const HALF = HW - BUS.T - 0.02 // inner half width (3.36)
const Z0 = BUS.z0 + BUS.T + 0.02 // rear wall, inside
const Z1 = BUS.z1 - BUS.T - 0.02 // front wall, inside
export const DECK = BUS.floor + 0.02 // the floor covering riders stand on
const CEIL = BUS.ceil
// Driver's platform: top PLAT, x from PX0 to the wall, z from PZ0 to the front wall;
// one step (STEP_W wide, half way up) along its door-side edge.
export const PLAT = 1.2
const PX0 = 1.0
const PZ0 = 5.9
const STEP_W = 0.4
const DRV = { x: 2.6, z: 7.15 } // driver's seat centre
// Bench rows (seat centres), front to back; benches are two seats wide, against both walls.
const ROWS = [3.0, 1.5, 0, -1.5, -3, -4.5, -6, -7.5]
const BENCH_W = 2.7
const BENCH_X = HALF - BENCH_W / 2 // bench centre, either side (2.01; aisle 1.3 m between)
const SEAT_DX = 0.675 // seat centre either side of the bench centre
const BACK_Z = -11.4 // full-width back bench
const BACK_X = [-2.55, -0.85, 0.85, 2.55]
// Rear wheel wells (inside, by the walls).
const WELL = { x0: 2.5, top: 1.95, z0: BUS.wheel.rear - BUS.arch.half - 0.05, z1: BUS.wheel.rear + BUS.arch.half + 0.05 }

// Where riders sit and stand, in the bus frame. Seat spots are the avatar's feet
// (the seated pose hangs off them: the seat top is 0.93 m above); `stand` is
// where they are put back on their feet (with its floor height).
export const SEATS = [
  { x: DRV.x, y: PLAT - 0.41, z: DRV.z - 0.05, driver: true, stand: { x: 1.55, y: PLAT, z: 6.75 } },
  ...ROWS.flatMap((z) =>
    [-1, 1].flatMap((s) => [-SEAT_DX, SEAT_DX].map((dx) => ({ x: s * BENCH_X + dx, y: DECK - 0.41, z: z - 0.03, driver: false, stand: { x: 0, y: DECK, z } }))),
  ),
  ...BACK_X.map((x) => ({ x, y: DECK - 0.41, z: BACK_Z - 0.03, driver: false, stand: { x: x * 0.6, y: DECK, z: BACK_Z + 0.75 } })),
]

// Solid parts for the walk-in cabin, in the bus frame: [w, h, d, x, y0, z]
// boxes. trip.js hangs them on the bus's kinematic body, so they ride with it.
// DOOR_SOLID fills the doorway while the door is shut.
const t = 0.2 // collider wall thickness (inner face 0.08 m inside the drawn wall)
export const DOOR_SOLID = [t, BUS.door.top, BUS.door.z1 - BUS.door.z0, DS * (HW - t / 2), 0, (BUS.door.z0 + BUS.door.z1) / 2]
export const SOLIDS = (() => {
  const L0 = BUS.z0
  const L1 = BUS.z1
  const zc = (L0 + L1) / 2
  const len = L1 - L0
  const top = BUS.roof
  const { door, hood } = BUS
  const s = [
    [BUS.W, DECK, len, 0, 0, zc], // floor slab (no walking under the bus)
    [BUS.W - 0.6, hood.top, hood.z1 - L1, 0, 0, (L1 + hood.z1) / 2], // the hood
    [t, top, len, -DS * (HW - t / 2), 0, zc], // wall on the driver's side
    [t, top, door.z0 - L0, DS * (HW - t / 2), 0, (L0 + door.z0) / 2], // door side, behind the door
    [t, top, L1 - door.z1, DS * (HW - t / 2), 0, (door.z1 + L1) / 2], // door side, ahead of the door
    [t, top - door.top, door.z1 - door.z0, DS * (HW - t / 2), door.top, (door.z0 + door.z1) / 2], // over the door
    [BUS.W, top, t, 0, 0, L0 + t / 2], // rear wall
    [BUS.W, top, t, 0, 0, L1 - t / 2], // front wall + windscreen
    [BUS.W, top - CEIL, len, 0, CEIL, zc], // roof
    [HALF - PX0, PLAT, Z1 - PZ0, (PX0 + HALF) / 2, 0, (PZ0 + Z1) / 2], // driver's platform
    [STEP_W, (DECK + PLAT) / 2, Z1 - PZ0, PX0 - STEP_W / 2, 0, (PZ0 + Z1) / 2], // its step
    [HALF - PX0, CEIL - PLAT, 0.1, (PX0 + HALF) / 2, PLAT, PZ0], // cage behind the driver
    [HALF - PX0, 0.86, 0.42, (PX0 + HALF) / 2, PLAT, Z1 - 0.21], // dashboard, driver's side
    [PX0 - STEP_W + HALF, 1.5 - DECK, 0.3, (PX0 - STEP_W - HALF) / 2, DECK, Z1 - 0.15], // ledge, door side
    [0.6, 1.3, 0.62, DRV.x, PLAT, DRV.z - 0.05], // driver's seat
  ]
  // Boarding steps outside the door, down to the ground (bus.js STEPS).
  for (const [x0, x1, top] of STEPS) s.push([x1 - x0, top + BUS.lift, door.z1 - door.z0 - 0.3, DS * ((x0 + x1) / 2), -BUS.lift, (door.z0 + door.z1) / 2])
  // Benches: seat block + backrest (a little narrower than drawn, so the aisle stays walkable).
  for (const z of ROWS) {
    for (const k of [-1, 1]) {
      s.push([BENCH_W - 0.1, 0.52, 0.5, k * BENCH_X, DECK, z])
      s.push([BENCH_W - 0.1, 1.3, 0.12, k * BENCH_X, DECK, z - 0.28])
    }
  }
  s.push([HALF * 2, 0.52, 0.5, 0, DECK, BACK_Z], [HALF * 2, 1.3, 0.12, 0, DECK, BACK_Z - 0.28])
  // Wheel wells.
  for (const k of [-1, 1]) s.push([HALF - WELL.x0, WELL.top - DECK, WELL.z1 - WELL.z0, k * (WELL.x0 + HALF) / 2, DECK, (WELL.z0 + WELL.z1) / 2])
  return s
})()

// The binnacle face: a fuel gauge (left, painted needle) and the speedometer (right;
// its needle is a separate mesh turned by setControls).
function gaugesTexture() {
  return canvasTexture(512, 160, (ctx, w, h) => {
    ctx.fillStyle = '#0d0f14'
    ctx.fillRect(0, 0, w, h)
    const dial = (cx, label, red) => {
      const cy = h - 30
      for (let i = 0; i <= 12; i++) {
        const a = Math.PI + (i / 12) * Math.PI
        const r0 = i % 3 === 0 ? 90 : 100
        ctx.lineWidth = i % 3 === 0 ? 6 : 4
        ctx.strokeStyle = red(i) ? '#ff4a3a' : '#ffffff'
        ctx.beginPath()
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0)
        ctx.lineTo(cx + Math.cos(a) * 114, cy + Math.sin(a) * 114)
        ctx.stroke()
      }
      signText(ctx, label, cx, cy - 8, 30, { fill: label === 'FUEL' ? '#ff5a4a' : '#ffffff', line: 0, weight: 600 })
      return cy
    }
    const cy = dial(w * 0.25, 'FUEL', (i) => i <= 2)
    dial(w * 0.75, 'mph', (i) => i >= 10)
    // E and F at the fuel dial's ends (its needle is a mesh, setFuel).
    signText(ctx, 'E', w * 0.25 - 72, cy - 4, 26, { fill: '#ff5a4a', line: 0, weight: 600 })
    signText(ctx, 'F', w * 0.25 + 72, cy - 4, 26, { fill: '#ffffff', line: 0, weight: 600 })
  })
}

// The fuel cap: on the door side (-X), behind the door, low on the body panel. In
// the bus frame; trip.js turns it into a world point for pumping / pouring.
export const FUEL_CAP = { x: DS * (HW + 0.06), y: 1.05, z: -5.25 }

// The order monitor's screen: ACCEPT / DECLINE.
function panelTexture() {
  return canvasTexture(256, 200, (ctx, w) => {
    ctx.fillStyle = '#1f3e8f'
    ctx.fillRect(0, 0, w, 200)
    signText(ctx, 'NEW ORDER', w / 2, 20, 24, { fill: '#ffe37a', line: 0 })
    const btn = (y, fill, text) => {
      ctx.fillStyle = '#10204a'
      roundRect(ctx, 18, y + 6, w - 36, 64, 10)
      ctx.fill()
      ctx.fillStyle = fill
      roundRect(ctx, 18, y, w - 36, 64, 10)
      ctx.fill()
      signText(ctx, text, w / 2, y + 33, 40, { fill: '#fff7d6', stroke: '#2a1a12', line: 7 })
    }
    btn(42, '#7fe6a6', 'ACCEPT')
    btn(120, '#f2736b', 'DECLINE')
  })
}

// The cage's broken stretch (x range on its partition): bent or missing bars until the
// tutorial's weld (tutorial.js). CAGE_WELD is the point to weld at, in the bus frame
// (the player reaches it from the aisle, the cage is up on the driver's platform).
const CAGE_GAP = [1.35, 2.35]
export const CAGE_WELD = { x: (CAGE_GAP[0] + CAGE_GAP[1]) / 2, y: PLAT + 1.6, z: PZ0, stand: { x: 0.6, z: PZ0 - 1.1 } }

// The bars across the gap: `fixed` straight ones, `broken` two bent stubs + a gap.
function cageBars() {
  const bars = mat('#4b4f57', { roughness: 0.5, metalness: 0.6 })
  const fresh = mat('#8d939c', { roughness: 0.35, metalness: 0.8 })
  const fixed = new Group()
  const broken = new Group()
  const nb = Math.round((HALF - PX0) / 0.14)
  const h = CEIL - PLAT - 0.05
  for (let i = 0; i <= nb; i++) {
    const x = PX0 + ((HALF - PX0) * i) / nb
    if (x <= CAGE_GAP[0] || x >= CAGE_GAP[1]) continue
    cyl(fixed, 0.018, 0.018, h, fresh, x, (PLAT + CEIL) / 2, PZ0, { seg: 5 })
    // Broken: a stub up from the bottom and one down from the top, bent out toward the aisle.
    cyl(broken, 0.016, 0.016, 0.9, bars, x, PLAT + 0.45, PZ0 - 0.12, { rx: -0.35 + (i % 2) * 0.2, seg: 5 })
    cyl(broken, 0.016, 0.016, 1.1, bars, x, CEIL - 0.6, PZ0 - 0.1, { rx: 0.3 - (i % 3) * 0.12, seg: 5 })
  }
  // Weld seams where the new bars meet the rails.
  for (const y of [PLAT + 1.0, CEIL - 0.08]) box(fixed, CAGE_GAP[1] - CAGE_GAP[0], 0.07, 0.07, fresh, (CAGE_GAP[0] + CAGE_GAP[1]) / 2, y, PZ0)
  return { fixed: bake(fixed, true), broken: bake(broken, true) }
}

// Floor, benches, wells, rails, poles, light strip, platform, cage, dash (bus frame).
function cabin(g) {
  const floor = mat('#6a6e75', { roughness: 0.9 })
  const seat = mat('#8a6f58', { roughness: 0.85 })
  const leg = mat('#1d2026', { roughness: 0.7 })
  const rail = mat('#d8c9b8', { roughness: 0.3, metalness: 0.7 })
  const bars = mat('#4b4f57', { roughness: 0.5, metalness: 0.6 })
  const steel = mat('#3a3d44', { roughness: 0.8 })
  const nosing = mat('#e2b21c', { roughness: 0.6 })
  const navy = mat('#2b3a6b', { roughness: 0.6 })
  const well = mat('#55504c', { roughness: 0.85 })
  // Plain rubber floor covering, wall to wall.
  box(g, HALF * 2, 0.03, Z1 - Z0, floor, 0, DECK - 0.015, (Z0 + Z1) / 2)
  // Yellow edge at the doorway (it is one step down to the street).
  box(g, 0.12, 0.031, BUS.door.z1 - BUS.door.z0 - 0.2, nosing, DS * (HALF - 0.06), DECK - 0.01, (BUS.door.z0 + BUS.door.z1) / 2)
  // Benches facing forward, two players wide.
  const bench = (x, z, w) => {
    box(g, w, 0.14, 0.5, seat, x, DECK + 0.45, z, { round: 0.04 })
    box(g, w, 0.8, 0.12, seat, x, DECK + 0.95, z - 0.28, { rx: -0.1, round: 0.04 })
    box(g, w - 0.1, 0.08, 0.08, rail, x, DECK + 1.38, z - 0.3) // grab bar on top of the back
    for (const dx of [-0.42, 0.42]) box(g, 0.08, 0.4, 0.08, leg, x + (dx * w) / 1.2, DECK + 0.2, z)
  }
  for (const z of ROWS) for (const s of [-1, 1]) bench(s * BENCH_X, z, BENCH_W)
  bench(0, BACK_Z, HALF * 2)
  // Rear wheel wells.
  for (const s of [-1, 1]) box(g, HALF - WELL.x0, WELL.top - DECK, WELL.z1 - WELL.z0, well, s * (WELL.x0 + HALF) / 2, (DECK + WELL.top) / 2, (WELL.z0 + WELL.z1) / 2, { round: 0.06 })
  // One long light strip down the middle of the ceiling, grab rails either side
  // of it on hangers, poles at the doorway and by the driver's step.
  const tube = neon('#fff4d8', 2)
  box(g, 0.34, 0.06, Z1 - Z0 - 2.2, mat('#d9dde3', { roughness: 0.5 }), 0, CEIL - 0.05, (Z0 + Z1) / 2 - 0.6)
  box(g, 0.24, 0.04, Z1 - Z0 - 2.4, tube, 0, CEIL - 0.09, (Z0 + Z1) / 2 - 0.6)
  const r0 = Z0 + 1.2
  const r1 = PZ0 - 0.6
  for (const s of [-1, 1]) {
    cyl(g, 0.04, 0.04, r1 - r0, rail, s * 0.95, CEIL - 0.6, (r0 + r1) / 2, { rx: Math.PI / 2, seg: 8 })
    for (let z = r0 + 0.3; z < r1; z += 3) cyl(g, 0.025, 0.025, 0.6, rail, s * 0.95, CEIL - 0.3, z, { seg: 6 })
  }
  for (const [x, z] of [[DS * 1.1, BUS.door.z0 - 0.25], [PX0 - STEP_W - 0.08, PZ0 - 0.1], [DS * 0.75, -9.25]]) cyl(g, 0.04, 0.04, CEIL - DECK, rail, x, (DECK + CEIL) / 2, z, { seg: 8 })
  // Driver's platform with its step (yellow nosing on the edges).
  box(g, HALF - PX0, PLAT - DECK, Z1 - PZ0, steel, (PX0 + HALF) / 2, (DECK + PLAT) / 2, (PZ0 + Z1) / 2)
  const mid = (DECK + PLAT) / 2
  box(g, STEP_W, mid - DECK, Z1 - PZ0, steel, PX0 - STEP_W / 2, (DECK + mid) / 2, (PZ0 + Z1) / 2)
  for (const [x, y] of [[PX0 + 0.05, PLAT], [PX0 - STEP_W + 0.05, mid]]) box(g, 0.1, 0.02, Z1 - PZ0 - 0.05, nosing, x, y + 0.01, (PZ0 + Z1) / 2)
  // Cage partition behind the driver, on the platform's back edge.
  // (The bars in CAGE_GAP are drawn by cageBars(): broken until welded.)
  const nb = Math.round((HALF - PX0) / 0.14)
  for (let i = 0; i <= nb; i++) {
    const x = PX0 + ((HALF - PX0) * i) / nb
    if (x > CAGE_GAP[0] && x < CAGE_GAP[1]) continue
    cyl(g, 0.016, 0.016, CEIL - PLAT - 0.05, bars, x, (PLAT + CEIL) / 2, PZ0, { seg: 5 })
  }
  for (const y of [PLAT + 0.08, PLAT + 1.0, CEIL - 0.08]) box(g, HALF - PX0, 0.05, 0.05, bars, (PX0 + HALF) / 2, y, PZ0)
  box(g, HALF - PX0, PLAT - DECK + 0.02, 0.06, bars, (PX0 + HALF) / 2, (DECK + PLAT) / 2, PZ0 - 0.02)
  // Dashboard under the windscreen: deep on the driver's side, a low ledge by the door.
  box(g, HALF - PX0, 0.86, 0.42, navy, (PX0 + HALF) / 2, PLAT + 0.43, Z1 - 0.21)
  const lx0 = -HALF
  const lx1 = PX0 - STEP_W
  box(g, lx1 - lx0, 1.5 - DECK, 0.3, navy, (lx0 + lx1) / 2, (DECK + 1.5) / 2, Z1 - 0.15)
}

// The driver's corner: seat, binnacle, column, radio, monitor housing, printer.
// Positions are measured from the driver's seat (DRV) and the platform top.
function cockpit(g) {
  const leg = mat('#1d2026', { roughness: 0.7 })
  const navy = mat('#24315c', { roughness: 0.6 })
  const blue = mat('#2c3f9a', { roughness: 0.6 })
  const grey = mat('#cfd2d6', { roughness: 0.6 })
  const plastic = mat('#e7e3dc', { roughness: 0.5 })
  const black = mat('#141518', { roughness: 0.5 })
  const casing = mat('#6d5a56', { roughness: 0.6 })
  const { x, z } = DRV
  const P = PLAT
  // Seat.
  cyl(g, 0.06, 0.06, 0.38, leg, x, P + 0.19, z, { seg: 8 })
  box(g, 0.56, 0.14, 0.52, blue, x, P + 0.45, z, { round: 0.05 })
  box(g, 0.54, 0.85, 0.12, blue, x, P + 0.95, z - 0.3, { rx: -0.1, round: 0.05 })
  // Binnacle hood over the gauges, and the steering column.
  box(g, 0.48, 0.24, 0.3, navy, x, P + 1.02, z + 0.85, { rx: 0.25, round: 0.04 })
  cyl(g, 0.04, 0.04, 0.4, leg, x, P + 0.87, z + 0.62, { rx: -1.0, seg: 8 })
  // Radio on the dash by the side window: case, two speakers, a display, the aerial.
  const rx = x + 0.38
  const rz = z + 0.85
  box(g, 0.24, 0.15, 0.12, plastic, rx, P + 0.94, rz, { round: 0.02 })
  for (const k of [-1, 1]) cyl(g, 0.042, 0.042, 0.02, black, rx + k * 0.072, P + 0.94, rz - 0.06, { rx: Math.PI / 2, seg: 14 })
  box(g, 0.05, 0.04, 0.02, black, rx, P + 0.98, rz - 0.061)
  cyl(g, 0.006, 0.006, 0.35, grey, rx + DS * 0.08, P + 1.15, rz + 0.04, { rz: DS * 0.7, seg: 4 })
  // The order monitor (a boxy CRT) on the dash between the driver and the door, turned toward the driver.
  box(g, 0.42, 0.32, 0.34, casing, MON.x, MON.y, MON.z, { ry: MON.ry, round: 0.03 })
  box(g, 0.28, 0.2, 0.2, casing, MON.x - Math.sin(MON.ry) * 0.2, MON.y + 0.01, MON.z - Math.cos(MON.ry) * 0.2, { ry: MON.ry })
  // Printer and a printed sheet beside it.
  box(g, 0.34, 0.14, 0.24, plastic, x - 1.28, P + 0.93, z + 1.0, { round: 0.02 })
  box(g, 0.26, 0.012, 0.2, mat('#ffffff', { roughness: 0.9 }), x - 1.28, P + 1.005, z + 0.98, { rx: 0.15 })
}
// The monitor: centre, and `ry` = the direction its screen faces (toward the driver's head).
const MON = { x: DRV.x - 0.7, y: PLAT + 1.025, z: DRV.z + 0.91, ry: 0 }
MON.ry = Math.atan2(DRV.x - MON.x, DRV.z + 0.01 - MON.z)

// A bobblehead on the dash by the driver's side window (a generic guard: cap, badge,
// on a spring neck): its head nods and wobbles with the bus (trip.js drives setSwing).
function bobblehead() {
  const g = new Group()
  const navy = mat('#25366e', { roughness: 0.55 })
  const skin = mat('#e0b48e', { roughness: 0.6 })
  const gold = mat('#e2b33c', { roughness: 0.35, metalness: 0.6 })
  const dark = mat('#1b1c20', { roughness: 0.5 })
  cyl(g, 0.06, 0.065, 0.025, dark, 0, 0.0125, 0, { seg: 14 }) // base
  cyl(g, 0.045, 0.05, 0.12, navy, 0, 0.085, 0, { seg: 12 }) // body
  box(g, 0.025, 0.03, 0.006, gold, 0.022, 0.11, 0.046) // badge
  for (const k of [-1, 1]) cyl(g, 0.014, 0.014, 0.08, navy, k * 0.055, 0.1, 0, { rz: k * 0.35, seg: 6 }) // arms
  const neck = new Group()
  neck.position.y = 0.15
  g.add(neck)
  cyl(neck, 0.008, 0.008, 0.03, mat('#b9bcc2', { metalness: 0.8, roughness: 0.3 }), 0, 0.015, 0, { seg: 6 }) // the spring
  const head = new Mesh(new SphereGeometry(0.06, 14, 10), skin)
  head.position.y = 0.075
  head.scale.set(1, 1.05, 0.95)
  neck.add(head)
  cyl(neck, 0.058, 0.062, 0.035, navy, 0, 0.12, 0, { seg: 14 }) // cap
  box(neck, 0.08, 0.008, 0.05, navy, 0, 0.105, 0.05) // peak
  box(neck, 0.018, 0.016, 0.004, gold, 0, 0.125, 0.06) // cap badge
  for (const k of [-1, 1]) box(neck, 0.012, 0.012, 0.004, dark, k * 0.022, 0.08, 0.056) // eyes
  box(neck, 0.03, 0.006, 0.004, mat('#8a3b33'), 0, 0.05, 0.056) // a stern mouth
  return { g, neck }
}

// Hand straps hanging off the ceiling grab rails (one InstancedMesh): they swing as one,
// each a beat behind the one in front, with the bus's accelerations (setSwing).
const STRAP_TOP = CEIL - 0.6
function strapMesh() {
  const len = 0.36
  const geo = mergeGeometries([
    new BoxGeometry(0.035, len, 0.012).translate(0, -len / 2, 0),
    new TorusGeometry(0.06, 0.013, 6, 14).translate(0, -len - 0.055, 0),
  ])
  const zs = []
  for (let z = Z0 + 1.6; z < PZ0 - 0.9; z += 1.5) zs.push(z)
  const spots = []
  for (const s of [-1, 1]) for (const z of zs) spots.push({ x: s * 0.95, z })
  const m = new InstancedMesh(geo, mat('#26272b', { roughness: 0.6 }), spots.length)
  m.frustumCulled = false
  return { m, spots }
}

// Hands gripping the wheel at ten and two (children of the wheel, so they turn with it).
function hands(steering) {
  const skin = mat(CHARACTER_COLORS.skin, { roughness: 0.7 })
  const sleeve = mat(CHARACTER_COLORS.suit, { roughness: 0.8 })
  const g = new Group()
  for (const s of [-1, 1]) {
    const a = s * 0.95 // rad from the top of the rim
    const hand = new Group()
    hand.position.set(Math.sin(a) * 0.23, Math.cos(a) * 0.23, -0.035)
    hand.rotation.z = -a
    box(hand, 0.08, 0.1, 0.07, skin, 0, 0, 0, { round: 0.025 })
    box(hand, 0.03, 0.06, 0.05, skin, -s * 0.045, 0.01, -0.01, { round: 0.012 }) // thumb
    cyl(hand, 0.04, 0.045, 0.16, sleeve, 0, -0.02, -0.1, { rx: 1.2, seg: 10 }) // cuff, toward the driver
    g.add(hand)
  }
  g.visible = false
  steering.add(g)
  return g
}

// The two door leaves (shut while the bus is on the road).
function doorLeaves() {
  const g = new Group()
  const glass = mat('#a9cfe3', { transparent: true, opacity: 0.22, roughness: 0.05, metalness: 0.2, depthWrite: false })
  const frame = mat('#1d2026', { roughness: 0.7 })
  const { z0, z1, top } = BUS.door
  const w = (z1 - z0) / 2
  const x = DS * (HW - BUS.T / 2)
  for (const k of [0, 1]) {
    const zc = z0 + w * (k + 0.5)
    box(g, 0.05, top - DECK - 0.1, w - 0.12, glass, x, (top + DECK) / 2, zc)
    for (const dz of [-1, 1]) box(g, 0.08, top - DECK, 0.06, frame, x, (top + DECK) / 2, zc + (dz * (w - 0.06)) / 2)
    for (const y of [DECK + 0.05, top - 0.05, 1.6]) box(g, 0.08, 0.08, w - 0.06, frame, x, y, zc)
  }
  return bake(g, false)
}

// Bus upgrades you can see (upgrades.js): one group per key, shown by setUpgrades().
function upgradeParts() {
  const steel = mat('#3a3d42', { roughness: 0.45, metalness: 0.7 })
  const chrome = mat('#c9ced4', { roughness: 0.25, metalness: 0.9 })
  const yellow = mat('#f2b632', { roughness: 0.5 })
  const rubber = mat('#1c1c1e', { roughness: 0.85 })
  const plate = mat('#55595f', { roughness: 0.6, metalness: 0.6 })
  const parts = {}
  const part = (key) => {
    const g = new Group()
    g.visible = false
    parts[key] = g
    return g
  }
  const H = BUS.hood
  // Ram bar: a heavy push frame ahead of the hood, with yellow and black ends.
  const ram = part('ram')
  for (const y of [0.75, 1.55]) box(ram, BUS.W - 0.6, 0.28, 0.28, steel, 0, y, H.z1 + 0.55)
  for (const x of [-2.6, -1.2, 0, 1.2, 2.6]) box(ram, 0.22, 1.2, 0.26, steel, x, 1.15, H.z1 + 0.58)
  for (const x of [-1.6, 1.6]) box(ram, 0.2, 0.2, 0.9, steel, x, 1.15, H.z1 + 0.1)
  for (const s of [-1, 1]) box(ram, 0.5, 1.1, 0.3, yellow, s * (BUS.W / 2 - 0.55), 1.15, H.z1 + 0.6)
  // Winch: a drum and hook on the front bumper (under the ram when both are fitted).
  const winch = part('winch')
  box(winch, 1.6, 0.5, 0.5, steel, 0, 0.45, H.z1 + 0.3)
  cyl(winch, 0.26, 0.26, 1.2, mat('#7a5a2e', { roughness: 0.7 }), 0, 0.45, H.z1 + 0.62, { rz: Math.PI / 2, seg: 12 })
  box(winch, 0.16, 0.3, 0.12, chrome, 0, 0.3, H.z1 + 0.95)
  // Spotlights: two big lamps on the roof's front edge.
  const spot = part('spotlights')
  for (const x of [-2.2, 2.2]) {
    box(spot, 0.12, 0.4, 0.12, steel, x, BUS.roof + 0.2, BUS.z1 - 0.4)
    cyl(spot, 0.34, 0.3, 0.4, chrome, x, BUS.roof + 0.55, BUS.z1 - 0.3, { rx: Math.PI / 2, seg: 14 })
    cyl(spot, 0.28, 0.28, 0.02, neon('#fff6d8', 2), x, BUS.roof + 0.55, BUS.z1 - 0.09, { rx: Math.PI / 2, seg: 14 })
  }
  // Roof rack with two spare tyres strapped on.
  const roof = part('roof')
  for (const x of [-2.4, 2.4]) box(roof, 0.12, 0.12, 8, steel, x, BUS.roof + 0.35, -3)
  for (const z of [-6.8, -4.2, -1.6, 0.8]) box(roof, 4.9, 0.1, 0.1, steel, 0, BUS.roof + 0.35, z)
  for (const x of [-2.4, 2.4]) for (const z of [-6.8, 0.8]) box(roof, 0.1, 0.35, 0.1, steel, x, BUS.roof + 0.17, z)
  for (const z of [-5.3, -2.7]) {
    cyl(roof, 0.75, 0.75, 0.5, rubber, -0.9, BUS.roof + 0.65, z, { seg: 16 })
    cyl(roof, 0.36, 0.36, 0.52, chrome, -0.9, BUS.roof + 0.65, z, { seg: 12 })
  }
  // CB radio: an aerial whip at the back corner of the roof.
  const cb = part('cb')
  box(cb, 0.2, 0.12, 0.2, steel, -BUS.W / 2 + 0.4, BUS.roof + 0.06, BUS.z0 + 0.6)
  cyl(cb, 0.02, 0.035, 2.6, rubber, -BUS.W / 2 + 0.4, BUS.roof + 1.4, BUS.z0 + 0.6, { seg: 6 })
  // Armor plating: riveted plates down both sides below the windows.
  const armor = part('armor')
  for (const s of [-1, 1]) for (let z = BUS.z0 + 1.6; z < BUS.z1 - 1; z += 2.1) {
    if (s === BUS.door.side && z > BUS.door.z0 - 1 && z < BUS.door.z1 + 1) continue
    box(armor, 0.08, 1.0, 2.0, plate, s * (BUS.W / 2 + 0.06), 0.95, z)
    for (const dz of [-0.85, 0.85]) for (const y of [0.55, 1.35]) box(armor, 0.05, 0.08, 0.08, chrome, s * (BUS.W / 2 + 0.11), y, z + dz)
  }
  return parts
}

export function buildRideBus() {
  const bus = makeBus('wreck', { hollow: true, lift: false }) // trip.js lifts the whole pose by BUS.lift
  const root = new Group()
  root.add(bus.root)
  const inside = new Group()
  cabin(inside)
  cockpit(inside)
  const baked = bake(inside, false)
  baked.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true
  })
  root.add(baked)
  const door = doorLeaves()
  door.visible = false
  root.add(door)
  const cage = cageBars()
  root.add(cage.fixed, cage.broken)
  cage.fixed.visible = false

  const parts = upgradeParts()
  let skinKey = 'wreck|false'
  let skinBody = bus.root.children[0] // the painted body (the wheels are a sibling)
  for (const g of Object.values(parts)) root.add(g)

  // Dynamic parts.
  // Gauges: fuel + speedometer under the binnacle hood, tilted up toward the driver.
  const face = new Mesh(new PlaneGeometry(0.46, 0.144), new MeshBasicMaterial({ map: gaugesTexture() }))
  face.position.set(DRV.x, PLAT + 1.01, DRV.z + 0.685)
  face.rotation.set(0.35, Math.PI, 0)
  root.add(face)
  const needlePivot = new Group()
  needlePivot.position.set(0.115, -0.045, 0.002) // the speedo's centre (right half of the face)
  const needle = new Mesh(new PlaneGeometry(0.006, 0.078), new MeshBasicMaterial({ color: '#ff3a2a' }))
  needle.position.y = 0.039
  needlePivot.add(needle)
  face.add(needlePivot)
  // Fuel needle: the same kind of mesh on the left dial (setFuel).
  const fuelPivot = new Group()
  fuelPivot.position.set(-0.115, -0.045, 0.002)
  const fuelNeedle = new Mesh(new PlaneGeometry(0.006, 0.072), new MeshBasicMaterial({ color: '#ffffff' }))
  fuelNeedle.position.y = 0.036
  fuelPivot.add(fuelNeedle)
  face.add(fuelPivot)
  // Fuel cap on the outside of the body (door side): a dark plate with a red cap.
  const cap = new Group()
  box(cap, 0.04, 0.5, 0.5, mat('#26282d', { roughness: 0.6 }), 0, 0, 0)
  cyl(cap, 0.16, 0.16, 0.08, mat('#c8262c', { roughness: 0.45 }), DS * 0.04, 0, 0, { rz: Math.PI / 2, seg: 14 })
  cap.position.set(FUEL_CAP.x - DS * 0.04, FUEL_CAP.y, FUEL_CAP.z)
  root.add(cap)
  // Monitor screen with the order on it.
  const panelTex = panelTexture()
  const screen = new Mesh(
    new PlaneGeometry(0.32, 0.25),
    new MeshStandardMaterial({ map: panelTex, emissiveMap: panelTex, emissive: 0xffffff, emissiveIntensity: 0.45, roughness: 0.3, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  )
  const out = 0.17 + INSET // the casing's front face, toward the driver
  screen.position.set(MON.x + Math.sin(MON.ry) * out, MON.y + 0.01, MON.z + Math.cos(MON.ry) * out)
  screen.rotation.y = MON.ry
  root.add(screen)
  // Steering wheel (turns with the steering), with the driver's hands on it.
  const wheelPivot = new Group()
  wheelPivot.position.set(DRV.x, PLAT + 0.98, DRV.z + 0.47) // its rim sits just under the gauges in the driver's view
  wheelPivot.rotation.x = -0.75
  const rim = mat('#2a1f1c', { roughness: 0.6 })
  const steering = new Mesh(new TorusGeometry(0.23, 0.026, 8, 28), rim)
  steering.castShadow = true
  steering.add(new Mesh(new TorusGeometry(0.06, 0.035, 6, 14), rim))
  // Three spokes from the hub to the rim (down, and out to both sides).
  for (const a of [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]) box(steering, 0.024, 0.17, 0.016, rim, Math.sin(a) * 0.145, -Math.cos(a) * 0.145, 0, { rz: a })
  wheelPivot.add(steering)
  const grip = hands(steering)
  root.add(wheelPivot)

  // The dash bobblehead and the hand straps (animated by setSwing).
  const bob = bobblehead()
  bob.g.position.set(3.2, PLAT + 0.86, Z1 - 0.26)
  bob.g.rotation.y = Math.PI + 0.5 // faces the driver
  root.add(bob.g)
  const straps = strapMesh()
  root.add(straps.m)
  const so = new Object3D()
  const setStraps = (fore, side) => {
    straps.spots.forEach((p, i) => {
      // Straps further back lag a little (the swing runs down the bus).
      const lag = 1 - 0.04 * (i % (straps.spots.length / 2))
      so.position.set(p.x, STRAP_TOP, p.z)
      so.rotation.set(fore * lag, 0, side * lag)
      so.updateMatrix()
      straps.m.setMatrixAt(i, so.matrix)
    })
    straps.m.instanceMatrix.needsUpdate = true
  }
  setStraps(0, 0)

  // Front wheels steer about Y after rolling about X.
  for (const w of bus.wheels.slice(0, 2)) w.rotation.order = 'YXZ'

  return {
    root,
    roll: (d) => bus.roll(d),
    // Swinging things in the cabin: fore / side = the straps' swing (rad about X / Z),
    // nodX / nodZ = the bobblehead's head tilt (rad, bus frame).
    setSwing(fore, side, nodX, nodZ) {
      setStraps(fore, side)
      // The figure is turned to face the driver: turn the bus-frame tilt into its own frame.
      const a = -bob.g.rotation.y
      bob.neck.rotation.set(nodX * Math.cos(a) - nodZ * Math.sin(a), 0, nodX * Math.sin(a) + nodZ * Math.cos(a))
    },
    // Each wheel's offset below the body's rest (suspension.js drop, its wheel order:
    // front +X, front -X, rear +X, rear -X; bus.js orders front -X, front +X, rear -X, rear +X).
    setWheelDrop(drop) {
      for (let i = 0; i < 4; i++) bus.wheels[WHEEL_MESH[i]].position.y = BUS.wheel.cy - drop[i]
    },
    // steer -1..1 (steering wheel), steerAngle (front wheels, rad), speed in mph for the needle.
    setControls(steer, steerAngle, mph) {
      for (const w of bus.wheels.slice(0, 2)) w.rotation.y = steerAngle
      steering.rotation.z = -steer * 2.2
      needlePivot.rotation.z = Math.PI / 2 - Math.min(1, Math.abs(mph) / 80) * Math.PI
    },
    // The cage's broken stretch: welded (true) or bent and gapped (false).
    setCageFixed(on) {
      cage.fixed.visible = on
      cage.broken.visible = !on
    },
    // Fuel gauge needle, 0 (E, left) .. 1 (F, right).
    setFuel(frac) {
      fuelPivot.rotation.z = Math.PI / 2 - Math.min(1, Math.max(0, frac)) * Math.PI
    },
    // Repaints the bus (the equipped lobby skin, perks.js busSkin): swaps the body, keeps the wheels.
    setSkin({ variant, armored = false }) {
      const key = variant + '|' + armored
      if (key === skinKey) return
      skinKey = key
      const body = makeBus(variant, { hollow: true, armored, wheels: false, lift: false }).root.children[0]
      bus.root.remove(skinBody)
      bus.root.add(body)
      skinBody = body
    },
    // Shows the fitted upgrades: has(key) -> bool (upgrades.js hasUpgrade).
    setUpgrades(has) {
      for (const [k, g] of Object.entries(parts)) g.visible = has(k)
    },
    // The driver's hands on the wheel (first person at the wheel).
    setHands(on) {
      grip.visible = on
    },
    // The door leaves (shut = drawn in the doorway).
    setDoor(shut) {
      door.visible = shut
    },
  }
}
