// Diners and mechanic garages at runtime (the props are stopprops.js; GAME_DESIGN.md
// sections 8 and 9: everything for Cash):
//   diner    walk up to the counter and press E: the menu opens. Eat here (hunger now,
//            a few minutes of the clock pass) or buy food to go (into the bag).
//   garage   press E at the SERVICE window: repair the engine, replace tyres, fix the
//            cage, priced per point / per tyre (CONDITION.garage). The bus has to be on
//            the garage's lot (within serviceReach m of it).
// Also, anywhere on the road: with the Welder selected, hold E at the cage inside the
// bus to weld it back to 100 (the tutorial taught it). update() returns the HUD prompt.
import { Vector3 } from 'three'
import { CONDITION, DINER_MENU, HAZARDS, HEALTH, HUNGER, SHOP_ITEMS, WORKSHOP } from '../config.js'
import { addItem, itemCount, spend } from '../economy.js'
import { origin } from '../origin.js'
import { clock } from '../clock.js'
import { stationLocal, stationRoute } from './routepath.js'
import { CAGE_WELD } from './ridebus.js'
import { liveStops } from './stopprops.js'
import { bounty } from './bounty.js'
import { upgradeRows } from './upgrades.js'

const O = WORKSHOP.origin
const G = CONDITION.garage
const TOGO_ICON = { sandwich: '🥪', chips: '🍟', soda: '🥤', water: '💧', chocolate: '🍫' }
const TYRE_NAMES = ['Front left tyre', 'Front right tyre', 'Rear left tyre', 'Rear right tyre']

