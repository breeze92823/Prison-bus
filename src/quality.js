// Graphics quality: a pinned preset (portal setting Low/Medium/High/Ultra) or
// 'Auto', which measures real frame times and walks AUTO_QUALITY.ladder.
//
// Auto rules (all in AUTO_QUALITY):
//  - The target frame rate is the display's own refresh (estimated from the
//    fastest frames seen), capped at 60, so a 30 Hz-locked phone is not
//    treated as "slow" and a 144 Hz monitor is not chased to 144.
//  - Decisions use a window of frames, never single spikes, and ignore the
//    seconds after any change (shader compile + shadow-map realloc hitches)
//    and any frame while the tab is hidden.
//  - Slow -> one rung down at once. Fast for `raiseAfter` s -> one rung up.
//    A rung that was too slow is not retried for a cooldown, and after
//    `maxFailures` it becomes the ceiling, so the level never oscillates.
import { AUTO_QUALITY, COARSE_POINTER, graphicsPreset, PRESET_ORDER } from './config.js'

const A = AUTO_QUALITY

// First guess before any frame is measured: phones and weak/integrated GPUs start low.
function initialRung(renderer) {
  let score = COARSE_POINTER ? 3 : 6 // Medium 0.8 / High 1
  const cores = navigator.hardwareConcurrency || 4
  const mem = navigator.deviceMemory || 4
  if (cores <= 4) score -= 1
  if (mem <= 2) score -= 2
  else if (mem <= 4) score -= 1
  try {
    const gl = renderer.getContext()
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)).toLowerCase()
    if (/swiftshader|llvmpipe|software|basic render/.test(name)) score = 0
    else if (/mali-[gt]?[4-7]\d|adreno \(tm\) [3-5]\d\d|powervr|intel\(r\) (hd|uhd) graphics [2-6]/.test(name)) score -= 2
    else if (/rtx|radeon rx|apple m\d|geforce gtx 1[0-9]/.test(name) && !COARSE_POINTER) score += 1
  } catch {
    // No renderer string: keep the guess.
  }
  return Math.max(0, Math.min(A.ladder.length - 1, score))
}

// apply(preset, resolutionScale) is called on every level change.
export function createQuality(renderer, apply) {
  let mode = 'Auto'
  let rung = initialRung(renderer)
  let ceiling = A.ladder.length - 1
  const failures = new Array(A.ladder.length).fill(0)
  const failedAt = new Array(A.ladder.length).fill(-Infinity)

  let clock = 0 // s of visible time
  let settleUntil = 0
  let winTime = 0
  let winFrames = 0
  let goodFor = 0
  let fastest = 1 / 60 // best frame seen recently -> refresh-rate estimate
  let fps = 60
  const listeners = []

  function current() {
    if (mode !== 'Auto') return { name: mode, preset: graphicsPreset(mode), scale: 1 }
    const [name, scale] = A.ladder[rung]
    return { name, preset: graphicsPreset(name), scale }
  }
  function commit() {
    const c = current()
    apply(c.preset, c.scale)
    settleUntil = clock + A.settle
    winTime = winFrames = goodFor = 0
    for (const fn of listeners) fn(c)
  }

  function step(dir) {
    const next = rung + dir
    if (next < 0 || next > ceiling) return false
    if (dir > 0 && clock - failedAt[next] < A.failedRungCooldown) return false
    rung = next
    commit()
    return true
  }

  let hidden = typeof document !== 'undefined' && document.hidden
  document.addEventListener('visibilitychange', () => {
    hidden = document.hidden
    settleUntil = clock + A.settle // the first frames back are always slow
  })

  return {
    // 'Auto' or a preset name.
    setMode(name) {
      mode = name === 'Auto' || !PRESET_ORDER.includes(name) ? 'Auto' : name
      commit()
    },
    get mode() {
      return mode
    },
    get fps() {
      return fps
    },
    current,
    onChange(fn) {
      listeners.push(fn)
    },
    // Raw (unclamped) frame time in seconds, once per rendered frame.
    frame(raw) {
      if (hidden || raw <= 0 || raw > 0.5) return
      clock += raw
      winTime += raw
      winFrames++
      if (winTime < A.window) return
      fps = winFrames / winTime
      const frameAvg = winTime / winFrames
      // Refresh estimate drifts slowly up (so one fast frame cannot redefine it).
      fastest = Math.min(frameAvg, fastest + (frameAvg - fastest) * 0.05)
      const target = Math.min(60, 1 / Math.max(fastest, 1 / 60))
      const seconds = winTime
      winTime = winFrames = 0
      if (mode !== 'Auto' || clock < settleUntil) return

      if (fps < target * A.dropBelow) {
        goodFor = 0
        failures[rung]++
        failedAt[rung] = clock
        if (failures[rung] >= A.maxFailures) ceiling = Math.min(ceiling, rung - 1)
        step(-1)
      } else if (fps >= target * A.raiseAbove) {
        goodFor += seconds
        if (goodFor >= A.raiseAfter) {
          goodFor = 0
          step(1)
        }
      } else goodFor = 0
    },
    start() {
      commit()
    },
  }
}
