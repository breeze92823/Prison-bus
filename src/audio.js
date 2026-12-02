// Synthesised audio (no files). One AudioContext, created on the first user
// gesture (browsers refuse to start audio before one).
//
//   one-shots ─ sfx bus ─┐
//   ui clicks ─ ui bus ──┼─ master ─ compressor (glue + limiter) ─ out
//   engine ─── world bus ┘
//   wind/birds ─ ambience bus (Boxity's music volume) ─ world bus
//
// Overlap safety: every one-shot takes a voice slot (AUDIO.maxVoices), each
// sound has its own minimum re-trigger gap, and the compressor catches the
// sum, so rapid clicks or footsteps never pile up into clipping or crackle on
// slow devices. The context is suspended while the tab is hidden.
import { AUDIO } from './config.js'

let ctx = null
let master = null
let sfxBus = null
let uiBus = null
let worldBus = null
let ambienceBus = null
let noiseBuf = null
let voices = 0
const lastPlayed = new Map() // sound name -> ctx time
let muted = false
try {
  muted = localStorage.getItem(AUDIO.storageKey) === 'muted'
} catch {
  // Storage blocked: unmuted.
}
const startHooks = []
// Boxity's volume sliders (0..100, 80 = the game's own mix) and its ad breaks.
let masterK = 1
let musicK = 1
let adMuted = false
const masterGain = () => (muted || adMuted ? 0 : AUDIO.volume * masterK)
function applyVolume() {
  if (!ctx) return
  master.gain.setTargetAtTime(masterGain(), ctx.currentTime, 0.05)
  ambienceBus.gain.setTargetAtTime(musicK, ctx.currentTime, 0.05)
}

function makeNoise(seconds) {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(1, len, ctx.sampleRate)
  const d = buf.getChannelData(0)
  let b0 = 0, b1 = 0, b2 = 0
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1
    // Light pink tilt: softer than white noise, still bright enough for clicks.
    b0 = 0.99765 * b0 + w * 0.099046
    b1 = 0.963 * b1 + w * 0.2965164
    b2 = 0.57 * b2 + w * 1.0526913
    d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.18
  }
  const fade = 2048 // seamless loop
  for (let i = 0; i < fade; i++) {
    const k = i / fade
    d[i] = d[i] * k + d[len - fade + i] * (1 - k)
  }
  return buf
}

function start() {
  if (ctx) return
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return
  try {
    ctx = new AC({ latencyHint: 'interactive' })
  } catch {
    return
  }
  const comp = ctx.createDynamicsCompressor()
  comp.threshold.value = -14
  comp.knee.value = 10
  comp.ratio.value = 8
  comp.attack.value = 0.004
  comp.release.value = 0.2
  comp.connect(ctx.destination)
  master = ctx.createGain()
  master.gain.value = masterGain()
  master.connect(comp)
  sfxBus = ctx.createGain()
  uiBus = ctx.createGain()
  worldBus = ctx.createGain()
  sfxBus.gain.value = 0.9
  uiBus.gain.value = 0.7
  worldBus.gain.value = 1
  sfxBus.connect(master)
  uiBus.connect(master)
  worldBus.connect(master)
  ambienceBus = ctx.createGain()
  ambienceBus.gain.value = musicK
  ambienceBus.connect(worldBus)
  noiseBuf = makeNoise(2.5)
  for (const fn of startHooks.splice(0)) fn()
}

