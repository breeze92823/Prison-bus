// Save + catalog. Two earned currencies only: Cash ($) and Wins.
// Nothing in the game is sold for premium currency; every price below is in
// Cash or Wins. Progress is saved on the game server only (signed-in players): net.js
// sends snapshot() and applies the stored save with hydrate(). No save is kept in the
// browser, so guests and offline play lose it when the page is closed or reloaded.
import { ECONOMY, FUEL, HANDOFF, HUNGER, LOBBY_PERKS, SHOP_ITEMS } from './config.js'

// kind: weapon | class | vehicle | bundle | pass | pack
export const CATALOG = {
  // Weapons are melee in the game: `power` x the hit (perks.js weaponPower).
  weapons: [
    { id: 'baton', name: 'Baton', desc: 'Standard issue. Free.', price: null, icon: 'baton', owned: true, power: 1 },
    { id: 'pistol', name: 'Pistol', desc: 'Pistol-whip: hits 10% harder.', price: { cash: 1500 }, icon: 'pistol', power: 1.1 },
    { id: 'shotgun', name: 'Pump Shotgun', desc: 'Heavy stock: hits 20% harder.', price: { cash: 3000 }, icon: 'shotgun', power: 1.2 },
    { id: 'smg', name: 'SMG', desc: 'Quick and solid: hits 30% harder.', price: { cash: 5000 }, icon: 'smg', power: 1.3 },
    { id: 'rifle', name: 'Assault Rifle', desc: 'Long butt: hits 40% harder.', price: { cash: 7500 }, icon: 'rifle', power: 1.4 },
    { id: 'sniper', name: 'Sniper', desc: 'The longest reach: hits 50% harder.', price: { cash: 11000 }, icon: 'sniper', power: 1.5 },
  ],
  // Equip one; its perk works on the road (perks.js).
  classes: [
    { id: 'rookie', name: 'Rookie', desc: 'No perks, no worries.', price: null, icon: 'rookie', owned: true },
    { id: 'medic', name: 'Medic', desc: 'Bandages and med kits heal 50% more.', price: { cash: 2500 }, icon: 'medic' },
    { id: 'scout', name: 'Scout', desc: '+15% sprint speed.', price: { cash: 2000 }, icon: 'scout' },
    { id: 'engineer', name: 'Engineer', desc: 'The engine slowly repairs itself on the road.', price: { cash: 4000 }, icon: 'engineer' },
    { id: 'heavy', name: 'Heavy', desc: 'Take 25% less damage, move 8% slower.', price: { cash: 4500 }, icon: 'heavy' },
  ],
  // Equip one: it repaints your prison bus (perks.js busSkin).
  vehicles: [
    { id: 'bus-yellow', name: 'The Old Wreck', desc: 'The bus you fixed up in the depot. Free.', price: null, icon: 'bus', color: '#a0705f', owned: true },
    { id: 'bus-blue', name: 'Night Shift', desc: 'Deep blue paint.', price: { cash: 1500 }, icon: 'bus', color: '#2457c5' },
    { id: 'bus-red', name: 'Fire Line', desc: 'Red with black rails.', price: { cash: 2000 }, icon: 'bus', color: '#c9232a' },
    { id: 'bus-rust', name: 'Junkyard', desc: 'Rust and attitude.', price: { cash: 1000 }, icon: 'bus', color: '#7e5546' },
    { id: 'bus-gold', name: 'Gold Bus', desc: 'Reward: follow the game.', price: null, reward: 'gold', icon: 'bus', color: '#f4c430' },
    { id: 'bus-armored', name: 'Spiked Warden', desc: 'Armoured red bus: works as Armor Plating.', price: { wins: 45 }, icon: 'bus', color: '#c9232a' },
  ],
  shop: [
    { id: 'starter', name: 'Starter Pack', desc: 'Pistol + Medic class.', price: { cash: 2999 }, was: { cash: 4000 }, icon: 'pack', grants: ['pistol', 'medic'] },
    { id: 'bundle-inferno', name: 'Inferno Bundle', desc: 'Shotgun + Assault Rifle + Heavy class.', price: { wins: 25 }, icon: 'inferno', grants: ['shotgun', 'rifle', 'heavy'] },
    { id: 'bundle-volt', name: 'Volt Bundle', desc: 'SMG + Sniper + Scout class.', price: { wins: 30 }, icon: 'volt', grants: ['smg', 'sniper', 'scout'] },
    { id: 'bus-armored', name: 'Spiked Warden', desc: 'Armoured red bus: works as Armor Plating.', price: { wins: 45 }, icon: 'bus', color: '#c9232a' },
    { id: 'crate', name: 'Supply Crate', desc: '6 random road supplies: food, first aid, jerry cans.', price: { cash: 150 }, icon: 'crate', repeatable: true },
  ],
  pass: { id: 'pass', name: 'Season Pass', desc: '+20% on every prison payout and +2 Wins per delivery.', price: { wins: 30 } },
}

