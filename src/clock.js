// The game clock (CLOCK in config.js): hours 0..24 and a day count. It runs on the
// road (main.js calls update while in the workshop world) and drives lighting.js
// (setClock): the sun's arc, the dusk tint, night. Fainting costs CLOCK.faintHours.
import { CLOCK } from './config.js'

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export const clock = {
  hours: CLOCK.start,
  day: 1,
  running: false,
  reset() {
    this.hours = CLOCK.start
    this.day = 1
  },
  advance(h) {
    this.hours += h
    while (this.hours >= 24) {
      this.hours -= 24
      this.day++
    }
  },
  update(dt) {
    if (this.running) this.advance((24 * dt) / (CLOCK.dayMinutes * 60))
  },
  // 0 = full day, 1 = full night (eased over CLOCK.twilight either side of sunrise / sunset).
  get night() {
    const h = this.hours
    const tw = CLOCK.twilight
    const morning = smooth(CLOCK.sunrise - tw, CLOCK.sunrise + tw, h)
    const evening = 1 - smooth(CLOCK.sunset - tw, CLOCK.sunset + tw, h)
    return 1 - Math.min(morning, evening)
  },
  // 0..1 how much sunrise / sunset glow there is (peaks as the sun meets the horizon).
  get dusk() {
    const h = this.hours
    const w = CLOCK.twilight * 1.6
    const near = (c) => Math.max(0, 1 - Math.abs(h - c) / w)
    return Math.max(near(CLOCK.sunrise + 0.3), near(CLOCK.sunset - 0.3))
  },
  // The sun's elevation and azimuth (degrees) at this hour (below the horizon at night).
  sun(out) {
    const f = (this.hours - CLOCK.sunrise) / (CLOCK.sunset - CLOCK.sunrise) // 0 at sunrise, 1 at sunset
    out.elevation = Math.sin(Math.min(1, Math.max(0, f)) * Math.PI) * CLOCK.noonElevation
    out.azimuth = CLOCK.riseAzimuth + (CLOCK.setAzimuth - CLOCK.riseAzimuth) * Math.min(1, Math.max(0, f))
    return out
  },
  get isNight() {
    return this.night > 0.5
  },
  text() {
    const h = Math.floor(this.hours)
    const m = Math.floor((this.hours - h) * 60)
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
  },
}