// Browsers need the context started (and resumed on iOS) inside a gesture.
function unlock() {
  start()
  if (ctx && ctx.state === 'suspended' && !document.hidden) ctx.resume().catch(() => {})
}
for (const ev of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(ev, unlock, { capture: true, passive: true })
document.addEventListener('visibilitychange', () => {
  if (!ctx) return
  if (document.hidden) ctx.suspend().catch(() => {})
  else ctx.resume().catch(() => {})
})

export const isMuted = () => muted
export function setMuted(on) {
  muted = !!on
  try {
    localStorage.setItem(AUDIO.storageKey, muted ? 'muted' : 'on')
  } catch {
    // This session only.
  }
  applyVolume()
}
export function setMasterVolume(v) {
  masterK = Math.max(0, v) / 80
  applyVolume()
}
export function setMusicVolume(v) {
  musicK = Math.max(0, v) / 80
  applyVolume()
}
export function setAdMuted(on) {
  adMuted = !!on
  applyVolume()
}

// A voice slot for a one-shot, or null if the cap / re-trigger gap says skip.
function voice(name, gap, seconds) {
  if (!ctx || ctx.state !== 'running' || muted || adMuted) return null
  const now = ctx.currentTime
  if (now - (lastPlayed.get(name) ?? -1) < gap) return null
  if (voices >= AUDIO.maxVoices) return null
  lastPlayed.set(name, now)
  voices++
  setTimeout(() => voices--, (seconds + 0.05) * 1000)
  return now
}

// Envelope helper: an exponential-ish attack/decay on a GainNode (no clicks: never jumps).
function env(g, t, peak, attack, decay) {
  g.gain.setValueAtTime(0.0001, t)
  g.gain.linearRampToValueAtTime(peak, t + attack)
  g.gain.setTargetAtTime(0.0001, t + attack, decay / 4)
}

function tone(bus, t, { type = 'sine', freq, to = null, peak = 0.3, attack = 0.005, decay = 0.2, detune = 0 }) {
  const o = ctx.createOscillator()
  const g = ctx.createGain()
  o.type = type
  o.frequency.setValueAtTime(freq, t)
  if (to) o.frequency.exponentialRampToValueAtTime(to, t + attack + decay)
  o.detune.value = detune
  env(g, t, peak, attack, decay)
  o.connect(g).connect(bus)
  o.start(t)
  o.stop(t + attack + decay + 0.05)
}

function noise(bus, t, { filter = 'bandpass', freq = 1000, q = 1, peak = 0.3, attack = 0.002, decay = 0.1, sweepTo = null }) {
  const s = ctx.createBufferSource()
  s.buffer = noiseBuf
  s.playbackRate.value = 0.9 + Math.random() * 0.2
  const f = ctx.createBiquadFilter()
  f.type = filter
  f.frequency.setValueAtTime(freq, t)
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + attack + decay)
  f.Q.value = q
  const g = ctx.createGain()
  env(g, t, peak, attack, decay)
  s.connect(f).connect(g).connect(bus)
  const off = Math.random() * 1.5
  s.start(t, off)
  s.stop(t + attack + decay + 0.05)
}

