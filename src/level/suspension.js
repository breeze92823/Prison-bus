import { TRIP } from '../config.js'
import { BUS } from '../lobby/bus.js'

// The ride bus's sprung body (trip.js): four wheels on tyres, a rigid body on four
// springs over them. trip.js still moves the bus along the road (x, z, heading);
// this only decides how the body sits and moves up and down on top of that:
//   heave (height at the bus origin), pitch and roll (as slopes: rise per metre
//   forward and per metre toward +X), each with its own velocity.
// Each wheel is a small mass on a stiff tyre spring over the ground under it and
// under the body's corner spring: a dip lets it drop away, a rim punches it up, and
// the body takes that through its springs and dampers, so a pothole is a drop and a
// thump, a crest floats it, a dip squats it. Braking dives the nose, the throttle
// squats the tail and a bend leans the body out (inertia through the springs, so it
// overshoots a little and settles, like a real bus). Units are per unit sprung mass.
// Wheels: 0 front +X (the driver's side), 1 front -X, 2 rear +X, 3 rear -X
// (CONDITION's tyre order).
const S = TRIP.drive.susp
const TAU = Math.PI * 2
export const WHEEL_A = [BUS.wheel.front, BUS.wheel.front, BUS.wheel.rear, BUS.wheel.rear]
export const WHEEL_S = [BUS.wheel.x, -BUS.wheel.x, BUS.wheel.x, -BUS.wheel.x]
const MA2 = WHEEL_A.reduce((s, a) => s + a * a, 0) / 4
const MS2 = WHEEL_S.reduce((s, x) => s + x * x, 0) / 4
const AXLE_F = BUS.wheel.front
const AXLE_R = BUS.wheel.rear
const TRACK = BUS.wheel.x

const GRAV = 9.8
const MU = 0.12 // wheel mass / sprung corner mass
const wH = TAU * S.heaveHz
const wP = TAU * S.pitchHz
const wR = TAU * S.rollHz
const K = wH * wH // corner spring
const C = 2 * S.damp * wH // corner damper
const IP = (K * MA2) / (wP * wP) // pitch inertia (sets the pitch frequency)
const IR = (K * MS2) / (wR * wR) // roll inertia
const wT = TAU * S.tyreHz
const KT = MU * wT * wT // tyre spring
const CT = 2 * S.tyreDamp * wT * MU // tyre damper
// Static load per corner (the body's weight sits nearer the rear axle's... wherever the
// axles put it: no pitch moment at rest), and each tyre's squash under it.
const LOAD_F = (2 * GRAV * -AXLE_R) / (AXLE_F - AXLE_R)
const LOAD_R = (2 * GRAV * AXLE_F) / (AXLE_F - AXLE_R)
const LOAD = [LOAD_F, LOAD_F, LOAD_R, LOAD_R]
const SAGS = LOAD.map((l) => (l + MU * GRAV) / KT)
const P_MAX = 0.05 // body slope limits (~3° pitch, ~4.5° roll)
const R_MAX = 0.08
const STOP = K * 14 // bump stop past `travel`
const SUB = 1 / 240 // s, longest inner step

