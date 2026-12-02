import { Vector3 } from 'three'
import { TOOLS, TRIP, TUTORIAL, WORKSHOP } from '../config.js'
import { createEmitter } from '../lobby/particles.js'
import { addCash, addItem, grantTool, ownsTool } from '../economy.js'
import { origin } from '../origin.js'
import { CAGE_WELD } from './ridebus.js'
import { createGuide } from './guide.js'

// The depot tutorial's second half (GAME_DESIGN.md section 1), once repair.js has
// the bus back on its wheels. Each task teaches a tool that stays in the hotbar:
//   cage     take the Welder from the tool cart, walk into the bus and, with it
//            selected, hold E at the broken bars behind the driver's seat.
//   fuel     take the jerry can from the cart and pour it into the fuel cap (door
//            side; station.js does the pouring): the depot then tops the tank off.
// With both done the tutorial is over: it pays TUTORIAL.reward and hands over the
// Axe (bandit roadblocks are chopped with it). ACCEPT on the order card is held back
// (deps.canAccept in trip.js) until then.
//   deps: { scene, workshop, trip, ride, cart (repair.js cart tools), sfx, hud, held(), selectTool(id) }
const O = WORKSHOP.origin
const T = TUTORIAL
// Emitters are scene children the floating origin moves: fire at a scene point.
const fireAt = (em, x, y, z) => em.fire(x - em.points.position.x, y, z - em.points.position.z)

