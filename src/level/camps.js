// Bandit camps and villages at runtime (GAME_DESIGN.md section 7 / step 9; CAMPS in
// config.js; the props are campprops.js, placed by routepath.js CAMP_LIST):
//   guards   the bandits stand at their posts. Come within CAMPS.guard m on foot (or hit
//            one, or start searching while they stand) and the whole camp comes for you,
//            chasing you up to CAMPS.leash m from the camp; out of reach they walk back and
//            heal. Each one knocked down (F / click / HIT) drops some Cash and runs off.
//   cleared  all of them gone: the camp's bounty (CAMPS.bounty, more along the route) is
//            owed at any police station desk (bounty.js), and every roadblock and spike
//            strip in its territory is gone for the rest of the trip (hazards.js).
//   loot     crates, barrels, wardrobes, the tent...: hold E to search each once (CAMPS.loot).
// update() returns the HUD prompt; swing() is tried after the roadblock bandits.
import { Vector3 } from 'three'
import { ATTACKS, CAMPS, HAZARDS, SHOP_ITEMS, WORKSHOP } from '../config.js'
import { addCash, addItem } from '../economy.js'
import { origin } from '../origin.js'
import { CAMP_LIST, stationLocal, stationRoute } from './routepath.js'
import { dangerAt } from './areas.js'
import { campState, floorAt, liveCamps } from './campprops.js'
import { bounty } from './bounty.js'
import { run } from './runstats.js'
import { weaponPower } from '../perks.js'
import { enemyScale } from '../runsetup.js'

const B = HAZARDS.bandit
const O = WORKSHOP.origin
const FOOD = ['water', 'soda', 'chips', 'chocolate', 'sandwich', 'bandage', 'medkit', 'jerrycan']
const LOOT_W = CAMPS.loot.reduce((s, l) => s + l.w, 0)