// --- Sounds -------------------------------------------------------------------------
export const sfx = {
  step(speed = 8) {
    const t = voice('step', 0.12, 0.12)
    if (t === null) return
    const k = Math.min(1, speed / 14)
    noise(sfxBus, t, { filter: 'lowpass', freq: 700 + Math.random() * 300, q: 0.8, peak: 0.12 + k * 0.1, decay: 0.07 })
    noise(sfxBus, t, { filter: 'bandpass', freq: 2600 + Math.random() * 800, q: 2, peak: 0.03 + k * 0.03, decay: 0.04 })
  },
  jump() {
    const t = voice('jump', 0.15, 0.25)
    if (t === null) return
    noise(sfxBus, t, { filter: 'bandpass', freq: 500, sweepTo: 1800, q: 1.2, peak: 0.12, attack: 0.02, decay: 0.15 })
  },
  land(impact = 1) {
    const t = voice('land', 0.15, 0.25)
    if (t === null) return
    tone(sfxBus, t, { freq: 110, to: 55, peak: 0.18 * impact, decay: 0.16 })
    noise(sfxBus, t, { filter: 'lowpass', freq: 900, peak: 0.16 * impact, decay: 0.1 })
  },
  click() {
    const t = voice('click', 0.04, 0.1)
    if (t === null) return
    tone(uiBus, t, { type: 'triangle', freq: 880, to: 1320, peak: 0.16, decay: 0.06 })
  },
  open() {
    const t = voice('open', 0.08, 0.3)
    if (t === null) return
    tone(uiBus, t, { type: 'triangle', freq: 520, to: 780, peak: 0.13, decay: 0.12 })
    noise(uiBus, t, { filter: 'bandpass', freq: 1500, sweepTo: 4000, q: 1, peak: 0.05, decay: 0.15 })
  },
  close() {
    const t = voice('close', 0.08, 0.2)
    if (t === null) return
    tone(uiBus, t, { type: 'triangle', freq: 700, to: 440, peak: 0.11, decay: 0.1 })
  },
  buy() {
    const t = voice('buy', 0.3, 0.8)
    if (t === null) return
    ;[784, 988, 1175, 1568].forEach((f, i) => tone(uiBus, t + i * 0.07, { type: 'triangle', freq: f, peak: 0.13, decay: 0.35 }))
    noise(uiBus, t + 0.2, { filter: 'highpass', freq: 6000, peak: 0.05, decay: 0.4 })
  },
  error() {
    const t = voice('error', 0.25, 0.4)
    if (t === null) return
    tone(uiBus, t, { type: 'square', freq: 196, peak: 0.07, decay: 0.12 })
    tone(uiBus, t + 0.13, { type: 'square', freq: 147, peak: 0.07, decay: 0.18 })
  },
  pad() {
    const t = voice('pad', 0.5, 0.6)
    if (t === null) return
    tone(sfxBus, t, { type: 'sine', freq: 300, to: 900, peak: 0.14, attack: 0.05, decay: 0.4 })
    noise(sfxBus, t, { filter: 'bandpass', freq: 800, sweepTo: 5000, q: 2, peak: 0.07, attack: 0.05, decay: 0.4 })
  },
  tick(final = false) {
    const t = voice('tick', 0.3, 0.2)
    if (t === null) return
    tone(uiBus, t, { type: 'sine', freq: final ? 1320 : 990, peak: 0.12, decay: final ? 0.3 : 0.08 })
  },
  horn(gain = 1) {
    const t = voice('horn', 1, 1.2)
    if (t === null) return
    for (const [f, d] of [[233, 0], [294, 4]]) {
      const o = ctx.createOscillator()
      const lp = ctx.createBiquadFilter()
      const g = ctx.createGain()
      o.type = 'sawtooth'
      o.frequency.value = f
      o.detune.value = d
      lp.type = 'lowpass'
      lp.frequency.value = 1400
      g.gain.setValueAtTime(0.0001, t)
      g.gain.linearRampToValueAtTime(0.09 * gain, t + 0.03)
      g.gain.setValueAtTime(0.09 * gain, t + 0.75)
      g.gain.linearRampToValueAtTime(0.0001, t + 0.9)
      o.connect(lp).connect(g).connect(sfxBus)
      o.start(t)
      o.stop(t + 0.95)
    }
  },
  // Cutscene: a soft typewriter blip per character, and a whoosh as the bars slide in.
  blip() {
    const t = voice('blip', 0.045, 0.06)
    if (t === null) return
    tone(uiBus, t, { type: 'triangle', freq: 560 + Math.random() * 90, peak: 0.045, attack: 0.003, decay: 0.035 })
  },
  whoosh() {
    const t = voice('whoosh', 0.6, 0.8)
    if (t === null) return
    noise(sfxBus, t, { filter: 'bandpass', freq: 300, sweepTo: 2400, q: 0.8, peak: 0.12, attack: 0.15, decay: 0.5 })
  },
  // Workshop repairs: lifting a part, a ratchet click while a fit is held, the part
  // clunking home, the engine turning over, and a fanfare when the bus is fixed.
  pickup() {
    const t = voice('pickup', 0.2, 0.3)
    if (t === null) return
    noise(sfxBus, t, { filter: 'lowpass', freq: 600, peak: 0.16, decay: 0.12 })
    tone(sfxBus, t, { type: 'triangle', freq: 330, to: 520, peak: 0.08, decay: 0.12 })
  },
  // Out of fuel: the engine coughs three times and dies.
  stall() {
    const t = voice('stall', 2, 1.4)
    if (t === null) return
    for (let i = 0; i < 3; i++) {
      noise(sfxBus, t + i * 0.32, { filter: 'lowpass', freq: 420 - i * 90, peak: 0.16 - i * 0.03, decay: 0.16 })
      tone(sfxBus, t + i * 0.32, { type: 'sawtooth', freq: 60 - i * 10, to: 35, peak: 0.08, decay: 0.2 })
    }
  },
  // Fuel running into a tank (re-triggered while pumping / pouring).
  pump() {
    const t = voice('pump', 0.18, 0.2)
    if (t === null) return
    noise(sfxBus, t, { filter: 'bandpass', freq: 520 + Math.random() * 260, q: 2.5, peak: 0.07, decay: 0.14 })
  },
  // Prisoner warnings and fights (combat.js).
  rattle() {
    const t = voice('rattle', 0.5, 0.5)
    if (t === null) return
    for (let i = 0; i < 4; i++) noise(sfxBus, t + i * 0.07 + Math.random() * 0.03, { filter: 'bandpass', freq: 3800 + Math.random() * 1500, q: 6, peak: 0.07, decay: 0.05 })
  },
  growl() {
    const t = voice('growl', 1.2, 0.8)
    if (t === null) return
    tone(sfxBus, t, { type: 'sawtooth', freq: 85, to: 70, peak: 0.07, attack: 0.08, decay: 0.6 })
    noise(sfxBus, t, { filter: 'lowpass', freq: 380, peak: 0.06, attack: 0.08, decay: 0.6 })
  },
  // Thunder (weather.js storms): a crack, then a long low rumble; far = 0..1 (later, softer).
  thunder(far = 0.5) {
    const t = voice('thunder', 3.5, 1)
    if (t === null) return
    const d = far * 0.8
    noise(sfxBus, t + d, { filter: 'highpass', freq: 1800, peak: 0.12 * (1 - far * 0.7), decay: 0.25 })
    noise(sfxBus, t + d + 0.05, { filter: 'lowpass', freq: 140, peak: 0.4 * (1 - far * 0.4), attack: 0.12, decay: 2.6 })
    noise(sfxBus, t + d + 0.6, { filter: 'lowpass', freq: 90, peak: 0.25 * (1 - far * 0.4), attack: 0.3, decay: 2.2 })
  },
  clank() {
    const t = voice('clank', 0.6, 0.6)
    if (t === null) return
    tone(sfxBus, t, { type: 'triangle', freq: 1240, to: 900, peak: 0.12, decay: 0.4 })
    tone(sfxBus, t, { type: 'triangle', freq: 1870, peak: 0.06, decay: 0.3 })
    noise(sfxBus, t, { filter: 'highpass', freq: 3000, peak: 0.08, decay: 0.08 })
  },
  swing() {
    const t = voice('swing', 0.2, 0.2)
    if (t === null) return
    noise(sfxBus, t, { filter: 'bandpass', freq: 700, sweepTo: 2400, q: 1.2, peak: 0.08, attack: 0.03, decay: 0.12 })
  },
  punch(k = 1) {
    const t = voice('punch', 0.12, 0.25)
    if (t === null) return
    tone(sfxBus, t, { freq: 130, to: 55, peak: 0.24 * k, decay: 0.16 })
    noise(sfxBus, t, { filter: 'lowpass', freq: 900, peak: 0.18 * k, decay: 0.08 })
  },
  hurt() {
    const t = voice('hurt', 0.3, 0.4)
    if (t === null) return
    tone(sfxBus, t, { type: 'square', freq: 220, to: 150, peak: 0.05, decay: 0.25 })
    noise(sfxBus, t, { filter: 'lowpass', freq: 600, peak: 0.12, decay: 0.12 })
  },
  // Eating: three crunchy bites and a little gulp.
  eat() {
    const t = voice('eat', 0.4, 0.5)
    if (t === null) return
    for (let i = 0; i < 3; i++) noise(sfxBus, t + i * 0.11, { filter: 'bandpass', freq: 2200 - i * 300, q: 1.2, peak: 0.13, decay: 0.06 })
    tone(sfxBus, t + 0.36, { freq: 260, to: 170, peak: 0.08, decay: 0.1 })
  },
  ratchet() {
    const t = voice('ratchet', 0.11, 0.06)
    if (t === null) return
    noise(sfxBus, t, { filter: 'bandpass', freq: 3200, q: 4, peak: 0.09, decay: 0.03 })
  },
  fit() {
    const t = voice('fit', 0.25, 0.4)
    if (t === null) return
    tone(sfxBus, t, { freq: 140, to: 70, peak: 0.2, decay: 0.18 })
    noise(sfxBus, t, { filter: 'bandpass', freq: 1800, q: 3, peak: 0.12, decay: 0.08 })
    tone(uiBus, t + 0.08, { type: 'triangle', freq: 880, to: 1320, peak: 0.08, decay: 0.15 })
  },
  engineStart() {
    const t = voice('engineStart', 2, 1.8)
    if (t === null) return
    for (let i = 0; i < 6; i++) noise(sfxBus, t + i * 0.13, { filter: 'lowpass', freq: 380 + i * 40, peak: 0.13, decay: 0.09 })
    const o = ctx.createOscillator()
    const lp = ctx.createBiquadFilter()
    const g = ctx.createGain()
    o.type = 'sawtooth'
    o.frequency.setValueAtTime(30, t + 0.75)
    o.frequency.exponentialRampToValueAtTime(70, t + 1.1)
    o.frequency.exponentialRampToValueAtTime(42, t + 1.7)
    lp.type = 'lowpass'
    lp.frequency.value = 320
    g.gain.setValueAtTime(0.0001, t + 0.75)
    g.gain.linearRampToValueAtTime(0.2, t + 0.9)
    g.gain.setTargetAtTime(0.0001, t + 1.3, 0.12)
    o.connect(lp).connect(g).connect(sfxBus)
    o.start(t + 0.75)
    o.stop(t + 1.8)
  },
  fixed() {
    const t = voice('fixed', 1, 1.2)
    if (t === null) return
    ;[523, 659, 784, 1047, 1319].forEach((f, i) => tone(uiBus, t + i * 0.09, { type: 'triangle', freq: f, peak: 0.12, decay: 0.45 }))
    noise(uiBus, t + 0.4, { filter: 'highpass', freq: 5000, peak: 0.06, decay: 0.6 })
  },
  // Driving: a thud when the bus scrapes a guard rail, a door hiss, a checkpoint chime.
  bump(k = 1) {
    const t = voice('bump', 0.25, 0.3)
    if (t === null) return
    tone(sfxBus, t, { freq: 90, to: 45, peak: 0.2 * k, decay: 0.2 })
    noise(sfxBus, t, { filter: 'bandpass', freq: 1400, q: 1.5, peak: 0.12 * k, decay: 0.15 })
  },
  // A wheel punched up out of a pothole or over an edge: a deep thump and a rattle of the body.
  thud(k = 1) {
    const t = voice('thud', 0.12, 0.45)
    if (t === null) return
    tone(sfxBus, t, { freq: 70, to: 34, peak: 0.3 * k, attack: 0.004, decay: 0.26 })
    noise(sfxBus, t, { filter: 'lowpass', freq: 500, q: 0.7, peak: 0.22 * k, decay: 0.16 })
    for (let i = 0; i < 3; i++) noise(sfxBus, t + 0.04 + i * 0.055, { filter: 'bandpass', freq: 2300 + i * 500, q: 3, peak: 0.05 * k, decay: 0.05 })
  },
  // The gearbox changing up under load: a soft clunk and the turbo's breath.
  shift(k = 1) {
    const t = voice('shift', 0.3, 0.3)
    if (t === null) return
    tone(sfxBus, t, { freq: 120, to: 80, peak: 0.06 * k, decay: 0.08 })
    noise(sfxBus, t, { filter: 'highpass', freq: 3200, sweepTo: 1800, peak: 0.035 * k, attack: 0.01, decay: 0.22 })
  },
  // Stopped: the air brakes let go with a hiss.
  airBrake() {
    const t = voice('airBrake', 2, 1)
    if (t === null) return
    noise(sfxBus, t, { filter: 'highpass', freq: 3800, sweepTo: 2200, peak: 0.13, attack: 0.01, decay: 0.75 })
    noise(sfxBus, t, { filter: 'bandpass', freq: 6000, q: 0.8, peak: 0.06, attack: 0.01, decay: 0.35 })
  },
  door() {
    const t = voice('door', 0.5, 0.6)
    if (t === null) return
    noise(sfxBus, t, { filter: 'highpass', freq: 2500, sweepTo: 900, peak: 0.1, attack: 0.02, decay: 0.45 })
    tone(sfxBus, t + 0.35, { freq: 160, to: 110, peak: 0.12, decay: 0.12 })
  },
  checkpoint() {
    const t = voice('checkpoint', 0.5, 0.7)
    if (t === null) return
    ;[659, 880, 1175].forEach((f, i) => tone(uiBus, t + i * 0.08, { type: 'triangle', freq: f, peak: 0.12, decay: 0.3 }))
  },
}

