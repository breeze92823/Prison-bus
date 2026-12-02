// What the lobby shop's items do in play (economy.js CATALOG; LOBBY_PERKS in config.js):
// the weapon in your hand hits harder (`power`), the equipped class gives a perk, the
// equipped bus skin repaints the ride bus (the armoured one also works as Armor Plating),
// the Season Pass adds to every prison payout. Every system asks these.
import { LOBBY_PERKS } from './config.js'
import { CATALOG, economy, owns } from './economy.js'

const K = LOBBY_PERKS
const WEAPONS = new Map(CATALOG.weapons.map((w) => [w.id, w]))

// Melee damage multiplier for the held item (a shop weapon's `power`; tools and the baton 1).
export const weaponPower = (heldId) => WEAPONS.get(heldId)?.power ?? 1
// The equipped class, if owned ('rookie' otherwise).
export const playerClass = () => (owns(economy.equipped.class) ? economy.equipped.class : 'rookie')
export const isClass = (id) => playerClass() === id
// Walk / sprint speed multiplier (Scout sprints faster, Heavy is slower).
export function speedScale(sprinting) {
  const c = playerClass()
  if (c === 'scout' && sprinting) return K.scoutSprint
  if (c === 'heavy') return K.heavySpeed
  return 1
}
// Damage you take x this (Heavy).
export const damageTaken = () => (isClass('heavy') ? K.heavyDamage : 1)
// Bandage / med kit healing x this (Medic).
export const healScale = () => (isClass('medic') ? K.medicHeal : 1)
// Engine points per minute the bus repairs itself on the road (Engineer).
export const engineerFix = () => (isClass('engineer') ? K.engineerFix : 0)
// The ride bus's paint: { variant, armored } from the equipped bus skin.
export function busSkin() {
  const id = owns(economy.equipped.vehicle) ? economy.equipped.vehicle : 'bus-yellow'
  return K.skins[id] ?? K.skins['bus-yellow']
}
// The Spiked Warden counts as Armor Plating.
export const armoredSkin = () => busSkin().armored === true
// Season Pass: prison payout x (1 + pass), + passWins Wins a delivery.
export const passBonus = () => (owns('pass') ? { k: K.passPay, wins: K.passWins } : { k: 0, wins: 0 })
