// The bus's fuel tank (FUEL in config.js, US gallons). Trip state: reset() fills
// it to FUEL.start when a trip begins. trip.js burns it while the engine runs
// (distance, speed, uphill grade, load, plus idling); station.js fills it from a
// pump, a poured jerry can, or the "Unlimited Fuel" pedestal (this trip only).
import { FUEL, TRIP } from '../config.js'

const METRES_PER_MILE = 1609.34

export function createFuel() {
  let gallons = FUEL.capacity * FUEL.start
  let unlimited = false
  return {
    get gallons() {
      return gallons
    },
    get frac() {
      return unlimited ? 1 : gallons / FUEL.capacity
    },
    get empty() {
      return !unlimited && gallons <= 0
    },
    get reserve() {
      return !unlimited && gallons / FUEL.capacity < FUEL.reserve
    },
    get unlimited() {
      return unlimited
    },
    // Gallons that would still fit.
    get space() {
      return unlimited ? 0 : FUEL.capacity - gallons
    },
    reset() {
      gallons = FUEL.capacity * FUEL.start
      unlimited = false
    },
    // Adds up to g gallons; returns how much went in.
    add(g) {
      const put = Math.max(0, Math.min(g, FUEL.capacity - gallons))
      gallons += put
      return put
    },
    // Sets the tank (the depot tutorial starts it empty).
    set(g) {
      gallons = Math.max(0, Math.min(FUEL.capacity, g))
      unlimited = false
    },
    setUnlimited() {
      unlimited = true
      gallons = FUEL.capacity
    },
    // metres driven this step at speed v (m/s) on `grade` (rise over run along the
    // bus), plus dt s of idling. Returns true if the tank just ran dry.
    burn(metres, v, grade, dt) {
      if (unlimited || gallons <= 0) return false
      const s = Math.min(1, Math.abs(v) / TRIP.drive.maxSpeed)
      const climb = Math.max(0, Math.sign(v) * grade)
      const perMile = FUEL.perMile * (1 + FUEL.speedK * s * s) * (1 + FUEL.climbK * climb) * (1 + FUEL.load)
      gallons -= (Math.abs(metres) / METRES_PER_MILE) * perMile + (FUEL.idlePerMin / 60) * dt
      if (gallons > 0) return false
      gallons = 0
      return true
    },
  }
}
