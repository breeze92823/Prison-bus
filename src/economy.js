// Save + catalog. Two earned currencies only: Cash ($) and Wins.
// Nothing in the game is sold for premium currency; every price below is in
// Cash or Wins. The state lives in localStorage (guests, offline play) and, for a
// signed-in player, on the game server: net.js sends snapshot() and applies the
// stored save with hydrate().
import { ECONOMY, FUEL, HUNGER } from './config.js'

// kind: weapon | class | vehicle | bundle | pass | pack
export const CATALOG = {
  weapons: [
    { id: 'baton', name: 'Baton', desc: 'Standard issue. Free.', price: null, icon: 'baton', owned: true },
    { id: 'pistol', name: 'Pistol', desc: 'Light sidearm, quick draw.', price: { cash: 1200 }, icon: 'pistol' },
    { id: 'shotgun', name: 'Pump Shotgun', desc: 'Close range crowd control.', price: { cash: 3500 }, icon: 'shotgun' },
    { id: 'smg', name: 'SMG', desc: 'High rate of fire.', price: { cash: 6000 }, icon: 'smg' },
    { id: 'rifle', name: 'Assault Rifle', desc: 'Accurate at any range.', price: { cash: 9500 }, icon: 'rifle' },
    { id: 'sniper', name: 'Sniper', desc: 'One shot, long reach.', price: { cash: 15000 }, icon: 'sniper' },
  ],
  classes: [
    { id: 'rookie', name: 'Rookie', desc: 'No perks, no worries.', price: null, icon: 'rookie', owned: true },
    { id: 'medic', name: 'Medic', desc: 'Heals nearby passengers.', price: { cash: 2000 }, icon: 'medic' },
    { id: 'scout', name: 'Scout', desc: '+15% sprint speed.', price: { cash: 5000 }, icon: 'scout' },
    { id: 'engineer', name: 'Engineer', desc: 'Repairs the bus on the run.', price: { cash: 4000 }, icon: 'engineer' },
    { id: 'heavy', name: 'Heavy', desc: 'Extra armour, slower.', price: { cash: 7500 }, icon: 'heavy' },
  ],
  vehicles: [
    { id: 'bus-yellow', name: 'Classic Yellow', desc: 'The original ride.', price: null, icon: 'bus', color: '#f2ac18', owned: true },
    { id: 'bus-blue', name: 'Night Shift', desc: 'Deep blue paint.', price: { cash: 1500 }, icon: 'bus', color: '#2457c5' },
    { id: 'bus-red', name: 'Fire Line', desc: 'Red with black rails.', price: { cash: 2500 }, icon: 'bus', color: '#c9232a' },
    { id: 'bus-rust', name: 'Junkyard', desc: 'Rust and attitude.', price: { cash: 3000 }, icon: 'bus', color: '#7e5546' },
    { id: 'bus-gold', name: 'Gold Bus', desc: 'Reward: follow the game.', price: null, reward: 'gold', icon: 'bus', color: '#f4c430' },
    { id: 'bus-armored', name: 'Spiked Warden', desc: 'Exclusive armoured bus.', price: { wins: 120 }, icon: 'bus', color: '#c9232a' },
  ],
  shop: [
    { id: 'starter', name: 'Starter Pack', desc: 'Pistol + Medic class.', price: { cash: 1999 }, was: { cash: 3200 }, icon: 'pack', grants: ['pistol', 'medic'] },
    { id: 'bundle-inferno', name: 'Inferno Bundle', desc: '6 remodelled guns, lava finish.', price: { wins: 40 }, icon: 'inferno' },
    { id: 'bundle-volt', name: 'Volt Bundle', desc: '6 remodelled guns, neon finish.', price: { wins: 40 }, icon: 'volt' },
    { id: 'bus-armored', name: 'Spiked Warden', desc: 'Exclusive armoured bus.', price: { wins: 120 }, icon: 'bus', color: '#c9232a' },
    { id: 'crate', name: 'Skin Crate', desc: 'A random weapon skin.', price: { cash: 1000 }, icon: 'crate', repeatable: true },
  ],
  pass: { id: 'pass', name: 'Season Pass', desc: 'Double Cash from matches, a pass bus skin and 30 reward tiers.', price: { wins: 25 } },
}

const listeners = new Set()
const reloadListeners = new Set()
const state = load()

// A new player's save. `owner` is the account the local copy was last synced with
// ('' = none: guest progress, which a brand-new account takes over).
function freshState() {
  return { cash: ECONOMY.startCash, wins: ECONOMY.startWins, escapes: 0, owned: [], equipped: { weapon: 'baton', class: 'rookie', vehicle: 'bus-yellow' }, claimed: [], tools: [], bag: { ...HUNGER.startFood, jerrycan: FUEL.startCans }, hunger: HUNGER.max, playtime: 0, cansGiven: true, owner: '' }
}

function load() {
  const fresh = freshState()
  try {
    const raw = JSON.parse(localStorage.getItem(ECONOMY.storageKey) || 'null')
    if (raw && typeof raw === 'object') {
      const s = { ...fresh, ...raw, equipped: { ...fresh.equipped, ...raw.equipped } }
      if (!s.bag || typeof s.bag !== 'object') s.bag = { ...HUNGER.startFood }
      if (!Number.isFinite(s.hunger)) s.hunger = HUNGER.max
      // Saves from before the fuel system get the starting jerry cans once.
      if (!raw.cansGiven) {
        s.bag.jerrycan = (s.bag.jerrycan ?? 0) + FUEL.startCans
        s.cansGiven = true
      }
      return s
    }
  } catch {
    // Corrupt or blocked storage: start fresh.
  }
  return fresh
}
// Writes the local copy without telling the listeners.
export function persist() {
  try {
    localStorage.setItem(ECONOMY.storageKey, JSON.stringify(state))
  } catch {
    // This session only.
  }
}
function save() {
  persist()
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
    const skins = ['Tiger Stripe', 'Arctic', 'Toxic', 'Midnight', 'Candy', 'Carbon']
    save()
    return { ok: true, message: `Crate opened: ${skins[Math.floor(Math.random() * skins.length)]} skin!` }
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
// A brand-new account (nothing stored yet) takes this browser's guest progress. If the local copy
// belongs to another account, it starts from scratch instead.
export function claimFor(owner) {
  if (state.owner && state.owner !== owner) return replace({ ...freshState(), owner })
  state.owner = owner
  persist()
}

// Seconds played with the tab visible; written with the next save.
export function addPlaytime(s) {
  state.playtime += s
}
