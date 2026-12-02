import { Vector3 } from 'three'
import { BUSFX, TRIP } from '../config.js'
import { createEmitter } from '../lobby/particles.js'
import { BUS } from '../lobby/bus.js'
import { areaRGB } from './areas.js'
import { onTarmac } from './routepath.js'

// Particles round the driven bus (trip.js only moves it; this reads its state each frame):
//   dust     clouds behind the wheels on gravel, grass and dirt (the area's ground colour),
//            a thin haze on desert tarmac, powder snow on the Frozen Pass
//   spray    mist off the tyres on a wet road (rain, storm)
//   exhaust  diesel smoke from the tail pipe: a wisp at idle, puffs under throttle, a black
//            cough on every gear change and when pulling away hard
//   debris   chips of tarmac and grit kicked up out of a pothole
//   sparks   off the bodywork scraping a rail or hitting a rockslide
// Every kind is a small pool of one-shot GPU emitters (lobby/particles.js) fired in turn
// at scene points, so each puff stays where it was made and the bus drives out of it
// (a trail). An emitter is only drawn while its puff lives (no idle draw calls).
const F = BUSFX
const D = TRIP.drive

function pool(scene, n, opts) {
  const list = []
  for (let i = 0; i < n; i++) {
    const e = createEmitter(scene, { ...opts, seed: (opts.seed ?? 1) * 101 + i * 37, burst: true })
    e.points.visible = false
    e.until = 0
    list.push(e)
  }
  return { list, next: 0, life: opts.life }
}

