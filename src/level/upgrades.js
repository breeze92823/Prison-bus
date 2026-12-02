// Bus upgrades (UPGRADES in config.js; GAME_DESIGN.md section 9): bought once with Cash at
// a garage or a police station desk and kept in the save (economy `owned`, id 'up-<key>').
// Each system asks hasUpgrade(key) and applies the effect itself (fuel.js tank, trip.js
// armor / runflat / spotlights / roof / cage knocks, hazards.js ram / winch / cb, combat.js
// cage, prisoners.js cells, ridebus.js the parts on the bus).
import { UPGRADES } from '../config.js'
import { buy, owns } from '../economy.js'
import { armoredSkin } from '../perks.js'

const U = UPGRADES.list
export const UPGRADE_KEYS = Object.keys(U)
export const upgradeId = (key) => 'up-' + key
// The Spiked Warden bus skin counts as Armor Plating.
export const hasUpgrade = (key) => owns(upgradeId(key)) || (key === 'armor' && armoredSkin())
export const upgrade = (key) => U[key]

const listeners = new Set()
// fn(key) after a purchase (the bus shows the new part).
export function onUpgrade(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

// Buys it with Cash: { ok, message }.
export function buyUpgrade(key) {
  const u = U[key]
  const r = buy({ id: upgradeId(key), name: u.name, price: { cash: u.price } })
  if (r.ok) for (const fn of listeners) fn(key)
  return r
}

// Menu rows for a desk ('garage' | 'police'), for menu.js.
export function upgradeRows(desk, { sfx, hud }) {
  return UPGRADE_KEYS.filter((k) => U[k].at.includes(desk)).map((k) => {
    const u = U[k]
    const have = owns(upgradeId(k)) // bought (the armoured skin alone does not make it OWNED)
    return {
      icon: u.icon,
      name: u.name,
      desc: u.desc,
      price: have ? 0 : u.price,
      label: have ? 'OWNED' : undefined,
      disabled: have,
      act: () => {
        const r = buyUpgrade(k)
        if (r.ok) {
          sfx.buy()
          hud.toast(`${u.name} fitted to the bus!`, 'good')
        } else hud.toast(r.message, 'bad')
      },
    }
  })
}
