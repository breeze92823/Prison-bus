// Fuel stations at runtime (the props are stationprop.js, placed by routepath.js):
//   pumps    hold nothing, walk up to a pump: E takes the nozzle (a hose follows
//            you, up to STATIONS.hose m). At the bus's fuel cap hold E to pump:
//            STATIONS.pumpRate gal/s at that station's price, the pump's display
//            counts SALE and GALLONS, Cash is taken as it flows (never more than you
//            have). E at the pump hangs the nozzle up; walking too far drops it back.
//   can      with a jerry can selected in the hotbar, hold E at the fuel cap to pour
//            it in (FUEL.can.gallons).
//   shop     look at an item on a shelf (within reach) and press E to buy it with
//            Cash: water, energy drinks, chips, chocolate, sandwiches, jerry cans.
//   pedestal "Unlimited Fuel" for the rest of this trip, for Cash (STATIONS.unlimited).
// update() returns the HUD prompt: { text, progress, action? } (action = a press,
// progress = a hold) or null.
import { BoxGeometry, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import { FUEL, STATIONS } from '../config.js'
import { addItem, economy, itemCount, spend, useItem } from '../economy.js'
import { liveStations, nozzleModel } from './stationprop.js'

const ITEM_REACH = 3.4 // m from the eye to a shelf item you can buy
const ITEM_AIM = Math.cos(0.2) // how close to the middle of the view it must be
const PUMP_REACH = 2.4 // m from the front of a pump to take / hang up the nozzle
const PEDESTAL_REACH = 3.2
const CHARGE_EVERY = 0.5 // s of pumping between Cash deductions

export function createStations({ scene, sfx, hud, trip }) {
  const money = (n) => `$${n.toFixed(2)}`
  const v = new Vector3()
  const w = new Vector3()
  const cap = new Vector3()
  const eye = new Vector3()
  const fwd = new Vector3()
  const right = new Vector3()
  const hand = new Vector3()
  const UP = new Vector3(0, 1, 0)

  // The nozzle in hand + its hose (one of each, reused).
  const handNozzle = nozzleModel()
  handNozzle.visible = false
  scene.add(handNozzle)
  const hose = new Mesh(new BoxGeometry(1, 1, 1).translate(0, 0, 0.5), new MeshStandardMaterial({ color: '#15171b', roughness: 0.7 }))
  hose.visible = false
  hose.castShadow = true
  scene.add(hose)

  let held = null // { entry, pump } while the nozzle is out
  let owed = 0 // pumped but not yet taken from Cash
  let sinceCharge = 0
  let pumpHold = false
  let pourHeld = 0
  let target = null // the shop item being looked at
  const ITEM_SCALE = 1.25

  function settle() {
    if (owed > 0) spend(Math.min(owed, economy.cash))
    owed = 0
    sinceCharge = 0
  }
  function hangUp(silent = false) {
    if (!held) return
    settle()
    held.pump.nozzle.visible = true
    held = null
    handNozzle.visible = hose.visible = false
    if (!silent) sfx.click()
  }
  function take(entry, pump) {
    hangUp(true)
    held = { entry, pump }
    pump.nozzle.visible = false
    pump.sale = pump.gallons = 0
    pump.draw(0, 0)
    sfx.pickup()
  }
  function setTarget(it) {
    if (target === it) return
    if (target) target.group.scale.setScalar(ITEM_SCALE)
    target = it
    if (target) target.group.scale.setScalar(ITEM_SCALE * 1.2)
  }
  function buy(it) {
    if (!spend(it.price)) {
      sfx.error()
      hud.toast(`Not enough Cash for the ${it.name} (${money(it.price)})`, 'bad')
      return
    }
    addItem(it.id)
    sfx.buy()
    hud.toast(`Bought: ${it.name} (-${money(it.price)})`, 'good')
  }

  // The hose and the nozzle in the right hand, in front of the camera.
  function drawHeld(camera) {
    camera.getWorldPosition(eye)
    camera.getWorldDirection(fwd)
    right.crossVectors(fwd, UP).normalize()
    hand.copy(eye).addScaledVector(fwd, 0.85).addScaledVector(right, 0.42)
    hand.y -= 0.46
    handNozzle.position.copy(hand)
    handNozzle.quaternion.copy(camera.quaternion)
    handNozzle.rotateY(Math.PI)
    handNozzle.rotateX(-0.25)
    handNozzle.visible = true
    held.pump.hose.getWorldPosition(w)
    hose.position.copy(w)
    hose.lookAt(hand)
    hose.scale.set(0.07, 0.07, w.distanceTo(hand))
    hose.visible = true
  }

  return {
    get holding() {
      return !!held
    },
    // ctx: { pos (feet), camera, heldId, pressing, free (on foot, not seated / in a cutscene), dt }
    update(dt, { pos, camera, heldId, pressing, free }) {
      // Shop goods only drawn up close; the pedestal's can turns.
      camera.getWorldPosition(eye)
      for (const e of liveStations) {
        e.shopMid.getWorldPosition(v)
        e.interior.visible = v.distanceToSquared(eye) < 50 * 50
        e.can.rotation.y += dt * 0.8
      }
      if (held && !liveStations.has(held.entry)) {
        held = null // its chunk unloaded
        handNozzle.visible = hose.visible = false
      }
      if (held) {
        held.pump.hose.getWorldPosition(w)
        if (w.distanceTo(pos) > STATIONS.hose + 1.5 || !free) {
          hangUp(true)
          hud.toast('The hose pulled the nozzle back to the pump.')
        } else drawHeld(camera)
      }
      if (!free || !trip.fuelable) {
        setTarget(null)
        if (pumpHold) settle()
        pumpHold = false
        return null
      }
      trip.capWorld(cap)
      const atCap = Math.hypot(cap.x - pos.x, cap.z - pos.z) < FUEL.capReach && Math.abs(cap.y - pos.y - 1) < 1.8 && !trip.aboard

      // --- Nozzle in hand: pump at the cap, hang up at the pump ---
      if (held) {
        setTarget(null)
        const p = held.pump
        if (atCap) {
          const f = trip.fuel
          if (f.unlimited || f.space <= 0.01) {
            if (pumpHold) settle()
            pumpHold = false
            return { text: f.unlimited ? 'Unlimited Fuel: no need to pump' : 'Tank is full', progress: null }
          }
          if (pressing) {
            const cashLeft = economy.cash - owed
            const dg = Math.min(STATIONS.pumpRate * dt, f.space, cashLeft / p.price)
            if (dg <= 1e-4) {
              if (pumpHold) {
                settle()
                sfx.error()
                hud.toast('Out of Cash!', 'bad')
              }
              pumpHold = false
              return { text: 'Not enough Cash to pump', progress: null }
            }
            pumpHold = true
            f.add(dg)
            p.gallons += dg
            p.sale += dg * p.price
            owed += dg * p.price
            sinceCharge += dt
            if (sinceCharge >= CHARGE_EVERY) settle()
            p.draw(p.sale, p.gallons)
            sfx.pump()
            return { text: `Pumping… ${p.gallons.toFixed(2)} gal · ${money(p.sale)}`, progress: f.frac }
          }
          if (pumpHold) {
            settle()
            pumpHold = false
          }
          return { text: `Pump Fuel (${money(p.price)}/gal)`, progress: f.frac }
        }
        if (pumpHold) settle()
        pumpHold = false
        p.anchor.getWorldPosition(v)
        if (Math.hypot(v.x - pos.x, v.z - pos.z) < PUMP_REACH) return { text: 'Hang Up Nozzle', progress: null, action: () => hangUp() }
        return { text: "Take the nozzle to the bus's fuel cap (door side)", progress: null }
      }

      // --- Jerry can at the cap ---
      if (heldId === 'jerrycan' && atCap && itemCount('jerrycan') > 0) {
        setTarget(null)
        const f = trip.fuel
        if (f.unlimited || f.space < 0.05) {
          pourHeld = 0
          return { text: 'Tank is full', progress: null }
        }
        if (!pressing) {
          pourHeld = 0
          return { text: `Pour Jerry Can (+${FUEL.can.gallons} gal)`, progress: 0 }
        }
        if (pourHeld < 0) return { text: `Pour Jerry Can (+${FUEL.can.gallons} gal)`, progress: 1 }
        pourHeld += dt
        if (Math.random() < 0.5) sfx.pump()
        if (pourHeld >= FUEL.can.pourHold) {
          pourHeld = -1 // one can per press
          if (useItem('jerrycan')) {
            const put = f.add(FUEL.can.gallons)
            sfx.fit()
            hud.toast(`Poured ${put.toFixed(1)} gal into the tank`, 'good')
          }
          return { text: `Pour Jerry Can (+${FUEL.can.gallons} gal)`, progress: 1 }
        }
        return { text: `Pour Jerry Can (+${FUEL.can.gallons} gal)`, progress: pourHeld / FUEL.can.pourHold }
      }
      pourHeld = 0

      // --- Shop: the item nearest the middle of the view, within reach ---
      camera.getWorldDirection(fwd)
      let best = null
      let bestDot = ITEM_AIM
      for (const e of liveStations) {
        if (!e.interior.visible) continue
        for (const it of e.items) {
          it.group.getWorldPosition(v)
          v.y += 0.15
          v.sub(eye)
          const d = v.length()
          if (d > ITEM_REACH || d < 0.2) continue
          const dot = v.dot(fwd) / d
          if (dot > bestDot) {
            bestDot = dot
            best = it
          }
        }
      }
      setTarget(best)
      if (best) return { text: `Buy ${best.name} · ${money(best.price)}`, progress: null, action: () => buy(best) }

      // --- Pumps and the pedestal ---
      for (const e of liveStations) {
        for (const p of e.pumps) {
          p.anchor.getWorldPosition(v)
          if (Math.hypot(v.x - pos.x, v.z - pos.z) < PUMP_REACH && Math.abs(v.y - pos.y) < 2.5) {
            return { text: `Take Nozzle (${money(p.price)}/gal)`, progress: null, action: () => take(e, p) }
          }
        }
        e.pedestal.getWorldPosition(v)
        if (Math.hypot(v.x - pos.x, v.z - pos.z) < PEDESTAL_REACH) {
          if (trip.fuel.unlimited) return { text: 'Unlimited Fuel: active for this trip', progress: null }
          return {
            text: `Unlimited Fuel this trip · $${STATIONS.unlimited}`,
            progress: null,
            action: () => {
              if (!spend(STATIONS.unlimited)) {
                sfx.error()
                hud.toast(`Unlimited Fuel costs $${STATIONS.unlimited}`, 'bad')
                return
              }
              trip.fuel.setUnlimited()
              sfx.fixed()
              hud.toast('Unlimited Fuel for the rest of this trip!', 'good')
            },
          }
        }
      }
      return null
    },
    reset() {
      hangUp(true)
      setTarget(null)
    },
  }
}