// --- Ambience + idling engines -----------------------------------------------------
// One shared engine loop whose loudness follows the nearest idling bus, rather
// than one oscillator stack per bus (cheap, and it can never stack up).
let engineGain = null
let engineLp = null
const engineOscs = [] // [oscillator, base frequency]
let chugRate = null
let drive = null // 0..1 while the player drives a bus (overrides the distance fade)
let driveLoad = 0
// Driving: k = 0..1 engine speed (idle .. redline), load = 0..1 throttle; null hands the
// loop back to the idling buses.
export function setEngineDrive(k, load = 0) {
  drive = k
  driveLoad = k === null ? 0 : load
}
// Road noise while riding the bus: rumble 0..1 (tyres on the road), squeal 0..1 (sliding tyres).
let roadGain = null
let roadLp = null
let squealGain = null
let roadWant = 0
let squealWant = 0
export function setRoadNoise(rumble, squeal) {
  roadWant = rumble
  squealWant = squeal
}
let birdTimer = 0
export function startAmbience() {
  const go = () => {
    // Wind: looping noise through a slowly wandering lowpass.
    const wind = ctx.createBufferSource()
    wind.buffer = noiseBuf
    wind.loop = true
    const wlp = ctx.createBiquadFilter()
    wlp.type = 'lowpass'
    wlp.frequency.value = 420
    const wg = ctx.createGain()
    wg.gain.value = AUDIO.ambience * 0.5
    const lfo = ctx.createOscillator()
    const lfoG = ctx.createGain()
    lfo.frequency.value = 0.07
    lfoG.gain.value = 180
    lfo.connect(lfoG).connect(wlp.frequency)
    wind.connect(wlp).connect(wg).connect(ambienceBus)
    wind.start()
    lfo.start()

    // Diesel idle: two detuned low sawtooths + a 'chug' amplitude wobble.
    engineLp = ctx.createBiquadFilter()
    engineLp.type = 'lowpass'
    engineLp.frequency.value = 260
    engineGain = ctx.createGain()
    engineGain.gain.value = 0
    const chug = ctx.createGain()
    chug.gain.value = 0.6
    const chugLfo = ctx.createOscillator()
    const chugDepth = ctx.createGain()
    chugLfo.frequency.value = 11
    chugRate = chugLfo.frequency
    chugDepth.gain.value = 0.35
    chugLfo.connect(chugDepth).connect(chug.gain)
    for (const [f, d] of [[38, 0], [57, 7]]) {
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.value = f
      o.detune.value = d
      o.connect(chug)
      o.start()
      engineOscs.push([o, f])
    }
    chugLfo.start()
    chug.connect(engineLp).connect(engineGain).connect(worldBus)

    // Tyre roar: looping noise through a lowpass that opens with the speed.
    const road = ctx.createBufferSource()
    road.buffer = noiseBuf
    road.loop = true
    roadLp = ctx.createBiquadFilter()
    roadLp.type = 'lowpass'
    roadLp.frequency.value = 220
    roadGain = ctx.createGain()
    roadGain.gain.value = 0
    road.connect(roadLp).connect(roadGain).connect(worldBus)
    road.start()
    // Tyre squeal: narrow bands of noise round 1.1 and 1.7 kHz, wobbling.
    const sq = ctx.createBufferSource()
    sq.buffer = noiseBuf
    sq.loop = true
    const sqGain = ctx.createGain()
    sqGain.gain.value = 0
    for (const [f, q] of [[1100, 18], [1720, 22]]) {
      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = f
      bp.Q.value = q
      const wob = ctx.createOscillator()
      const wobG = ctx.createGain()
      wob.frequency.value = 6.5
      wobG.gain.value = f * 0.04
      wob.connect(wobG).connect(bp.frequency)
      wob.start()
      sq.connect(bp).connect(sqGain)
    }
    sqGain.connect(worldBus)
    sq.start()
    squealGain = sqGain
  }
  if (ctx) go()
  else startHooks.push(go)
}