const listeners = new Set()
const reloadListeners = new Set()
const state = load()

// A new player's save. `owner` is the account this tab's state was last synced with
// ('' = none: guest progress, which a brand-new account takes over).
function freshState() {
  return { cash: ECONOMY.startCash, wins: ECONOMY.startWins, escapes: 0, owned: [], equipped: { weapon: 'baton', class: 'rookie', vehicle: 'bus-yellow' }, claimed: [], tools: [], bag: { ...HUNGER.startFood, jerrycan: FUEL.startCans }, hunger: HUNGER.max, playtime: 0, cansGiven: true, owner: '' }
}

// A new player's state, or the one handed over by the game's own reload (taken once).
function load() {
  const fresh = freshState()
  if (!HANDOFF) return fresh
  try {
    sessionStorage.removeItem(ECONOMY.handoffKey)
  } catch {
    // Blocked storage: nothing could have been read from it.
  }
  return { ...fresh, ...HANDOFF, equipped: { ...fresh.equipped, ...HANDOFF.equipped } }
}
// Called right before the game reloads the page itself: the next load starts from this state.
export function keepForReload() {
  try {
    sessionStorage.setItem(ECONOMY.handoffKey, JSON.stringify(state))
  } catch {
    // Blocked storage: a signed-in player still gets the server's save back.
  }
}
// Tells the listeners the state changed (net.js sends it to the server on its own timer).
function save() {
  for (const fn of listeners) fn(state)
}

export const economy = state
export function onEconomy(fn) {
  listeners.add(fn)
  fn(state)
  return () => listeners.delete(fn)
}

const defaults = new Set(Object.values(CATALOG).flat().filter((i) => i?.owned).map((i) => i.id))
export const owns = (id) => defaults.has(id) || state.owned.includes(id)

export function priceText(price) {
  if (!price) return 'FREE'
  if (price.cash != null) return `$${price.cash.toLocaleString('en-US')}`
  return `${price.wins} Wins`
}
export function canAfford(price) {
  if (!price) return true
  if (price.cash != null) return state.cash >= price.cash
  return state.wins >= price.wins
}
export function shortfall(price) {
  if (price.cash != null) return `Need $${(price.cash - state.cash).toLocaleString('en-US')} more`
  return `Need ${price.wins - state.wins} more Wins`
}

// Returns { ok, message }.
export function buy(item) {
  if (!item.repeatable && owns(item.id)) return { ok: false, message: 'Already owned' }
  if (!item.price) return { ok: false, message: 'Not for sale' }
  if (!canAfford(item.price)) return { ok: false, message: shortfall(item.price) }
  if (item.price.cash != null) state.cash -= item.price.cash
  else state.wins -= item.price.wins
  if (item.id === 'crate') {
    // Supply Crate: random road supplies into the bag.
    const C = LOBBY_PERKS.crate
    const got = {}
    for (let i = 0; i < C.items; i++) {
      const id = C.from[Math.floor(Math.random() * C.from.length)]
      state.bag[id] = (state.bag[id] ?? 0) + 1
      got[id] = (got[id] ?? 0) + 1
    }
    save()
    return { ok: true, message: `Crate opened: ${Object.entries(got).map(([id, n]) => `${n}x ${SHOP_ITEMS[id]?.name ?? id}`).join(', ')}` }
  }
  state.owned.push(item.id)
  for (const g of item.grants ?? []) if (!state.owned.includes(g)) state.owned.push(g)
  save()
  return { ok: true, message: `${item.name} unlocked!` }
}

