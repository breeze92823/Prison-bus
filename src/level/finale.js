// The end of the road (GAME_DESIGN.md section 10 / step 12; FINALE in config.js): at the
// prison the trip is scored from runstats.js and the bus, and the payout is added. There is
// one road (no New Game+).
import { FINALE } from '../config.js'
import { addRideBonus } from '../economy.js'
import { run } from './runstats.js'
import { passBonus } from '../perks.js'

const S = FINALE.stars

// The trip's result: { stars, checks: [{ ok, text }], lines: [{ text, cash }], cash, wins, extras }.
// delivered: prisoners in the bus at the gate; condition: trip.condition; hours: game hours now.
// shares: teammates splitting the prisoners' pay (1 alone).
export function score({ delivered, shares = 1, condition, hours }) {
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
  const lines = [
    { text: 'Delivery fee', cash: FINALE.base },
    { text: `${delivered} prisoner${delivered === 1 ? '' : 's'} delivered${shares > 1 ? `, split ${shares} ways` : ''}`, cash: Math.round((delivered * FINALE.perPrisoner) / shares) },
    { text: `${stars} star${stars === 1 ? '' : 's'}`, cash: stars * FINALE.perStar },
  ]
  // Season Pass: a share on top of the lot.
  const pass = passBonus()
  if (pass.k) lines.push({ text: `Season Pass +${Math.round(pass.k * 100)}%`, cash: Math.round(lines.reduce((s, l) => s + l.cash, 0) * pass.k) })
  return {
    stars,
    checks,
    lines,
    cash: lines.reduce((s, l) => s + l.cash, 0),
    wins: FINALE.wins[stars - 1] + pass.wins,
    extras: { camps: run.camps, fought: run.fought, tolls: run.tolls, lost: run.lost, picked: run.picked },
  }
}

// Pays the result (once per arrival).
export function payOut(result) {
  addRideBonus(result.cash, result.wins)
}
