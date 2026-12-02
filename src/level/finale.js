// The end of the road (GAME_DESIGN.md section 10 / step 12; FINALE in config.js): at the
// prison the trip is scored from runstats.js and the bus, the payout is added, and New Game+
// moves the player on to the next route (a new highway, more dangerous, better paid).
import { FINALE, NG_LEVEL } from '../config.js'
import { addRideBonus, claimReward } from '../economy.js'
import { run } from './runstats.js'
import { passBonus } from '../perks.js'
import { setChapter } from '../runsetup.js'

const S = FINALE.stars

// The trip's result: { stars, checks: [{ ok, text }], lines: [{ text, cash }], cash, wins, route }.
// delivered: prisoners in the bus at the gate; condition: trip.condition; hours: game hours now.
export function score({ delivered, condition, hours }) {
  const took = Math.max(0, hours - run.startHours)
  const bus = (condition.engine + condition.cage) / 2
  const checks = [
    { ok: true, text: 'Made it to the State Prison' },
    { ok: delivered >= S.prisoners, text: `Delivered ${S.prisoners}+ prisoners (${delivered})` },
    { ok: run.knockouts + run.faints === 0, text: `Never knocked out or fainted${run.knockouts + run.faints ? ` (${run.knockouts + run.faints}x)` : ''}` },
    { ok: bus >= S.condition, text: `Bus in good shape: engine and cage ${Math.round(bus)}% (${S.condition}%+)` },
    { ok: took <= S.fastHours, text: `On time: ${Math.round(took)} h on the road (${S.fastHours} h or less)` },
  ]
  // An empty bus earns the arrival only: the stars are for a delivery done well.
  if (!delivered) for (const c of checks.slice(2)) if (c.ok) {
    c.ok = false
    c.text += ' (no prisoners aboard)'
  }
  const stars = checks.filter((c) => c.ok).length
  const k = 1 + FINALE.ng.pay * NG_LEVEL
  const lines = [
    { text: 'Delivery fee', cash: Math.round(FINALE.base * k) },
    { text: `${delivered} prisoner${delivered === 1 ? '' : 's'} delivered`, cash: Math.round(delivered * FINALE.perPrisoner * k) },
    { text: `${stars} star${stars === 1 ? '' : 's'}`, cash: Math.round(stars * FINALE.perStar * k) },
  ]
  // Season Pass: a share on top of the lot.
  const pass = passBonus()
  if (pass.k) lines.push({ text: `Season Pass +${Math.round(pass.k * 100)}%`, cash: Math.round(lines.reduce((s, l) => s + l.cash, 0) * pass.k) })
  return {
    stars,
    checks,
    lines,
    cash: lines.reduce((s, l) => s + l.cash, 0),
    wins: FINALE.wins[stars - 1] + NG_LEVEL + pass.wins,
    route: NG_LEVEL + 1,
    extras: { camps: run.camps, fought: run.fought, tolls: run.tolls, lost: run.lost, picked: run.picked },
  }
}

// Pays the result (once per arrival).
export function payOut(result) {
  addRideBonus(result.cash, result.wins)
}

// New Game+: unlocks the next route (saved as 'route-N' in `claimed`); the page reloads to
// build the new highway. False at the last route.
export function nextRoute() {
  if (NG_LEVEL >= FINALE.ng.max) return false
  claimReward(`route-${NG_LEVEL + 2}`, [], 0)
  setChapter(NG_LEVEL + 2) // the Create Lobby panel's chapter moves on with it
  return true
}
export const ROUTE = NG_LEVEL + 1
export const LAST_ROUTE = FINALE.ng.max + 1