export function equip(slot, id) {
  if (!owns(id)) return
  state.equipped[slot] = id
  save()
}

export function claimReward(id, items, cash) {
  if (state.claimed.includes(id)) return false
  state.claimed.push(id)
  for (const i of items) if (!state.owned.includes(i)) state.owned.push(i)
  state.cash += cash
  save()
  return true
}
export const claimed = (id) => state.claimed.includes(id)

// Bonus for riding a bus out of the yard (until full rounds exist).
export function addRideBonus(cash, wins) {
  state.cash += cash
  state.wins += wins
  state.escapes += 1
  save()
}

// Earned Cash on its own (repair job, trip checkpoints).
export function addCash(cash, wins = 0) {
  state.cash += cash
  state.wins += wins
  save()
}

// --- Bag (stackable consumables: food now; jerry cans, bandages later) ---------------
export const itemCount = (id) => state.bag[id] ?? 0
export function addItem(id, n = 1) {
  state.bag[id] = itemCount(id) + n
  save()
}
// Takes one; false if there is none.
export function useItem(id) {
  if (itemCount(id) <= 0) return false
  state.bag[id] -= 1
  if (state.bag[id] <= 0) delete state.bag[id]
  save()
  return true
}

// --- Hunger (hunger.js owns the rules; the value lives in the save) ------------------
// persist=false just updates it (the per-frame drain); hunger.js saves now and then.
export function setHunger(v, persist = true) {
  state.hunger = v
  if (persist) save()
}

// --- Tools (wrench, welder, shovel, axe): picked up in the depot tutorial, kept ---
export const ownsTool = (id) => (state.tools ?? []).includes(id)
export function grantTool(id) {
  if (!state.tools) state.tools = []
  if (state.tools.includes(id)) return false
  state.tools.push(id)
  save()
  return true
}

// A purchase in Cash (shop items, fuel): false (nothing taken) if the player can't afford it.
export function spend(cash) {
  if (state.cash < cash - 1e-9) return false
  state.cash = Math.max(0, state.cash - cash)
  save()
  return true
}

// A bill (hospital, later repairs/tolls): takes what the player has, never below 0.
// Returns the amount actually paid.
export function charge(cash) {
  const paid = Math.min(cash, Math.max(0, state.cash))
  state.cash -= paid
  save()
  return paid
}

// --- Server save (net.js; backend sanitize.ts) --------------------------------------
const SAVED = ['cash', 'wins', 'escapes', 'owned', 'equipped', 'claimed', 'tools', 'bag', 'hunger', 'playtime']
export const snapshot = () => Object.fromEntries(SAVED.map((k) => [k, state[k]]))

// Called when the whole save was swapped (a loaded or reset one): for code that keeps its own
// copy of a value (hunger.js). Returns an unsubscribe.
export function onReload(fn) {
  reloadListeners.add(fn)
  return () => reloadListeners.delete(fn)
}
// Replaces the state in place (everyone holds the same `economy` object).
function replace(next) {
  for (const k of Object.keys(state)) delete state[k]
  Object.assign(state, next)
  // Reload listeners first: nothing may write an old copy back over the new state.
  for (const fn of reloadListeners) fn(state)
  save()
}

// The account's stored save over a new player's state. `owner` = its user id.
export function hydrate(doc, owner) {
  const next = { ...freshState(), owner }
  for (const k of SAVED) if (doc[k] !== undefined) next[k] = doc[k]
  next.equipped = { ...freshState().equipped, ...doc.equipped }
  replace(next)
}
// A brand-new account (nothing stored yet) takes this tab's guest progress. If the state
// belongs to another account, it starts from scratch instead.
export function claimFor(owner) {
  if (state.owner && state.owner !== owner) return replace({ ...freshState(), owner })
  state.owner = owner
}

// Seconds played with the tab visible; written with the next save.
export function addPlaytime(s) {
  state.playtime += s
}