export function createCamps({ trip, hud, sfx, combat, hazards, crew }) {
  let swingCool = 0
  let holdT = 0
  let holdKey = ''
  let latch = false
  const L = { a: 0, c: 0 }
  const P = { x: 0, z: 0 }
  const fwd = new Vector3()

  function stateOf(st) {
    let s = campState.get(st.camp)
    if (!s) {
      const posts = st.layout.posts
      s = {
        alert: false,
        cleared: false,
        looted: new Set(),
        bandits: Array.from({ length: st.bandits }, (_, i) => {
          const p = posts[i % posts.length]
          return { a: p.a, c: p.c, post: p, hp: B.hp * dangerAt(st.z) * enemyScale(), max: B.hp * dangerAt(st.z) * enemyScale(), mode: 'post', hitT: 0, downT: 0, walk: 0, face: Math.PI / 2 }
        }),
      }
      campState.set(st.camp, s)
    }
    return s
  }
  const centre = (st) => ({ a: 0, c: -(st.layout.edge + st.layout.back) / 2 })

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

  function alarm(st, why) {
    const s = stateOf(st)
    if (s.alert || s.cleared) return
    s.alert = true
    sfx.growl()
    hud.toast(why ?? `The ${st.kind === 'camp' ? 'camp' : 'village'} bandits are coming for you! Fight back (F / click / HIT).`, 'bad')
  }

  // All of a camp's bandits gone: the bounty (split in a team) and its territory made safe.
  function checkCleared(st) {
    const s = stateOf(st)
    if (s.cleared || !s.bandits.every((b) => b.mode === 'gone')) return
    s.cleared = true
    s.alert = false
    const shares = crew?.seed ? crew.shares : 1
    const cash = Math.round(st.bounty / shares)
    bounty.add(cash)
    run.camps++
    const n = hazards.clearTerritory(st.camp)
    sfx.fixed()
    hud.toast(`${st.kind === 'camp' ? 'Camp' : 'Village'} cleared! $${cash} bounty${shares > 1 ? ' (your share)' : ''}: collect it at any police station.${n ? ` The road nearby is safer (${n} hazard${n > 1 ? 's' : ''} gone).` : ''}`, 'good')
  }
  function down(b, mine) {
    if (b.mode === 'down' || b.mode === 'gone') return
    b.hp = 0
    b.mode = 'down'
    b.downT = 3.5
    b.theirs = !mine // a teammate's: their Cash
  }

  // --- The team's camps (crew.js facts): cp:<camp>:b<bandit> / l<loot spot> --------------
  crew?.on('cp:', (key, v, mine) => {
    const [camp, what] = key.split(':')
    const st = CAMP_LIST.find((x) => x.camp === Number(camp))
    if (!st) return
    const s = stateOf(st)
    const i = Number(what.slice(1))
    if (what[0] === 'l') {
      const spot = st.layout.loot[i]
      if (!spot) return
      s.looted.add(spot)
      if (mine) open(st, spot)
    } else if (s.bandits[i] && !mine) {
      if ([...liveCamps].some((e) => e.st === st)) down(s.bandits[i], false)
      else {
        s.bandits[i].mode = 'gone' // out of sight
        checkCleared(st)
      }
    }
  })

  function search(st, spot) {
    stateOf(st).looted.add(spot)
    // In a team, what is inside goes to whoever the server saw first.
    if (!crew?.claim(`cp:${st.camp}:l${st.layout.loot.indexOf(spot)}`)) open(st, spot)
  }
  // What was in the spot, to this player.
  function open(st, spot) {
    let roll = Math.random() * LOOT_W
    let l = CAMPS.loot[CAMPS.loot.length - 1]
    for (const x of CAMPS.loot) if ((roll -= x.w) < 0) {
      l = x
      break
    }
    const what = spot.name.toLowerCase()
    if (l.kind === 'cash') {
      const cash = Math.round(l.min + Math.random() * (l.max - l.min))
      addCash(cash)
      sfx.buy()
      hud.toast(`Found $${cash} in the ${what}.`, 'good')
    } else if (l.kind === 'item') {
      addItem(l.id)
      sfx.pickup()
      hud.toast(`Found a ${SHOP_ITEMS[l.id].name} in the ${what}.`, 'good')
    } else if (l.kind === 'spare') {
      trip.spares++
      sfx.pickup()
      hud.toast(`Found a spare tyre in the ${what}: ${trip.spares} in the bus now.`, 'good')
    } else if (l.kind === 'parts' && trip.condition.engine > 98) {
      addCash(l.scrap)
      sfx.buy()
      hud.toast(`Found engine parts in the ${what}. The engine is fine, so you keep them as $${l.scrap} of scrap.`, 'good')
    } else if (l.kind === 'parts') {
      const e = trip.condition.engine
      trip.fix('engine', Math.min(100, e + l.engine))
      sfx.fit()
      hud.toast(`Found engine parts in the ${what}: engine ${Math.round(e)}% -> ${Math.round(Math.min(100, e + l.engine))}%.`, 'good')
    } else {
      sfx.error()
      hud.toast(`Nothing useful in the ${what}.`)
    }
  }

  function step(b, ta, tc, dt, stop) {
    const da = ta - b.a
    const dc = tc - b.c
    const d = Math.hypot(da, dc)
    b.face = Math.atan2(dc, da)
    if (d <= stop) return d
    const k = Math.min(d - stop, B.speed * dt) / d
    b.a += da * k
    b.c += dc * k
    b.walk += B.speed * dt * 3
    return d
  }

  function pose(e, s, time) {
    e.models.forEach((m, i) => {
      const b = s.bandits[i]
      m.visible = b.mode !== 'gone'
      if (!m.visible) return
      m.position.set(b.c, floorAt(e.st, b.a, b.c), b.a)
      if (b.mode === 'down') {
        m.rotation.set(-Math.PI / 2, b.face, 0, 'YXZ')
        m.position.y += 0.25
        return
      }
      m.rotation.set(0, b.face, 0)
      const sw = b.mode === 'post' ? 0 : Math.sin(b.walk) * 0.6
      m.userData.legs[0].rotation.x = sw
      m.userData.legs[1].rotation.x = -sw
      m.userData.arms[0].rotation.x = b.mode === 'post' ? Math.sin(time * 2 + i) * 0.15 : -sw * 0.6
      m.userData.arms[1].rotation.x = b.hitT > B.hitEvery - 0.25 ? -1.4 : sw * 0.6
    })
  }

  return {
    // Your swing: true if it hit a camp bandit.
    swing(camera, heldId) {
      if (swingCool > 0) return false
      camera.getWorldDirection(fwd)
      let best = null
      let bestD = ATTACKS.player.reach
      for (const e of liveCamps) {
        const s = stateOf(e.st)
        for (const b of s.bandits) {
          if (b.mode === 'down' || b.mode === 'gone') continue
          stationRoute(e.st, b.a, b.c, P)
          const sx = O.x + P.x - origin.x - camera.position.x
          const sz = O.z + P.z - origin.z - camera.position.z
          const d = Math.hypot(sx, sz)
          if (d > bestD) continue
          const ang = d < 0.5 ? 0 : Math.acos(Math.max(-1, Math.min(1, (sx * fwd.x + sz * fwd.z) / (d * Math.hypot(fwd.x, fwd.z) || 1))))
          if (ang > ATTACKS.player.cone) continue
          bestD = d
          best = { e, b }
        }
      }
      if (!best) return false
      swingCool = ATTACKS.player.every
      const armed = heldId && !FOOD.includes(heldId)
      if (best.b.mode === 'down') return false
      best.b.hp -= armed ? ATTACKS.player.weapon * weaponPower(heldId) : ATTACKS.player.fists
      best.b.hitT = Math.max(best.b.hitT, 0.5)
      sfx.punch(armed ? 1.2 : 0.8)
      alarm(best.e.st)
      if (best.b.hp <= 0) {
        down(best.b, true)
        crew?.world(`cp:${best.e.st.camp}:b${stateOf(best.e.st).bandits.indexOf(best.b)}`)
      }
      return true
    },
    // A new trip: every camp manned again (bounties already earned stay owed).
    reset() {
      campState.clear()
      holdKey = ''
    },
    // The camp state for map.js (cleared or not); null if never visited.
    stateOf: (i) => campState.get(i) ?? null,
    // Per frame. pos = feet (scene), heldId, pressing (E held), free (on foot), time.
    update(dt, { pos, pressing, free, time }) {
      swingCool = Math.max(0, swingCool - dt)
      if (!trip.onRoad) return null
      const aboard = trip.aboard || trip.pinned
      const yx = pos.x + origin.x - O.x
      const yz = pos.z + origin.z - O.z
      let prompt = null
      let fighting = false
      for (const e of liveCamps) {
        const st = e.st
        const s = stateOf(st)
        stationLocal(st, yx, yz, L)
        const ctr = centre(st)
        const inReach = free && !aboard && Math.hypot(L.a - ctr.a, L.c - ctr.c) < CAMPS.leash
        for (const b of s.bandits) {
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
          const dYou = Math.hypot(L.a - b.a, L.c - b.c)
          if (!s.alert && free && !aboard && dYou < CAMPS.guard) alarm(st, `"Hey! You don't belong here!" The ${st.kind === 'camp' ? 'camp' : 'village'} bandits come at you!`)
          if (s.alert && inReach) {
            b.mode = 'chase'
            const d = step(b, L.a, L.c, dt, 1.0)
            if (d < B.reach && b.hitT <= 0) {
              b.hitT = B.hitEvery
              combat.damage(Math.round(B.damage * dangerAt(st.z) * enemyScale()))
              sfx.punch(0.9)
            }
          } else if (b.mode !== 'post') {
            b.mode = 'back'
            if (step(b, b.post.a, b.post.c, dt, 0.2) <= 0.2) {
              b.mode = 'post'
              b.face = Math.PI / 2 // facing the road
            }
          } else b.hp = Math.min(b.max, b.hp + CAMPS.heal * dt)
        }
        // Everyone back at their posts with you gone: they stand down.
        if (s.alert && !inReach && s.bandits.every((b) => b.mode === 'post' || b.mode === 'gone')) s.alert = false
        if (s.alert && inReach) fighting = true
        checkCleared(st)
        pose(e, s, time)

        // On foot: search the crates, barrels, wardrobes...
        if (prompt || !free || aboard) continue
        const fl = floorAt(st, L.a, L.c)
        for (const spot of st.layout.loot) {
          if (s.looted.has(spot)) continue
          if (Math.hypot(L.a - spot.a, L.c - spot.c) > 1.9 || Math.abs((spot.floor ?? 0) - fl) > 0.3) continue
          prompt = hold(dt, `loot:${st.camp}:${st.layout.loot.indexOf(spot)}`, `Search the ${spot.name}`, CAMPS.searchHold, pressing, () => search(st, spot))
          if (pressing && !s.cleared) alarm(st, 'The bandits heard you rummaging! Here they come!')
          break
        }
      }
      if (fighting) document.body.classList.add('combat')
      if (!prompt) holdKey = ''
      return prompt
    },
  }
}
