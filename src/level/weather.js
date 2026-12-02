// Weather on the road (WEATHER in config.js; GAME_DESIGN.md step 11). Every so often the
// weather is drawn again from the area's weights (AREAS weather: rain and fog in the
// farmland and forest, storms in the mountains and dry hills, dust storms in the desert,
// snow on the Frozen Pass) and fades in over WEATHER.fade s:
//   look     lighting.setWeather: an overcast sky and light, the fog pulled in (fog and
//            storms hide roadblocks and spikes until you are close), lightning flashes
//            with thunder in a storm.
//   falling  rain streaks, snow flakes or blowing dust in a box round the camera (none
//            inside the bus: it has a roof).
//   road     grip (the bus's top speed x WEATHER kind grip: trip.js asks grip()).
// The depot and the lobby are always clear.
import { BufferAttribute, BufferGeometry, CanvasTexture, Group, LineBasicMaterial, LineSegments, Points, PointsMaterial, Vector3 } from 'three'
import { WEATHER } from '../config.js'
import { BUS } from '../lobby/bus.js'
import { areaAt } from './areas.js'

const K = WEATHER.kinds
const B = WEATHER.box
const rand = (a, b) => a + Math.random() * (b - a)

export function createWeather({ scene, lighting, hud, sfx, trip }) {
  let kind = 'clear'
  let next = 'clear'
  let k = 0 // how much of `kind` (0..1)
  let timer = rand(30, 90) // the first change comes soon
  let area = null
  let flash = 0
  let boltT = 0
  let on = false

  // --- Particles: rain streaks (lines), snow / dust (points), round the camera ---
  const group = new Group()
  group.userData.followsFocus = true
  group.visible = false
  const N = WEATHER.drops
  const rainPos = new Float32Array(N * 6)
  const drops = new Float32Array(N * 3) // x, y, z of each drop's head (local to the box)
  for (let i = 0; i < N; i++) {
    drops[i * 3] = rand(-B / 2, B / 2)
    drops[i * 3 + 1] = rand(-B / 3, B / 2)
    drops[i * 3 + 2] = rand(-B / 2, B / 2)
  }
  const rainGeo = new BufferGeometry()
  rainGeo.setAttribute('position', new BufferAttribute(rainPos, 3))
  const rain = new LineSegments(rainGeo, new LineBasicMaterial({ color: '#b9c6d4', transparent: true, opacity: 0.5, depthWrite: false }))
  rain.frustumCulled = false
  const M = WEATHER.flakes
  const flakePos = new Float32Array(M * 3)
  const flakes = new Float32Array(M * 4) // x, y, z, phase
  for (let i = 0; i < M; i++) {
    flakes[i * 4] = rand(-B / 2, B / 2)
    flakes[i * 4 + 1] = rand(-B / 3, B / 2)
    flakes[i * 4 + 2] = rand(-B / 2, B / 2)
    flakes[i * 4 + 3] = rand(0, Math.PI * 2)
  }
  const flakeGeo = new BufferGeometry()
  flakeGeo.setAttribute('position', new BufferAttribute(flakePos, 3))
  // A soft round dot (points are square otherwise).
  const dot = document.createElement('canvas')
  dot.width = dot.height = 32
  const dc = dot.getContext('2d')
  const grad = dc.createRadialGradient(16, 16, 0, 16, 16, 16)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.5, 'rgba(255,255,255,0.8)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  dc.fillStyle = grad
  dc.fillRect(0, 0, 32, 32)
  const flakeMat = new PointsMaterial({ color: '#ffffff', size: 0.14, map: new CanvasTexture(dot), transparent: true, opacity: 0.9, depthWrite: false })
  const snow = new Points(flakeGeo, flakeMat)
  snow.frustumCulled = false
  group.add(rain, snow)
  scene.add(group)

  const wrap = (v, lo, hi) => (v < lo ? v + (hi - lo) : v > hi ? v - (hi - lo) : v)
  const tmp = new Vector3()
  const local = new Vector3()
  // Is the scene point inside the bus (under its roof)?
  function inBus(x, y, z) {
    tmp.set(x, y, z)
    trip.localOf(tmp, local)
    return Math.abs(local.x) < BUS.W / 2 + 0.1 && local.z > BUS.z0 - 0.1 && local.z < BUS.z1 + 0.1 && local.y > -0.5 && local.y < BUS.roof + 0.2
  }

  function roll(z) {
    const w = areaAt(z).weather
    let total = 0
    for (const v of Object.values(w)) total += v
    let r = Math.random() * total
    for (const [name, v] of Object.entries(w)) if ((r -= v) < 0) return name
    return 'clear'
  }

  function particles(dt, cam, kk) {
    const W = K[kind]
    const rainK = (W.rain ?? 0) * kk
    const snowK = Math.max(W.snow ?? 0, W.dust ?? 0) * kk
    rain.visible = rainK > 0.02
    snow.visible = snowK > 0.02
    group.position.copy(cam)
    // Only drops near the bus can be under its roof (skips the check when you are away from it).
    const nearBus = trip.state === 'trip' && trip.localOf(cam, local).length() < B + 14
    if (rain.visible) {
      const n = Math.floor(N * Math.min(1, rainK))
      const fall = 24 * dt
      const len = 0.9
      for (let i = 0; i < n; i++) {
        let y = drops[i * 3 + 1] - fall
        if (y < -B / 3) y += (B / 2 + B / 3)
        drops[i * 3 + 1] = y
        const x = drops[i * 3]
        const z = drops[i * 3 + 2]
        const hide = nearBus && inBus(cam.x + x, cam.y + y, cam.z + z)
        const o = i * 6
        rainPos[o] = x
        rainPos[o + 1] = hide ? -999 : y
        rainPos[o + 2] = z
        rainPos[o + 3] = x + 0.12
        rainPos[o + 4] = hide ? -999 : y + len
        rainPos[o + 5] = z
      }
      rainGeo.setDrawRange(0, n * 2)
      rainGeo.attributes.position.needsUpdate = true
      rain.material.opacity = 0.35 + 0.25 * Math.min(1, rainK)
    }
    if (snow.visible) {
      const dust = !!W.dust
      const n = Math.floor(M * Math.min(1, snowK))
      for (let i = 0; i < n; i++) {
        const o = i * 4
        flakes[o + 3] += dt
        if (dust) {
          flakes[o] = wrap(flakes[o] + 9 * dt, -B / 2, B / 2)
          flakes[o + 1] = wrap(flakes[o + 1] + Math.sin(flakes[o + 3] * 2) * 0.6 * dt, -B / 3, B / 2)
        } else {
          flakes[o] = wrap(flakes[o] + Math.sin(flakes[o + 3]) * 0.5 * dt, -B / 2, B / 2)
          flakes[o + 1] = wrap(flakes[o + 1] - 1.6 * dt, -B / 3, B / 2)
        }
        const x = flakes[o]
        const y = flakes[o + 1]
        const z = flakes[o + 2]
        const hide = nearBus && inBus(cam.x + x, cam.y + y, cam.z + z)
        flakePos[i * 3] = x
        flakePos[i * 3 + 1] = hide ? -999 : y
        flakePos[i * 3 + 2] = z
      }
      flakeGeo.setDrawRange(0, n)
      flakeGeo.attributes.position.needsUpdate = true
      flakeMat.color.set(dust ? '#c9a678' : '#ffffff')
      flakeMat.size = dust ? 0.34 : 0.2
      flakeMat.opacity = dust ? 0.45 : 0.9
    }
  }

  return {
    // Per frame. active: on the road (the trip world); z: route z (the bus or you); camera.
    update(dt, { active, z, camera }) {
      if (!active) {
        if (on) {
          on = false
          group.visible = false
          lighting.setWeather(null, 0, 1, 0)
        }
        return
      }
      on = true
      group.visible = true
      // A new area may not have this weather at all (no snow in the desert): change soon.
      const a = areaAt(z)
      if (a !== area) {
        area = a
        if (!(a.weather[next] > 0)) timer = Math.min(timer, rand(4, 12))
      }
      if ((timer -= dt) <= 0) {
        timer = rand(WEATHER.change[0], WEATHER.change[1])
        next = roll(z)
      }
      // Fade the old weather out, then the new one in.
      if (next !== kind) {
        k = Math.max(0, k - dt / WEATHER.fade)
        if (k === 0 || kind === 'clear') {
          kind = next
          if (K[kind].say) hud.toast(`${K[kind].icon ? K[kind].icon + ' ' : ''}${K[kind].say}`)
        }
      } else k = Math.min(1, k + dt / WEATHER.fade)
      const W = K[kind]
      // Lightning: a flash (and thunder a moment later) every few seconds in a storm.
      if (W.lightning && k > 0.6) {
        if ((boltT -= dt) <= 0) {
          boltT = rand(W.lightning[0], W.lightning[1])
          flash = 1
          sfx.thunder?.(Math.random())
        }
      }
      flash = Math.max(0, flash - dt * 4)
      const flicker = flash > 0 ? flash * (0.6 + 0.4 * Math.sin(flash * 40)) : 0
      lighting.setWeather(W.color, W.overcast * k, 1 + (W.fog - 1) * k, flicker)
      particles(dt, camera.position, k)
    },
    // The bus's top speed factor (a slick road).
    grip() {
      return on ? 1 + (K[kind].grip - 1) * k : 1
    },
    // For the HUD clock chip: the icon ('' when clear) and the label.
    get icon() {
      return on && k > 0.3 ? K[kind].icon : ''
    },
    get label() {
      return K[kind].label
    },
    get kind() {
      return kind
    },
    // Dev / tests: switch now (fully in).
    set(name) {
      if (!K[name]) return
      kind = next = name
      k = 1
      timer = rand(WEATHER.change[0], WEATHER.change[1])
    },
  }
}
