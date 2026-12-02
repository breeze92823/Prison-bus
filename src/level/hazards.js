// Road hazards at runtime (GAME_DESIGN.md section 7; HAZARDS in config.js; the props are
// hazardprops.js, placed by routepath.js HAZARD_LIST):
//   spikes     a wheel rolling over a strip goes flat (trip.puncture). On foot, hold E at
//              a strip to drag it off the road.
//   flats      on foot at a flat wheel, with the Wrench selected and a spare in the bus,
//              hold E to change it (the depot taught it).
//   roadblock  a tree trunk across the road and bandits in front: the bus stops short of
//              it (trip.setHazardBlock). Stop and the bandits' terms come up (menu.js):
//              pay the toll (they roll the trunk aside and step off the road), or fight:
//              they come at you on foot (combat.damage); knock them all down (F / click /
//              HIT; each drops some Cash and flees) and chop the trunk at both glowing marks
//              with the Axe. Ramming needs the ram bar (an upgrade, not yet). Walking up to
//              them without paying starts the fight too.
//   thieves    a bus left parked in the open (not on a stop's lot) while you are more than
//              HAZARDS.thief.away m off may be robbed: fuel siphoned or a tyre taken (twice
//              as likely at night); you hear about it when you are back.
//   snitch     a Snitch aboard warns of a hazard HAZARDS.snitchWarn m ahead.
//   camps      each hazard belongs to the nearest bandit camp within CAMPS.territory (h.camp):
//              clearing the camp clears them (clearTerritory); while it stands its
//              roadblocks ask CAMPS.spread more toll per in-game day of the trip.
// update() returns the HUD prompt; swing() is tried before the prisoners' fight (combat.js).
import { Vector3 } from 'three'
import { ATTACKS, CAMPS, HAZARDS, WORKSHOP } from '../config.js'
import { addCash, economy, spend } from '../economy.js'
import { origin } from '../origin.js'
import { clock } from '../clock.js'
import { BUS } from '../lobby/bus.js'
import { HAZARD_LIST, crossOffset, groundY, lotDrivable } from './routepath.js'
import { dangerAt } from './areas.js'
import { CUTS, hazardState, liveHazards } from './hazardprops.js'
import { campState } from './campprops.js'
import { hasUpgrade, upgrade } from './upgrades.js'
import { run } from './runstats.js'
import { weaponPower } from '../perks.js'
import { enemyScale } from '../runsetup.js'

const H = HAZARDS
const B = H.bandit
const O = WORKSHOP.origin
const W = BUS.wheel
// Wheels in the bus frame, in CONDITION order: front left (+X, the driver's side), front right, rear left, rear right.
const WHEELS = [[W.x, W.front], [-W.x, W.front], [W.x, W.rear], [-W.x, W.rear]]
const WHEEL_NAMES = ['front left', 'front right', 'rear left', 'rear right']
const FOOD = ['water', 'soda', 'chips', 'chocolate', 'sandwich', 'bandage', 'medkit', 'jerrycan']