export function createTutorial(deps) {
  const { workshop, trip, cart, sfx, hud } = deps
  const root = workshop.root

  // --- Effects ---
  const sparks = createEmitter(deps.scene, {
    count: 60, life: 0.5, origin: { x: 0, y: 0, z: 0 }, spread: [0.15, 0.15, 0.15], vel: [0, 1.2, 0], velRand: [2.2, 1.6, 2.2], gravity: -9, size: 0.06, colorA: '#ffffff', colorB: '#ffb02b', glow: 4, burst: true, map: 'sparkle',
  })

  // --- Objective card ---
  const card = document.createElement('div')
  card.className = 'rp road'
  card.innerHTML = `<div class="rp-title">GET ON THE ROAD</div>
    <div class="rp-row" data-k="cage"><i class="rp-ico weld"></i><span>Weld the cage</span><b></b></div>
    <div class="rp-row" data-k="fuel"><i class="rp-ico fuel"></i><span>Fuel up</span><b></b></div>
    <div class="rp-tip"></div>`
  document.body.appendChild(card)
  const rows = {}
  for (const k of ['cage', 'fuel']) rows[k] = card.querySelector(`[data-k=${k}]`)
  const tipEl = card.querySelector('.rp-tip')
  const guide = createGuide(root)

  // --- State ---
  let active = false
  let welded = false
  let canTaken = false
  let fueled = false
  let progress = 0
  let latch = false
  let lastKey = ''
  let sparkT = 0
  let tipShown = ''
  let doneTimer = 0
  const local = { x: 0, z: 0 }
  const v = new Vector3()
  const doorStand = { x: WORKSHOP.bus.x + TRIP.board.x, z: WORKSHOP.bus.z + TRIP.board.z }

  const has = (id) => ownsTool(id)

  function setRow(k, text, ok) {
    rows[k].querySelector('b').textContent = text
    rows[k].classList.toggle('done', ok)
  }
  function refreshCard() {
    setRow('cage', welded ? '1/1' : '0/1', welded)
    setRow('fuel', fueled ? '1/1' : '0/1', fueled)
    const held = deps.held?.()
    let tip
    if (!welded && !has('welder')) tip = 'Grab the <b>Welder</b> from the tool cart (hold <kbd>E</kbd>).'
    else if (!welded) tip = 'Walk into the bus. With the <b>Welder</b> selected, hold <kbd>E</kbd> at the broken cage bars behind the driver’s seat.'
    else if (!fueled && !canTaken) tip = 'The tank is empty. Grab the <b>jerry can</b> from the tool cart (hold <kbd>E</kbd>).'
    else if (!fueled) tip = held === 'jerrycan' ? 'Pour it into the <b>fuel cap</b> on the door side, behind the door (hold <kbd>E</kbd>).' : 'Select the <b>jerry can</b> in the hotbar, then pour it into the fuel cap (door side).'
    else tip = 'All set. Take the driver’s seat and accept the order!'
    if (tip !== tipShown) {
      tipShown = tip
      tipEl.innerHTML = tip
    }
  }

  // The guide's target for the current task.
  function pickTarget() {
    const aboard = trip.aboard || trip.pinned
    if (!welded && !has('welder')) return guide.set(cart.welder.position.x - 1.6, cart.welder.position.z, cart.welder.position.x, 2.0, cart.welder.position.z)
    if (!welded) {
      if (!aboard) return guide.set(doorStand.x, doorStand.z, doorStand.x + 1.2, 2.6, doorStand.z)
      trip.toWorld([CAGE_WELD.x, CAGE_WELD.y + 0.9, CAGE_WELD.z], v)
      return guide.set(v.x - O.x + origin.x, v.z - O.z + origin.z, v.x - O.x + origin.x, v.y, v.z - O.z + origin.z)
    }
    if (!fueled) {
      if (!canTaken) return guide.set(cart.can.position.x - 1.6, cart.can.position.z, cart.can.position.x, 2.0, cart.can.position.z)
      trip.capWorld(v)
      const cx = v.x - O.x + origin.x
      const cz = v.z - O.z + origin.z
      return guide.set(cx - 1.4, cz, cx, v.y + 0.9, cz)
    }
    guide.clear()
  }

  // A teammate did a task (crew.js facts).
  deps.crew?.on('tut:', (task, v, mine) => {
    if (!active || mine) return
    if (task === 'weld' && !welded) {
      welded = true
      trip.setCage(100)
      hud.toast('Your team welded the cage.', 'good')
    } else if (task === 'fuel' && !fueled) {
      welded = fueled = canTaken = true
      cart.can.visible = false
      trip.setCage(100)
      trip.fuel.set(Infinity)
      hud.toast('Your team fuelled the bus. Full!', 'good')
      doneTimer = setTimeout(() => active && complete(), 1500)
    }
    refreshCard()
  })

  // Weld + fuel done: the reward, the Axe, and the tutorial is over.
  function complete() {
    active = false
    for (const id of ['wrench', 'welder']) grantTool(id) // whoever did the work, everyone keeps the tools
    if (!has('axe')) {
      grantTool('axe')
      hud.toast(`Got the ${TOOLS.axe.name}! Chop bandit roadblocks off the road with it.`, 'good')
    }
    addCash(T.reward.cash, T.reward.wins)
    sfx.fixed()
    hud.toast(`The bus is ready! +$${T.reward.cash} and +${T.reward.wins} Win`, 'good')
    setActiveCard(false)
  }

  function take(id, mesh, msg) {
    mesh.visible = false
    grantTool(id)
    deps.selectTool?.(id)
    sfx.pickup()
    hud.toast(`Got the ${TOOLS[id].name}! ${msg}`, 'good')
  }

  function setActiveCard(on) {
    card.classList.toggle('on', on)
    if (!on) guide.hide()
  }

  // A hold-to-act prompt: returns { text, progress } and runs act() once the hold completes.
  function holdPrompt(dt, key, text, secs, holding, act, fx) {
    if (key !== lastKey) {
      progress = 0
      lastKey = key
    }
    if (!holding) latch = false
    if (holding && !latch) {
      progress += dt / secs
      fx?.()
      if (progress >= 1) {
        progress = 0
        latch = true
        act()
        refreshCard()
        return null
      }
    } else progress = Math.max(0, progress - dt * 3)
    return { text, progress }
  }
  const near = (x, z, r = T.reach) => Math.hypot(x - local.x, z - local.z) < r

  return {
    get active() {
      return active
    },
    // The repair is done: the bus starts empty and with its cage broken.
    start() {
      clearTimeout(doneTimer)
      active = true
      welded = false
      fueled = false
      canTaken = false
      trip.setCage(0) // the cage starts bent open (trip.js condition)
      trip.fuel.set(0)
      cart.welder.visible = !ownsTool('welder')
      cart.can.visible = true
      setActiveCard(true)
      refreshCard()
    },
    reset() {
      clearTimeout(doneTimer)
      active = false
      setActiveCard(false)
    },
    // Dev: everything done (cage welded, tank full), as after the tutorial.
    finish() {
      clearTimeout(doneTimer)
      active = false
      welded = fueled = canTaken = true
      trip.setCage(100)
      trip.fuel.set(Infinity)
      for (const id of ['welder', 'axe']) grantTool(id)
      cart.welder.visible = cart.can.visible = false
      setActiveCard(false)
    },
    // trip.js deps.canAccept: why the order cannot be taken yet, or null.
    canAccept() {
      if (!active) return null
      if (!welded) return 'Weld the broken cage first (Welder from the tool cart).'
      if (!fueled) return 'The tank is empty! Fuel up from the jerry can first.'
      return null
    },
    // Per frame. pos = feet (world), facing, holding = E / button held, free = on foot and not in a cutscene.
    update(dt, time, pos, facing, holding, free) {
      local.x = pos.x - O.x + origin.x
      local.z = pos.z - O.z + origin.z
      if (!active) return null
      // Fuel: the first can in the yard's tank, and the depot tops it off.
      if (welded && !fueled && trip.state === 'parked' && trip.fuel.gallons > 0.01) {
        fueled = true
        deps.crew?.world('tut:fuel')
        setTimeout(() => {
          trip.fuel.set(Infinity)
          hud.toast('Nice pour! The depot tops off the rest of the tank. Full!', 'good')
          sfx.fit()
        }, 700)
        doneTimer = setTimeout(() => active && complete(), 2200)
        refreshCard()
      }

      pickTarget()
      const aboard = trip.aboard || trip.pinned
      guide.update(dt, time, local.x, local.z, free || trip.pinned, !aboard)
      refreshCard()
      if (!free) {
        progress = 0
        return null
      }

      const held = deps.held?.()
      // --- Yard: welder, the cage, the jerry can ---
      if (!welded && !has('welder') && cart.welder.visible && near(cart.welder.position.x, cart.welder.position.z, T.reach + 0.6)) {
        return holdPrompt(dt, 'welder', 'Take Welder', 0.5, holding, () => take('welder', cart.welder, 'Weld the cage in the bus.'))
      }
      if (!welded && trip.aboard) {
        trip.toWorld([CAGE_WELD.stand.x, 0, CAGE_WELD.stand.z], v)
        if (Math.hypot(v.x - pos.x, v.z - pos.z) < 1.6) {
          if (held !== 'welder') return { text: has('welder') ? 'Select the Welder (hotbar) to weld' : 'Get the Welder from the tool cart', progress: null }
          return holdPrompt(dt, 'weld', 'Weld Cage', T.weldHold, holding, () => {
            welded = true
            deps.crew?.world('tut:weld')
            trip.setCage(100)
            sfx.fixed()
            hud.toast('Cage welded! The Welder fixes it after crashes and fights too.', 'good')
          }, () => {
            if ((sparkT -= dt) <= 0) {
              sparkT = 0.12
              trip.toWorld([CAGE_WELD.x, CAGE_WELD.y, CAGE_WELD.z - 0.05], v)
              fireAt(sparks, v.x, v.y, v.z)
              sfx.ratchet()
            }
          })
        }
      }
      if (welded && !canTaken && cart.can.visible && near(cart.can.position.x, cart.can.position.z, T.reach + 0.6)) {
        return holdPrompt(dt, 'can', 'Take Jerry Can', 0.5, holding, () => {
          canTaken = true
          cart.can.visible = false
          addItem('jerrycan')
          deps.selectTool?.('jerrycan')
          sfx.pickup()
          hud.toast('Got a jerry can! Pour it into the fuel cap (door side).', 'good')
        })
      }
      return null
    },
  }
}
