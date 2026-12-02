// Hunger: the player's only food stat (HUNGER in config.js). It drains while
// `draining` (on the road: the workshop + trip, not the lobby or a cutscene),
// faster when sprinting. Food in the hotbar refills it: with a food slot selected
// the HUD prompt offers "Eat <food>" (hold E / the prompt button). Reaching 0 is a
// faint: the death card, then a hospital bill, and the player wakes at HUNGER.faint.wakeAt.
// The value lives in the economy save (saved every HUNGER.saveEvery s while it drains).
import { HUNGER } from './config.js'
import { charge, economy, itemCount, onReload, setHunger, useItem } from './economy.js'

export const isFood = (id) => !!HUNGER.foods[id]

// die(request): the death card (hud/death.js). onFaint(): as the player goes down.
export function createHunger({ hud, sfx, die, onFaint }) {
  let value = Math.min(HUNGER.max, Math.max(0, economy.hunger))
  let sinceSave = 0
  let fainting = false
  let eatHeld = 0
  let warned = value < HUNGER.starving ? 2 : value < HUNGER.low ? 1 : 0 // warnings already shown this dip

  // A loaded server save replaces the value.
  onReload(() => {
    value = Math.min(HUNGER.max, Math.max(0, economy.hunger))
    sinceSave = 0
    eatHeld = 0
    warned = value < HUNGER.starving ? 2 : value < HUNGER.low ? 1 : 0
  })

  function set(v, persist) {
    value = Math.min(HUNGER.max, Math.max(0, v))
    setHunger(value, persist)
    if (value >= HUNGER.low) warned = 0
    else if (value >= HUNGER.starving && warned > 1) warned = 1
  }

  function faint() {
    fainting = true
    onFaint?.() // e.g. get up from the wheel: with nobody driving the bus brakes
    die({
      title: 'YOU FAINTED',
      text: 'You collapsed from hunger.',
      bill: HUNGER.faint.bill,
      ms: HUNGER.faint.blackoutMs,
      respawn(waived) {
        const paid = waived ? 0 : charge(HUNGER.faint.bill)
        set(HUNGER.faint.wakeAt, true)
        fainting = false
        sfx.error()
        hud.toast(`You fainted from hunger! ${waived ? 'The hospital bill was waived.' : `Hospital bill: -$${paid.toFixed(2)}`}`, 'bad')
      },
    })
  }

  function eat(id) {
    const food = HUNGER.foods[id]
    if (!food || !useItem(id)) return false
    set(value + food.hunger, true)
    sfx.eat()
    hud.toast(`${food.name}: +${food.hunger} hunger`, 'good')
    return true
  }

  return {
    get value() {
      return value
    },
    get fraction() {
      return value / HUNGER.max
    },
    get fainting() {
      return fainting
    },
    eat,
    set: (v) => set(v, true), // dev / later: diners, hospital
    // Per frame. draining: hunger goes down; sprinting: faster.
    update(dt, { draining, sprinting }) {
      if (!draining || fainting) return
      set(value - (HUNGER.drainPerMin / 60) * (sprinting ? HUNGER.sprintMul : 1) * dt, false)
      sinceSave += dt
      if (sinceSave >= HUNGER.saveEvery) {
        sinceSave = 0
        setHunger(value, true)
      }
      if (value < HUNGER.low && warned < 1) {
        warned = 1
        hud.toast("You're getting hungry. Eat something (select food in the hotbar).", 'bad')
      } else if (value < HUNGER.starving && warned < 2) {
        warned = 2
        sfx.error()
        hud.toast("You're starving! Eat now or you'll faint.", 'bad')
      }
      if (value <= 0) faint()
    },
    // The eat prompt for the held hotbar item, or null. pressing = E / the prompt
    // button held this frame. Returns { text, progress } like the other hold prompts.
    prompt(dt, heldId, pressing) {
      const food = HUNGER.foods[heldId]
      if (!food || fainting || itemCount(heldId) <= 0) {
        eatHeld = 0
        return null
      }
      if (value >= HUNGER.fullAt) {
        eatHeld = 0
        return { text: `${food.name} (you're full)`, progress: null }
      }
      if (!pressing) {
        eatHeld = 0
        return { text: `Eat ${food.name}`, progress: 0 }
      }
      eatHeld += dt
      if (eatHeld >= HUNGER.eatHold) {
        eatHeld = -Infinity // one item per press: let go to eat the next
        eat(heldId)
        return { text: `Eat ${food.name}`, progress: 1 }
      }
      return { text: `Eat ${food.name}`, progress: Math.max(0, eatHeld / HUNGER.eatHold) }
    },
  }
}