export function createHazards({ trip, hud, sfx, menu, combat, prisoners, crew }) {
  let termsFor = -1 // the roadblock whose terms menu was last opened
  const prevWheel = WHEELS.map(() => ({ x: 0, z: 0, ok: false }))
  const warned = new Set()
  let thiefT = 0
  let robbed = { gal: 0, tyres: [] } // what thieves took while you were away
  let swingCool = 0
  let holdT = 0
  let holdKey = ''
  let latch = false
  const v = new Vector3()
  const fwd = new Vector3()
  const you = { x: 0, z: 0 }

  const stateOf = (h) => {
    if (!hazardState.has(h.index)) hazardState.set(h.index, { removed: false, offered: false, paid: false, hostile: false, defeated: false, cuts: [false, false], cleared: false, roll: null, bandits: null })
    return hazardState.get(h.index)
  }
  // The bandits' state, from their spots in front of the trunk.
  function banditsOf(e) {
    const s = stateOf(e.h)
    if (!s.bandits) {
      s.bandits = e.bandits.map((b) => {
        const p = e.across(b.home.u, b.home.dz)
        return { x: p.x, z: e.h.z + p.z, hp: B.hp * (e.h.danger ?? 1) * enemyScale(), mode: 'idle', hitT: 0, downT: 0, walk: 0, face: Math.PI, home: b.home }
      })
      for (const j of s.downs?.keys() ?? []) if (s.bandits[j]) s.bandits[j].mode = 'gone' // dealt with before we got here
    }
    return s.bandits
  }

  function hold(dt, key, text, secs, pressing, act) {
    if (key !== holdKey) {
      holdKey = key
      holdT = 0
      latch = pressing
    }
    if (!pressing) latch = false
    if (pressing && !latch) {
      holdT += dt
      if (holdT >= secs) {
        holdT = 0
        latch = true
        act()
        return null
      }
    } else holdT = Math.max(0, holdT - dt * 3)
    return { text, progress: holdT / secs }
  }

  // The toll, up CAMPS.spread per in-game day of the trip while the roadblock's camp stands.
  const boostOf = (h) => (h.camp >= 0 && !campState.get(h.camp)?.cleared ? Math.min(CAMPS.spreadMax, CAMPS.spread * Math.max(0, clock.day - 1)) : 0)
  const tollOf = (h) => Math.round((h.toll * (1 + boostOf(h))) / 10) * 10

  // The trunk rolls aside. how: 'paid' | 'ram' (the bandits keep out of it) | 'chop'.
  function open(s, how) {
    if (s.cleared) return false
    if (how !== 'chop') s.paid = true
    s.cleared = true
    s.roll = { t: 0 }
    return true
  }
  const blockMenuDone = (h) => termsFor === h.index && menu.isOpen && menu.close()
  function down(b, mine) {
    if (b.mode === 'down' || b.mode === 'gone') return
    b.hp = 0
    b.mode = 'down'
    b.downT = 3.5
    b.theirs = !mine // a teammate's: their Cash
  }

  // --- The team's roadblocks and strips (crew.js facts): hz:<index>:<what> ----------------
  crew?.on('hz:', (key, v, mine, by) => {
    const [index, what] = key.split(':')
    const h = HAZARD_LIST.find((x) => x.index === Number(index))
    if (!h) return
    const s = stateOf(h)
    if (what === 'x') {
      s.removed = true
      for (const e of liveHazards) if (e.h === h) e.mesh.visible = false
    } else if (what === 'c') {
      if (mine && v === 'paid' && !s.cleared) settle(h)
      else if (open(s, v) && !mine) hud.toast(v === 'paid' ? `${crew.nameOf(by)} paid the bandits' toll. The road is opening.` : 'Your team cleared the roadblock.', 'good')
      blockMenuDone(h)
    } else if (what === 'h') {
      if (!s.paid && !s.cleared) s.hostile = true
    } else if (what.startsWith('cut')) {
      s.cuts[Number(what.slice(3))] = true
      if (s.cuts[0] && s.cuts[1]) open(s, 'chop')
    } else if (what.startsWith('b')) {
      const j = Number(what.slice(1))
      ;(s.downs ??= new Map()).set(j, mine)
      if (s.bandits?.[j] && !mine) down(s.bandits[j], false)
    }
  })

  // --- The roadblock's terms ---
  function goHostile(e, why) {
    const s = stateOf(e.h)
    if (s.hostile || s.paid || s.cleared) return
    s.hostile = true
    crew?.world(`hz:${e.h.index}:h`)
    sfx.growl()
    hud.toast(why ?? 'The bandits are coming for you! Fight back (F / click / HIT).', 'bad')
  }
  // Charges the toll and opens the road.
  function settle(h) {
    const toll = tollOf(h)
    if (!spend(toll)) return false
    run.tolls += toll
    open(stateOf(h), 'paid')
    sfx.buy()
    hud.toast(`Paid the toll ($${toll}). They roll the trunk off the road.`, 'good')
    return true
  }
  function pay(e) {
    // In a team, claim it first: two paying at once charges only the first.
    if (economy.cash >= tollOf(e.h) && crew?.claim(`hz:${e.h.index}:c`, 'paid')) return true
    return settle(e.h)
  }
  // Ramming (the Ram Bar upgrade): the trunk knocked off the road, the bandits diving clear
  // (they keep out of it), the engine pays (less with Armor Plating).
  const ramDamage = () => Math.round(upgrade('ram').engine * (hasUpgrade('armor') ? upgrade('armor').k : 1))
  function ram(e) {
    const s = stateOf(e.h)
    if (!open(s, 'ram')) return
    crew?.world(`hz:${e.h.index}:c`, 'ram')
    trip.fix('engine', Math.max(0, trip.condition.engine - ramDamage()))
    sfx.bump(1)
    sfx.punch(1.3)
    hud.toast(`CRUNCH! The Ram Bar knocks the trunk aside (engine -${ramDamage()}%). The bandits dive for the ditch.`, 'bad')
  }
  function terms(e) {
    const s = stateOf(e.h)
    termsFor = e.h.index
    menu.open(() => ({
      title: 'BANDIT ROADBLOCK',
      icon: '🪓',
      sections: [
        {
          title: '"NOBODY PASSES WITHOUT PAYING."',
          rows: [
            { icon: '💵', name: `Pay the toll`, desc: 'They roll the trunk aside and let you through', note: boostOf(e.h) ? `Up ${Math.round(boostOf(e.h) * 100)}%: their camp nearby is growing` : undefined, price: tollOf(e.h), disabled: s.paid || s.cleared, act: () => pay(e) && menu.close() },
            { icon: '👊', name: 'Fight them', desc: `${e.h.bandits} bandits. Then chop the trunk with your Axe`, price: 0, label: 'FIGHT', disabled: s.hostile || s.cleared, act: () => { menu.close(); goHostile(e, 'Get out and fight! Then chop the trunk at both marks with the Axe.') } },
            { icon: '🚌', name: 'Ram through', desc: `Knock the trunk aside: engine -${ramDamage()}%`, note: hasUpgrade('ram') ? undefined : 'Needs the Ram Bar (a bus upgrade)', price: 0, label: 'RAM', disabled: !hasUpgrade('ram') || s.cleared || !trip.seated || trip.following, act: () => { menu.close(); ram(e) } },
            { icon: '↩', name: 'Not now', desc: 'Think it over', price: 0, label: 'BACK', act: () => menu.close() },
          ],
        },
      ],
      footer: 'Cash only. Bandits pick on stopped buses, and on you on foot.',
    }))
  }

  // Bandit bodies follow their state (prop space: x = route x, z = route z - the trunk's z).
  function poseBandits(e, dt, time) {
    const bs = banditsOf(e)
    e.bandits.forEach((b, i) => {
      const s = bs[i]
      const m = b.model
      m.visible = s.mode !== 'gone'
      if (!m.visible) return
      m.position.set(s.x, groundY(s.x, s.z) - e.baseY, s.z - e.h.z)
      if (s.mode === 'down') {
        m.rotation.set(-Math.PI / 2, s.face, 0, 'YXZ')
        m.position.y += 0.25
        return
      }
      m.rotation.set(0, s.face, 0)
      const sw = Math.sin(s.walk) * 0.6
      m.userData.legs[0].rotation.x = sw
      m.userData.legs[1].rotation.x = -sw
      m.userData.arms[0].rotation.x = s.mode === 'idle' || s.mode === 'paid' ? Math.sin(time * 2 + i) * 0.15 : -sw * 0.6
      m.userData.arms[1].rotation.x = s.hitT > B.hitEvery - 0.25 ? -1.4 : sw * 0.6
    })
  }
  function stepToward(s, tx, tz, dt, stop) {
    const dx = tx - s.x
    const dz = tz - s.z
    const d = Math.hypot(dx, dz)
    s.face = Math.atan2(dx, dz)
    if (d <= stop) return d
    const k = Math.min(d - stop, B.speed * dt) / d
    s.x += dx * k
    s.z += dz * k
    s.walk += B.speed * dt * 3
    return d
  }

  return {
    // Your swing (main.js tries this before the prisoners): true if it hit a bandit.
    swing(camera, heldId) {
      if (swingCool > 0) return false
      camera.getWorldDirection(fwd)
      let best = null
      let bestD = ATTACKS.player.reach
      for (const e of liveHazards) {
        if (e.kind !== 'roadblock') continue
        const st = stateOf(e.h)
        if (st.paid) continue
        banditsOf(e).forEach((s) => {
          if (s.mode === 'down' || s.mode === 'gone') return
          const sx = O.x + s.x - origin.x - camera.position.x
          const sz = O.z + s.z - origin.z - camera.position.z
          const d = Math.hypot(sx, sz)
          if (d > bestD) return
          const ang = d < 0.5 ? 0 : Math.acos(Math.max(-1, Math.min(1, (sx * fwd.x + sz * fwd.z) / (d * Math.hypot(fwd.x, fwd.z) || 1))))
          if (ang > ATTACKS.player.cone) return
          bestD = d
          best = { e, s }
        })
      }
      if (!best) return false
      swingCool = ATTACKS.player.every
      const armed = heldId && !FOOD.includes(heldId)
      if (best.s.mode === 'down') return false
      best.s.hp -= armed ? ATTACKS.player.weapon * weaponPower(heldId) : ATTACKS.player.fists
      best.s.hitT = Math.max(best.s.hitT, 0.5)
      sfx.punch(armed ? 1.2 : 0.8)
      goHostile(best.e)
      if (best.s.hp <= 0) {
        down(best.s, true)
        crew?.world(`hz:${best.e.h.index}:b${banditsOf(best.e).indexOf(best.s)}`)
      }
      return true
    },
    // A bandit camp was cleared: its roadblocks (bandits fled, trunk gone) and spike strips go.
    // Returns how many were still there.
    clearTerritory(camp) {
      let n = 0
      for (const h of HAZARD_LIST) {
        if (h.camp !== camp || h.kind === 'rocks') continue
        const s = stateOf(h)
        if (s.cleared || s.removed) continue
        n++
        if (h.kind === 'spikes') {
          s.removed = true
          for (const e of liveHazards) if (e.h === h) e.mesh.visible = false
        } else {
          s.cleared = true
          s.fled = true
        }
      }
      return n
    },
    // A new trip: every hazard back as it was.
    reset() {
      hazardState.clear()
      warned.clear()
      robbed = { gal: 0, tyres: [] }
      thiefT = 0
      for (const w of prevWheel) w.ok = false
      trip.setHazardBlock(null)
      for (const e of liveHazards) {
        if (e.kind === 'spikes') e.mesh.visible = true
        else {
          e.mid.visible = true
          e.midCollider.setEnabled(true)
          for (const r of e.rings) r.visible = false
        }
      }
    },
    // Per frame. pos = feet (scene), heldId, pressing (E held), free (on foot), time.
    update(dt, { pos, heldId, pressing, free, time }) {
      swingCool = Math.max(0, swingCool - dt)
      if (!trip.onRoad) {
        trip.setHazardBlock(null)
        return null
      }
      const bus = trip.pose
      you.x = pos.x + origin.x - O.x
      you.z = pos.z + origin.z - O.z
      const aboard = trip.aboard || trip.pinned

      // --- Wheels over spike strips ---
      const sh = Math.sin(bus.h)
      const ch = Math.cos(bus.h)
      WHEELS.forEach(([lx, lz], i) => {
        const wx = bus.x + sh * lz + ch * lx
        const wz = bus.z + ch * lz - sh * lx
        const pw = prevWheel[i]
        if (pw.ok) {
          for (const h of HAZARD_LIST) {
            if (h.kind !== 'spikes' || Math.abs(h.z - wz) > 40 || stateOf(h).removed) continue
            if ((pw.z - h.z) * (wz - h.z) > 0) continue // did not cross it
            const u = crossOffset(wx, wz)
            if (u < h.u0 - 0.3 || u > h.u1 + 0.3) continue
            const hit = trip.puncture(i)
            if (hit === 'flat') {
              sfx.bump(0.6)
              sfx.stall?.()
              hud.toast(`POP! Spikes! The ${WHEEL_NAMES[i]} tyre is flat.`, 'bad')
            } else if (hit === 'runflat') {
              sfx.bump(0.4)
              hud.toast(`Spikes! The ${WHEEL_NAMES[i]} run-flat tyre held (${upgrade('runflat').tyre}%).`)
            }
          }
        }
        pw.x = wx
        pw.z = wz
        pw.ok = true
      })

      // --- The nearest roadblock ahead stops the bus ---
      let block = null
      for (const h of HAZARD_LIST) {
        if (h.kind !== 'roadblock' || h.z < bus.z - 6 || stateOf(h).cleared) continue
        block = h
        break
      }
      trip.setHazardBlock(block ? block.z - 16 : null) // far enough back to see the trunk and the bandits over the hood
      if (block && !stateOf(block).offered && Math.abs(trip.speed) < 0.5 && block.z - trip.noseZ < 90 && block.z - trip.noseZ > 0) {
        const e = [...liveHazards].find((x) => x.h === block)
        if (e) {
          stateOf(block).offered = true
          terms(e)
        }
      }

      // --- Snitch: a warning of what is ahead ---
      const snitch = prisoners.roster.find((x) => x.p.trait === 'snitch')
      const radio = hasUpgrade('cb')
      if ((snitch || radio) && trip.pinned) {
        for (const h of HAZARD_LIST) {
          const ahead = h.z - bus.z
          if (ahead < 0 || ahead > (radio ? Math.max(upgrade('cb').warn, H.snitchWarn) : H.snitchWarn) || warned.has(h.index) || stateOf(h).cleared || stateOf(h).removed) continue
          warned.add(h.index)
          // The Snitch (a prisoner) or the CB radio (an upgrade) calls it.
          const lane = h.full ? 'Right across.' : h.u0 < 0 ? 'Right lane.' : 'Left lane.'
          if (h.kind === 'rocks') {
            const keep = h.lane < 0 ? 'left' : 'right'
            hud.toast(snitch ? `🗣 ${snitch.p.name.split(' ')[0]}: "Rockslide ahead, boss! Keep to the ${keep} lane."` : `📻 CB radio: "Rockslide ahead, the ${h.lane < 0 ? 'right' : 'left'} lane is blocked. Over."`)
          } else if (snitch) {
            const first = snitch.p.name.split(' ')[0]
            hud.toast(h.kind === 'spikes' ? `🗣 ${first}: "Spikes on the road ahead, boss! ${lane}"` : `🗣 ${first}: "Bandits up ahead, they've blocked the road!"`)
          } else hud.toast(h.kind === 'spikes' ? `📻 CB radio: "Spike strip on the road ahead. ${lane} Over."` : '📻 CB radio: "Bandit roadblock ahead, a tree across the road. Over."')
        }
      }

      // --- Roadblocks: bandits, the trunk rolling away ---
      let prompt = null
      let fighting = false
      for (const e of liveHazards) {
        if (e.kind !== 'roadblock') continue
        const s = stateOf(e.h)
        if (s.hostile && !s.defeated) fighting = true
        const bs = banditsOf(e)
        if (s.fled) for (const b of bs) b.mode = 'gone'
        if (s.roll) {
          s.roll.t = Math.min(1, s.roll.t + dt / 1.4)
          const k = s.roll.t * s.roll.t * (3 - 2 * s.roll.t)
          const p = e.across(0, 0)
          e.mid.position.set(p.x + k * 13, p.y + 0.8 + Math.sin(s.roll.t * Math.PI) * 0.7, p.z + k * 3)
          e.mid.rotation.z = -k * 6
          if (s.roll.t >= 1) {
            e.mid.visible = false
            s.roll = null
          }
          e.midCollider.setEnabled(false)
        } else if (s.cleared && e.mid.visible) {
          e.mid.visible = false
          e.midCollider.setEnabled(false)
        }
        for (const r of e.rings) r.visible = s.defeated && !s.cleared
        e.rings.forEach((r, i) => (r.visible = r.visible && !s.cuts[i]))
        for (const r of e.rings) r.material.opacity = 0.3 + 0.25 * Math.sin(time * 4)
        for (const b of bs) {
          b.hitT = Math.max(0, b.hitT - dt)
          if (b.mode === 'down') {
            if ((b.downT -= dt) <= 0) {
              b.mode = 'gone'
              if (b.theirs) continue
              const cash = Math.round(B.loot[0] + Math.random() * (B.loot[1] - B.loot[0]))
              addCash(cash)
              hud.toast(`A bandit ran off, dropping $${cash}.`, 'good')
            }
            continue
          }
          if (b.mode === 'gone') continue
          const dYou = Math.hypot(you.x - b.x, you.z - b.z)
          if (s.paid) {
            // Step off the road and stay there.
            const p = e.across(-9.5 - bs.indexOf(b) * 1.6, -4)
            b.mode = 'paid'
            stepToward(b, p.x, e.h.z + p.z, dt, 0.2)
            continue
          }
          if (!s.hostile && free && !aboard && dYou < B.aggro) goHostile(e, '"Hey! Nobody walks past without paying!" The bandits attack!')
          if (s.hostile && free && !aboard && dYou < 45) {
            const d = stepToward(b, you.x, you.z, dt, 1.0)
            if (d < B.reach && b.hitT <= 0) {
              b.hitT = B.hitEvery
              combat.damage(Math.round(B.damage * (e.h.danger ?? 1) * enemyScale()))
              sfx.punch(0.9)
            }
          } else {
            const p = e.across(b.home.u, b.home.dz)
            if (stepToward(b, p.x, e.h.z + p.z, dt, 0.3) <= 0.3) b.face = Math.PI // back in place, facing the oncoming bus
          }
        }
        if (s.hostile && !s.defeated && bs.every((b) => b.mode === 'gone')) {
          s.defeated = true
          run.fought++
          sfx.fixed()
          hud.toast('The bandits are gone! Chop the trunk at both glowing marks with your Axe.', 'good')
        }
        poseBandits(e, dt, time)
        if (prompt || !free || aboard) continue
        // On foot at the trunk: talk to them, or (beaten) chop it.
        const near = Math.hypot(you.x - (e.across(0, 0).x), you.z - e.h.z)
        if (!s.hostile && !s.cleared && near < 12) {
          prompt = { text: 'Talk to the Bandits', progress: null, action: () => terms(e) }
        } else if (s.defeated && !s.cleared) {
          for (let i = 0; i < 2; i++) {
            if (s.cuts[i]) continue
            const p = e.across(CUTS[i], 0)
            if (Math.hypot(you.x - p.x, you.z - (e.h.z + p.z)) > 3) continue
            if (heldId !== 'axe') {
              if (!hasUpgrade('winch')) prompt = { text: 'Select the Axe (hotbar) to chop the trunk', progress: null }
              break
            }
            prompt = hold(dt, `cut:${e.h.index}:${i}`, 'Chop Trunk', H.cutHold, pressing, () => {
              s.cuts[i] = true
              crew?.world(`hz:${e.h.index}:cut${i}`)
              sfx.fit()
              if (s.cuts[0] && s.cuts[1]) {
                open(s, 'chop')
                hud.toast('Trunk cleared! The road is open.', 'good')
              }
            })
            break
          }
          if (!prompt && hasUpgrade('winch') && near < 12) {
            prompt = hold(dt, `winch:${e.h.index}`, 'Winch the Trunk Away', upgrade('winch').hold, pressing, () => {
              s.cuts = [true, true]
              open(s, 'chop')
              crew?.world(`hz:${e.h.index}:c`, 'chop')
              sfx.fit()
              hud.toast('Winched it clear! The road is open.', 'good')
            })
          }
        }
      }
      // Bandits on you: show the touch HIT button (combat.js runs first and sets it for loose prisoners only).
      if (fighting && free && !aboard) document.body.classList.add('combat')
      if (prompt) return prompt

      // --- Thieves at a bus parked in the open ---
      const busStill = Math.abs(trip.speed) < 0.4
      const away = Math.hypot(you.x - bus.x, you.z - bus.z)
      if (!trip.following && !aboard && busStill && away > H.thief.away && !lotDrivable(bus.x, bus.z)) {
        thiefT += dt
        if (thiefT >= H.thief.every) {
          thiefT = 0
          if (Math.random() < H.thief.chance * dangerAt(bus.z) * (clock.night > 0.5 ? 2 : 1)) {
            if (!trip.fuel.unlimited && trip.fuel.gallons > 3 && Math.random() < 0.6) {
              const lost = trip.fuel.gallons * H.thief.siphon
              trip.fuel.set(trip.fuel.gallons - lost)
              robbed.gal += lost
            } else {
              const good = [0, 1, 2, 3].filter((i) => trip.condition.tyres[i] > 0)
              if (good.length) {
                const i = good[Math.floor(Math.random() * good.length)]
                trip.puncture(i, true)
                robbed.tyres.push(WHEEL_NAMES[i])
              }
            }
          }
        }
      } else thiefT = 0
      if ((robbed.gal || robbed.tyres.length) && away < 15) {
        const took = []
        if (robbed.gal) took.push(`siphoned ${robbed.gal.toFixed(1)} gal of fuel`)
        if (robbed.tyres.length) took.push(`took the ${robbed.tyres.join(' and ')} tyre${robbed.tyres.length > 1 ? 's' : ''}`)
        hud.toast(`Thieves got to the bus while you were away: they ${took.join(' and ')}!`, 'bad')
        sfx.error()
        robbed = { gal: 0, tyres: [] }
      }
      if (!free || aboard) {
        holdKey = ''
        return null
      }

      // --- On foot: drag a spike strip off the road ---
      for (const h of HAZARD_LIST) {
        if (h.kind !== 'spikes' || Math.abs(h.z - you.z) > 3 || stateOf(h).removed) continue
        const u = crossOffset(you.x, you.z)
        if (u < h.u0 - 1.6 || u > h.u1 + 1.6) continue
        return hold(dt, `drag:${h.index}`, 'Drag the Spike Strip away', H.dragHold, pressing, () => {
          stateOf(h).removed = true
          crew?.world(`hz:${h.index}:x`)
          for (const e of liveHazards) if (e.h === h) e.mesh.visible = false
          sfx.pickup()
        })
      }
      // --- On foot at a flat wheel: change it ---
      for (let i = 0; i < 4; i++) {
        if (trip.condition.tyres[i] > 0) continue
        trip.toWorld([WHEELS[i][0], 0.85, WHEELS[i][1]], v)
        if (Math.hypot(v.x - pos.x, v.z - pos.z) > 2.6) continue
        if (trip.spares <= 0) return { text: 'No spare tyre (garages sell them)', progress: null }
        if (heldId !== 'wrench') return { text: 'Select the Wrench to change this tyre', progress: null }
        return hold(dt, `tyre:${i}`, `Change the ${WHEEL_NAMES[i]} tyre (${trip.spares} spare)`, H.changeHold, pressing, () => {
          trip.spares = trip.spares - 1
          trip.fix(i)
          sfx.fit()
          hud.toast(`New ${WHEEL_NAMES[i]} tyre on. ${trip.spares} spare left.`, 'good')
        })
      }
      holdKey = ''
      return null
    },
  }
}