function chirp(t) {
  const base = 2200 + Math.random() * 1600
  const n = 2 + Math.floor(Math.random() * 3)
  for (let i = 0; i < n; i++) {
    tone(ambienceBus, t + i * 0.11, { type: 'sine', freq: base, to: base * (1.2 + Math.random() * 0.3), peak: 0.025, attack: 0.01, decay: 0.07 })
  }
}

// Per frame: distance (m) to the nearest idling bus.
export function updateAmbience(dt, nearestEngine) {
  if (!ctx || ctx.state !== 'running') return
  const t = ctx.currentTime
  if (engineGain && drive !== null) {
    // The bus the player drives: louder, and the pitch and chug climb with the load.
    // The bus the player drives: the pitch and chug follow the rpm (dropping at each
    // shift), the throttle makes it louder and brighter.
    engineGain.gain.setTargetAtTime(0.13 + drive * 0.06 + driveLoad * 0.07, t, 0.12)
    engineLp.frequency.setTargetAtTime(240 + drive * 520 + driveLoad * 380, t, 0.1)
    for (const [o, f] of engineOscs) o.frequency.setTargetAtTime(f * (1 + drive * 1.9), t, 0.09)
    chugRate?.setTargetAtTime(11 + drive * 32, t, 0.09)
  } else if (engineGain) {
    const k = Math.max(0, 1 - nearestEngine / AUDIO.engineRange)
    engineGain.gain.setTargetAtTime(k * k * 0.22, t, 0.25)
    engineLp.frequency.setTargetAtTime(180 + k * 220, t, 0.25)
    for (const [o, f] of engineOscs) o.frequency.setTargetAtTime(f, t, 0.3)
    chugRate?.setTargetAtTime(11, t, 0.3)
  }
  if (roadGain) {
    roadGain.gain.setTargetAtTime(roadWant * roadWant * 0.16, t, 0.2)
    roadLp.frequency.setTargetAtTime(160 + roadWant * 900, t, 0.2)
    squealGain.gain.setTargetAtTime(squealWant * 0.16, t, squealWant > 0 ? 0.05 : 0.15)
  }
  birdTimer -= dt
  if (birdTimer <= 0) {
    birdTimer = 3 + Math.random() * 7
    if (!muted && voices < AUDIO.maxVoices - 4) chirp(t + 0.05)
  }
}