export function createSuspension() {
  const lift = BUS.lift
  const b = { y: 0, vy: 0, ay: 0, p: 0, vp: 0, ap: 0, r: 0, vr: 0, ar: 0 }
  const w = [0, 0, 0, 0] // wheel contact heights
  const wv = [0, 0, 0, 0]
  const g0 = [0, 0, 0, 0] // ground under each wheel at the start of the step
  const gv = [0, 0, 0, 0] // and how fast it rises under the wheel (m/s)
  const hit = [0, 0, 0, 0] // the hardest punch from below this step (m/s), per wheel
  const drop = [0, 0, 0, 0] // wheel centre offset from the rest position (m, + = down from the body)
  let ready = false

  // Sits the body at rest on ground heights g (4).
  function reset(g) {
    for (let i = 0; i < 4; i++) {
      w[i] = g[i] - SAGS[i]
      wv[i] = 0
      g0[i] = g[i]
      gv[i] = 0
      hit[i] = 0
      drop[i] = 0
    }
    b.p = ((g[0] + g[1]) / 2 - (g[2] + g[3]) / 2) / (AXLE_F - AXLE_R)
    b.r = ((g[0] + g[2]) / 2 - (g[1] + g[3]) / 2) / (2 * TRACK)
    b.y = (g[2] + g[3]) / 2 - AXLE_R * b.p + lift
    b.vy = b.vp = b.vr = b.ay = b.ap = b.ar = 0
    ready = true
  }

  // One step of dt s: g = ground heights under the wheels now (4), ax = forward
  // acceleration (m/s², + speeding up), ay = sideways (+ toward +X).
  function step(dt, g, ax, ay) {
    if (!ready) reset(g)
    for (let i = 0; i < 4; i++) {
      gv[i] = (g[i] - g0[i]) / dt
      hit[i] = 0
    }
    const n = Math.max(1, Math.ceil(dt / SUB))
    const h = dt / n
    // Inertia: steady braking / throttle / cornering would hold the body at these slopes.
    const fp = wP * wP * S.dive * Math.max(-25, Math.min(25, ax))
    const fr = wR * wR * S.lean * Math.max(-12, Math.min(12, ay))
    for (let s = 1; s <= n; s++) {
      const f = s / n
      let fy = 0
      let mp = 0
      let mr = 0
      for (let i = 0; i < 4; i++) {
        const gi = g0[i] + (g[i] - g0[i]) * f
        const a = WHEEL_A[i]
        const x = WHEEL_S[i]
        const hc = b.y + b.p * a + b.r * x // the body's corner
        const hv = b.vy + b.vp * a + b.vr * x
        const comp = w[i] + SAGS[i] + lift - hc // + = the spring squashed past rest
        let F = K * comp + C * (wv[i] - hv) + LOAD[i] // + LOAD: the preload that holds the body up
        if (comp > S.travel) F += STOP * (comp - S.travel) // bump stop
        else if (comp < -S.travel) F += STOP * (comp + S.travel) // droop limit
        fy += F
        mp += F * a
        mr += F * x
        // The tyre only pushes (a wheel over a hole hangs in the air).
        const sq = gi - w[i]
        let T = 0
        if (sq > 0) {
          T = KT * sq + CT * (gv[i] - wv[i])
          if (T < 0) T = 0
          const punch = gv[i] - wv[i]
          if (punch > hit[i]) hit[i] = punch
        }
        wv[i] += ((T - F - MU * GRAV) / MU) * h
        w[i] += wv[i] * h
        // Never sink through: the tyre is squashed flat at most this far.
        if (w[i] < gi - 0.14) {
          w[i] = gi - 0.14
          if (wv[i] < gv[i]) wv[i] = gv[i]
        }
      }
      b.ay = fy / 4 - GRAV
      b.ap = mp / 4 / IP + fp
      b.ar = mr / 4 / IR + fr
      b.vy += b.ay * h
      b.vp += b.ap * h
      b.vr += b.ar * h
      b.y += b.vy * h
      b.p += b.vp * h
      b.r += b.vr * h
      // Hard limits (the body never tips past what its springs allow).
      // Hard limits relative to the wheels (the plane they stand in follows the hill):
      // the body never tips past what its springs allow.
      const wf = (w[0] + w[1]) / 2
      const wr = (w[2] + w[3]) / 2
      const pw = (wf - wr) / (AXLE_F - AXLE_R)
      const rw = ((w[0] + w[2]) / 2 - (w[1] + w[3]) / 2) / (2 * TRACK)
      if (Math.abs(b.p - pw) > P_MAX) {
        b.p = pw + Math.sign(b.p - pw) * P_MAX
        b.vp *= 0.5
      }
      if (Math.abs(b.r - rw) > R_MAX) {
        b.r = rw + Math.sign(b.r - rw) * R_MAX
        b.vr *= 0.5
      }
      const mid = wr - AXLE_R * pw + lift + SAGS[2]
      if (b.y > mid + 0.6) {
        b.y = mid + 0.6
        if (b.vy > 0) b.vy = 0
      } else if (b.y < mid - 0.4) {
        b.y = mid - 0.4
        if (b.vy < 0) b.vy = 0
      }
    }
    for (let i = 0; i < 4; i++) {
      g0[i] = g[i]
      const hc = b.y + b.p * WHEEL_A[i] + b.r * WHEEL_S[i]
      drop[i] = Math.max(-S.travel, Math.min(S.travel, hc - (w[i] + SAGS[i] + lift)))
    }
  }

  return {
    body: b,
    hit,
    drop,
    reset,
    step,
    get ready() {
      return ready
    },
    invalidate() {
      ready = false
    },
    // A shove (a crash): kicks the body's velocities (heave m/s, pitch and roll slope/s).
    kick(vy, vp, vr) {
      b.vy += vy
      b.vp += vp
      b.vr += vr
    },
  }
}