export function createStops({ trip, hud, sfx, hunger, menu, tutorialActive, onPolice, policeWaiting }) {
  const L = { a: 0, c: 0 }
  const P = { x: 0, z: 0 }
  const v = new Vector3()
  let weldHeld = 0
  let weldLatch = false

  const money = (n) => `$${n.toFixed(2)}`

  function dinerMenu() {
    const full = hunger.value >= HUNGER.fullAt
    return {
      title: 'ROADSIDE DINER',
      icon: '🍔',
      sections: [
        {
          title: 'EAT HERE',
          rows: DINER_MENU.eat.map((m) => ({
            icon: m.icon,
            name: m.name,
            desc: `+${m.hunger} hunger · takes ${m.minutes} min`,
            note: full ? "You're full" : undefined,
            price: m.price,
            disabled: full,
            act: () => {
              if (!spend(m.price)) return
              hunger.set(hunger.value + m.hunger)
              clock.advance(m.minutes / 60)
              sfx.eat()
              hud.toast(`${m.name}: +${m.hunger} hunger (-${money(m.price)})`, 'good')
            },
          })),
        },
        {
          title: 'TO GO',
          rows: DINER_MENU.togo.map((id) => ({
            icon: TOGO_ICON[id] ?? '🛍',
            name: SHOP_ITEMS[id].name,
            desc: `Goes in your bag · you have ${itemCount(id)}`,
            price: SHOP_ITEMS[id].price,
            act: () => {
              if (!spend(SHOP_ITEMS[id].price)) return
              addItem(id)
              sfx.buy()
            },
          })),
        },
      ],
      footer: 'Cash only.',
    }
  }

  // The police desk: the prisoners' Criminal Reports and first aid.
  function policeMenu(st) {
    const n = policeWaiting?.(st) ?? 0
    return {
      title: 'POLICE STATION',
      icon: '🚓',
      sections: [
        {
          title: 'PRISONER TRANSFER',
          rows: [{ icon: '📋', name: 'Criminal Reports', desc: n ? n + ' prisoner' + (n > 1 ? 's' : '') + ' waiting' : 'Nobody waiting here', price: 0, label: 'OPEN', disabled: !n, act: () => { menu.close(); onPolice?.(st) } }],
        },
        {
          title: 'BANDIT BOUNTIES',
          rows: [{ icon: '💰', name: 'Collect bounties', desc: bounty.camps ? bounty.camps + (bounty.camps > 1 ? ' camps' : ' camp') + ' cleared: $' + bounty.owed + ' owed' : 'Clear a bandit camp or village first', price: 0, label: bounty.owed ? 'COLLECT' : 'NONE', disabled: !bounty.owed, act: () => { const cash = bounty.collect(); sfx.buy(); hud.toast('Bounty paid: $' + cash + '. Thanks for cleaning up the road.', 'good') } }],
        },
        {
          title: 'BUS UPGRADES (KEPT FOR GOOD)',
          rows: upgradeRows('police', { sfx, hud }),
        },
        {
          title: 'FIRST AID',
          rows: ['bandage', 'medkit'].map((id) => ({
            icon: id === 'bandage' ? '🩹' : '🧰',
            name: SHOP_ITEMS[id].name,
            desc: '+' + HEALTH.heal[id] + ' health · you have ' + itemCount(id),
            price: SHOP_ITEMS[id].price,
            act: () => {
              if (!spend(SHOP_ITEMS[id].price)) return
              addItem(id)
              sfx.buy()
            },
          })),
        },
      ],
      footer: 'Cash only. Restraints are chosen on each Criminal Report. More bus upgrades at the mechanic.',
    }
  }

  // Is the bus on (near) this garage's lot?
  function busAtGarage(st) {
    stationRoute(st, 0, -st.layout.back / 2, P)
    const b = trip.busRoute
    return Math.hypot(b.x - P.x, b.z - P.z) < G.serviceReach
  }
  function garageMenu(st) {
    const here = busAtGarage(st)
    const c = trip.condition
    const away = here ? undefined : 'Bring the bus onto the garage lot first'
    const enginePrice = Math.ceil((100 - c.engine) * G.enginePerPoint)
    const cagePrice = Math.ceil((100 - c.cage) * G.cagePerPoint)
    const worn = c.tyres.map((t, i) => (t < 95 ? i : -1)).filter((i) => i >= 0)
    const rows = [
      {
        icon: '⚙',
        name: `Engine · ${Math.round(c.engine)}%`,
        desc: c.engine >= 99.5 ? 'Running sweet' : 'Repair to 100%',
        note: away,
        price: enginePrice,
        disabled: !here || c.engine >= 99.5,
        label: c.engine >= 99.5 ? 'OK' : undefined,
        act: () => {
          if (!spend(enginePrice)) return
          trip.fix('engine')
          sfx.fit()
          hud.toast('Engine repaired!', 'good')
        },
      },
      ...c.tyres.map((t, i) => ({
        icon: '◎',
        name: `${TYRE_NAMES[i]} · ${Math.round(t)}%`,
        desc: t >= 95 ? 'Good tread' : 'Fit a new tyre',
        note: away,
        price: G.tyre,
        disabled: !here || t >= 95,
        label: t >= 95 ? 'OK' : undefined,
        act: () => {
          if (!spend(G.tyre)) return
          trip.fix(i)
          sfx.fit()
        },
      })),
    ]
    if (worn.length > 1) {
      rows.push({
        icon: '◎',
        name: `All ${worn.length} worn tyres`,
        desc: 'Fit new ones all round',
        note: away,
        price: G.tyre * worn.length,
        disabled: !here,
        act: () => {
          if (!spend(G.tyre * worn.length)) return
          for (const i of worn) trip.fix(i)
          sfx.fit()
          hud.toast('New tyres fitted!', 'good')
        },
      })
    }
    rows.push({
      icon: '⛓',
      name: `Cage · ${Math.round(c.cage)}%`,
      desc: c.cage >= 99.5 ? 'Solid' : 'Weld it back to 100%',
      note: away,
      price: cagePrice,
      disabled: !here || c.cage >= 99.5,
      label: c.cage >= 99.5 ? 'OK' : undefined,
      act: () => {
        if (!spend(cagePrice)) return
        trip.fix('cage')
        sfx.fit()
        hud.toast('Cage welded!', 'good')
      },
    })
    rows.push({
      icon: '🛞',
      name: 'Spare tyre',
      desc: 'Carried in the bus for flats · ' + trip.spares + ' aboard',
      price: HAZARDS.spareTyre,
      act: () => {
        if (!spend(HAZARDS.spareTyre)) return
        trip.spares = trip.spares + 1
        sfx.buy()
      },
    })
    return {
      title: 'MECHANIC',
      icon: '🔧',
      sections: [{ title: 'REPAIRS', rows }, { title: 'BUS UPGRADES (KEPT FOR GOOD)', rows: upgradeRows('garage', { sfx, hud }) }],
      footer: 'Cash only. Tip: your Welder fixes the cage for free; with a spare and the Wrench you can change a flat yourself.',
    }
  }

  return {
    // ctx: { pos (feet, scene), heldId, pressing, free (on foot) }
    update(dt, { pos, heldId, pressing, free }) {
      if (!free || !trip.onRoad) {
        weldHeld = 0
        return null
      }
      // Weld the cage yourself (after the tutorial, which runs its own weld).
      if (trip.aboard && heldId === 'welder' && trip.condition.cage < 99.5 && !tutorialActive()) {
        trip.toWorld([CAGE_WELD.stand.x, 0, CAGE_WELD.stand.z], v)
        if (Math.hypot(v.x - pos.x, v.z - pos.z) < 1.8) {
          if (!pressing) {
            weldHeld = 0
            weldLatch = false
          } else if (!weldLatch) {
            weldHeld += dt
            if (Math.random() < 0.3) sfx.ratchet()
            if (weldHeld >= CONDITION.weldHold) {
              weldHeld = 0
              weldLatch = true
              trip.fix('cage')
              sfx.fixed()
              hud.toast('Cage welded back to 100%!', 'good')
              return null
            }
          }
          return { text: `Weld Cage (${Math.round(trip.condition.cage)}%)`, progress: weldHeld / CONDITION.weldHold }
        }
      }
      // Diner counter / garage service window.
      const rx = pos.x + origin.x - O.x
      const rz = pos.z + origin.z - O.z
      for (const e of liveStops) {
        stationLocal(e.st, rx, rz, L)
        if (e.kind === 'diner') {
          const C = e.st.layout.counter
          if (Math.abs(L.a) < e.reach && L.c > C.c && L.c < C.c + 3.2) {
            return { text: 'Order Food (menu)', progress: null, action: () => menu.open(dinerMenu) }
          }
        } else {
          const A = e.anchor.position
          if (Math.hypot(L.a - A.z, L.c - A.x) < e.reach) {
            if (e.kind === 'police') return { text: 'Police Desk', progress: null, action: () => menu.open(() => policeMenu(e.st)) }
            return { text: 'Talk to the Mechanic', progress: null, action: () => menu.open(() => garageMenu(e.st)) }
          }
        }
      }
      return null
    },
  }
}