export function createBusFx(scene, trip, deps) {
  const dust = pool(scene, F.dust.pool, {
    count: F.dust.count, life: F.dust.life, origin: { x: 0, y: 0, z: 0 }, spread: [1.6, 0.35, 1.6], vel: [0, 0.8, 0], velRand: [1.1, 0.45, 1.1],
    gravity: -0.25, sway: 0.5, size: F.dust.size, colorA: '#c8b48e', colorB: '#e2d8c4', additive: false, seed: 3,
  })
  const exhaust = pool(scene, F.exhaust.pool, {
    count: F.exhaust.count, life: F.exhaust.life, origin: { x: 0, y: 0, z: 0 }, spread: [0.25, 0.2, 0.25], vel: [0, 1.1, 0], velRand: [0.45, 0.35, 0.45],
    gravity: 0.35, sway: 0.35, size: 0.8, colorA: '#4a4a4a', colorB: '#a8a8a8', additive: false, seed: 5,
  })
  const debris = pool(scene, 3, {
    count: 22, life: 0.95, origin: { x: 0, y: 0, z: 0 }, spread: [0.7, 0.1, 0.7], vel: [0, 3, 0], velRand: [2.2, 1.4, 2.2],
    gravity: -11, sway: 0, size: 0.13, colorA: '#3b3a38', colorB: '#77726a', additive: false, seed: 7,
  })
  const sparks = pool(scene, 2, {
    count: 46, life: 0.6, origin: { x: 0, y: 0, z: 0 }, spread: [0.3, 0.3, 0.3], vel: [0, 1.5, 0], velRand: [3, 2, 3],
    gravity: -9, sway: 0, size: 0.09, colorA: '#ffffff', colorB: '#ffaa2a', glow: 4, map: 'sparkle', seed: 9,
  })
  const all = [dust, exhaust, debris, sparks]

  const p = new Vector3()
  const rt = { x: 0, z: 0 }
  const rgb = [0, 0, 0]
  let time = 0
  let dustT = 0
  let exT = 0
  let wheel = 0
  let seen = null // last event counters seen

  // Fires the next emitter of a pool at scene point (x, y, z) with velocity vel, colours, size.
  function fire(pl, x, y, z, vx, vy, vz, size, a, b) {
    const e = pl.list[pl.next]
    pl.next = (pl.next + 1) % pl.list.length
    const u = e.points.material.uniforms
    u.uVel.value.set(vx, vy, vz)
    if (size) u.uSize.value = size
    if (a) u.uColorA.value.setRGB(a[0], a[1], a[2])
    if (b) u.uColorB.value.setRGB(b[0], b[1], b[2])
    e.points.visible = true
    e.until = time + pl.life + 0.3
    e.fire(x - e.points.position.x, y, z - e.points.position.z)
  }

  const DUSTA = [0, 0, 0]
  const DUSTB = [0, 0, 0]
  const EARTH = [0.3, 0.2, 0.11]
  const WET = [0.62, 0.66, 0.7]
  const WETB = [0.85, 0.88, 0.9]
  const SNOW = [0.9, 0.93, 0.97]
  const BLACK = [0.02, 0.02, 0.02]
  const GREY = [0.12, 0.12, 0.12]
  const SMOKE = [0.07, 0.07, 0.07]
  const SMOKEB = [0.35, 0.35, 0.35]

  return {
    // Per frame (after trip.update). elapsed: the particles' clock (main.js updateParticles).
    update(dt, elapsed) {
      time = elapsed
      for (const pl of all) for (const e of pl.list) if (e.points.visible && time > e.until) e.points.visible = false
      if (!trip.onRoad || trip.state === 'off') {
        seen = null
        return
      }
      const v = Math.abs(trip.speed)
      const fwdX = Math.sin(trip.heading)
      const fwdZ = Math.cos(trip.heading)
      const fx = trip.fx
      if (!seen) seen = { ...fx }

      // --- Wheels: dust, spray, snow ---
      const kind = deps.weather?.()?.kind ?? 'clear'
      const wet = kind === 'rain' || kind === 'storm'
      dustT -= dt
      if (v > F.dust.from && dustT <= 0) {
        // Round the wheels in turn, rear wheels twice as often (they throw the most).
        const order = [2, 3, 0, 2, 3, 1]
        const i = order[wheel++ % order.length]
        trip.wheelRoute(i, rt)
        const routeZ = rt.z
        const tarmac = onTarmac(rt.x, rt.z)
        areaRGB(routeZ, 'groundRGB', rgb)
        const snowy = rgb[0] > 0.7 && rgb[2] > 0.7 // the Frozen Pass's white ground
        const desert = rgb[0] > 0.6 && rgb[2] < 0.45
        let amount = 0
        let a = DUSTA
        let b = DUSTB
        if (!tarmac) {
          amount = 1
          // Grass throws up earth (brown), bare ground its own colour, lightened as dust.
          const green = rgb[1] > rgb[0] * 1.15
          for (let k = 0; k < 3; k++) {
            const c = green ? EARTH[k] : rgb[k]
            DUSTA[k] = c * 0.55 + (green ? 0.08 : 0.25)
            DUSTB[k] = c * 0.35 + (green ? 0.3 : 0.5)
          }
          if (green) amount = 0.7
          if (snowy) a = b = SNOW
        } else if (wet) {
          amount = 0.75
          a = WET
          b = WETB
        } else if (snowy || kind === 'snow') {
          amount = 0.55
          a = b = SNOW
        } else if (desert || kind === 'dust') {
          amount = 0.4
          for (let k = 0; k < 3; k++) {
            DUSTA[k] = rgb[k] * 0.55 + 0.25
            DUSTB[k] = rgb[k] * 0.35 + 0.5
          }
        }
        const sp = Math.min(1, v / D.maxSpeed)
        dustT = F.dust.every / Math.max(0.35, sp * (0.4 + amount))
        if (amount > 0) {
          trip.wheelWorld(i, p)
          const size = F.dust.size * (0.5 + 0.7 * sp) * (0.6 + 0.4 * amount)
          // The cloud lags behind the bus (a little of its speed, mostly hanging in the air).
          fire(dust, p.x - fwdX * 1.2, p.y + 0.2, p.z - fwdZ * 1.2, fwdX * v * 0.12, 0.6 + sp, fwdZ * v * 0.12, size, a, b)
        }
      }

      // --- Exhaust ---
      const running = trip.running
      exT -= dt
      const shift = fx.shiftSeq !== seen.shiftSeq
      if (running && (exT <= 0 || shift)) {
        const thr = fx.thr
        exT = shift ? 0.12 : (F.exhaust.every * (1 - 0.6 * thr)) / (fx.launch ? 3 : 1)
        const heavy = shift || fx.launch
        trip.toWorld(F.exhaust.at, p)
        const back = 1.2 + thr * 1.5
        fire(exhaust, p.x, p.y, p.z, -fwdX * back + fwdX * v * 0.25, 1 + thr * 0.8, -fwdZ * back + fwdZ * v * 0.25, heavy ? 1.6 : 0.55 + thr * 0.7, heavy ? BLACK : thr > 0.5 ? SMOKE : GREY, SMOKEB)
      }

      // --- Pothole debris ---
      if (fx.hitSeq !== seen.hitSeq && v > 4) {
        trip.wheelWorld(fx.hitWheel, p)
        fire(debris, p.x, p.y, p.z, fwdX * v * 0.35, 2.2 + 2.5 * fx.hitK, fwdZ * v * 0.35, 0.09 + 0.07 * fx.hitK)
        fire(dust, p.x, p.y + 0.15, p.z, fwdX * v * 0.15, 0.8, fwdZ * v * 0.15, F.dust.size * 0.8, [0.32, 0.3, 0.28], [0.55, 0.53, 0.5])
      }

      // --- Crash sparks ---
      if (fx.crashSeq !== seen.crashSeq && fx.crashK > 0.08) {
        trip.toWorld([fx.crashSide * (BUS.W / 2 + 0.1), 0.9, BUS.hood.z1 - 3], p)
        fire(sparks, p.x, p.y, p.z, -fwdX * 4, 2, -fwdZ * 4, 0.07 + 0.06 * fx.crashK)
        fire(debris, p.x, p.y - 0.4, p.z, -fwdX * 2, 2.5, -fwdZ * 2, 0.12)
      }
      seen.shiftSeq = fx.shiftSeq
      seen.hitSeq = fx.hitSeq
      seen.crashSeq = fx.crashSeq
    },
  }
}
