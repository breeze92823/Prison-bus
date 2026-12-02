// Prisoner attacks, the player's health and fighting back (GAME_DESIGN.md section 5;
// ATTACKS, HEALTH, RESTRAINTS in config.js).
//   agitation  every prisoner aboard has a meter 0..1 that only aggressive traits fill
//              (calm, mechanic and snitch never attack; a nightOwl only after dark): a
//              slow rise by itself, faster with you close by, a jump when you climb back
//              aboard after a while away, more during a long stop, jumps after a knock
//              (hotheads most); the prisoner's restraints slow it all.
//   warnings   past ATTACKS.warn: rattling chains, muttering, a long stare (sounds,
//              captions, the prisoner fidgets); at `loose` the restraints clank loose.
//   attack     at 1, with you aboard, he breaks free (the seated model is swapped for a
//              standing one in the aisle) and comes for you. At the wheel the cage stops
//              him while it holds (>= 60%): he bangs on it instead and bends it.
//   fight      click / F / the HIT button: the weapon or tool in your hand (or your fists)
//              hits whoever is in front of you within reach. Knocked down, hold E beside him
//              to lock him back in his seat (calm again); left down, he gets up again.
//              A prisoner still on his bench can be hit too (a weapon or tool in hand): he
//              is knocked sideways, and an aggressive one gets angrier (ATTACKS.seatedHit).
//   health     his blows take your health (a red flash); bandages and med kits put it back
//              (hold E with one selected). At 0 you die: deps.onDeath() (main.js: blackout,
//              hospital bill, the attacker is taken back into custody, you and the bus are
//              taken to the last police station).
// Everything aboard is in the bus frame (trip.localOf / trip.toWorld), on the cabin floor.
import { Group, Vector3 } from 'three'
import { ATTACKS, CONDITION, HEALTH, RESTRAINTS } from '../config.js'
import { itemCount, useItem } from '../economy.js'
import { hasUpgrade, upgrade } from './upgrades.js'
import { damageTaken, engineerFix, healScale, weaponPower } from '../perks.js'
import { clock } from '../clock.js'
import { enemyScale } from '../runsetup.js'
import { box, mat } from '../lobby/kit.js'
import { DECK, CAGE_WELD } from './ridebus.js'
import { dangerAt } from './areas.js'
import { BUS } from '../lobby/bus.js'

const A = ATTACKS
const CAGE_STAND = { x: CAGE_WELD.x, z: CAGE_WELD.z - 0.7 } // where he bangs on the cage
const DOOR_WAIT = { x: BUS.door.side * 2.4, z: (BUS.door.z0 + BUS.door.z1) / 2 - 2 } // waiting for you to come back aboard
const HALF_X = BUS.W / 2 - 0.55
const lerp = (a, b, t) => a + (b - a) * t
const NOT_WEAPONS = ['water', 'soda', 'chips', 'chocolate', 'sandwich', 'bandage', 'medkit', 'jerrycan']
const isArmed = (heldId) => !!heldId && !NOT_WEAPONS.includes(heldId)
const JOLT = 0.35 // s a seated prisoner reels from a hit

// A standing prisoner (orange jumpsuit, broken cuffs), with limbs to swing. Feet at 0, facing +z.
function standingModel(p) {
  const g = new Group()
  const suit = mat('#ef6a1a', { roughness: 0.75 })
  const skin = mat(p.look.skin, { roughness: 0.7 })
  const hair = mat(p.look.hair, { roughness: 0.8 })
  const shoe = mat('#2a2a2a', { roughness: 0.8 })
  const steel = mat('#b9bec6', { roughness: 0.3, metalness: 0.8 })
  const limb = (x, y, w, h, d, m) => {
    const pivot = new Group()
    pivot.position.set(x, y, 0)
    box(pivot, w, h, d, m, 0, -h / 2, 0)
    g.add(pivot)
    return pivot
  }
  const legs = [-1, 1].map((s) => {
    const l = limb(s * 0.12, 0.9, 0.2, 0.86, 0.22, suit)
    box(l, 0.22, 0.1, 0.3, shoe, 0, -0.86, 0.04)
    return l
  })
  box(g, 0.5, 0.7, 0.3, suit, 0, 1.25, 0)
  box(g, 0.32, 0.32, 0.3, skin, 0, 1.8, 0)
  if (p.look.style !== 'bald') box(g, 0.34, 0.1, 0.32, hair, 0, 1.98, 0)
  const arms = [-1, 1].map((s) => {
    const a = limb(s * 0.33, 1.55, 0.14, 0.66, 0.16, suit)
    box(a, 0.12, 0.12, 0.12, skin, 0, -0.7, 0)
    box(a, 0.16, 0.06, 0.16, steel, 0, -0.6, 0) // a broken cuff on each wrist
    return a
  })
  g.userData.legs = legs
  g.userData.arms = arms
  return g
}

export function createCombat({ trip, hud, sfx, prisoners, onDeath }) {
  let health = HEALTH.max
  let away = 0
  let stopped = 0
  let swingCool = 0
  let healHeld = 0
  let relockHeld = 0
  let relockKey = null
  let dead = false
  const you = new Vector3()
  const v = new Vector3()
  const fwd = new Vector3()

  // --- DOM: the red damage flash and the warning captions ---
  const flash = document.createElement('div')
  flash.className = 'hurt-flash'
  document.body.appendChild(flash)
  const caption = document.createElement('div')
  caption.className = 'cue-caption'
  document.body.appendChild(caption)
  let captionT = 0
  function cue(text) {
    caption.textContent = text
    caption.classList.add('on')
    captionT = 3
  }
  let god = false // dev: __game.combat.god = true takes no damage
  function hurt(dmg) {
    if (god) return
    health = Math.max(0, health - dmg * damageTaken()) // Heavy class: less
    sfx.hurt()
    flash.classList.remove('on')
    void flash.offsetWidth
    flash.classList.add('on')
    if (health <= 0 && !dead) {
      dead = true
      onDeath?.(fighters()[0] ?? null)
    }
  }

  const state = (x) => x.fight ?? (x.fight = { agit: 0, mode: 'seated', hp: 0, pos: { x: 0, z: 0 }, hitT: 0, downT: 0, warned: 0, cueT: 0, npc: null, walk: 0, face: 0 })
  const fighters = () => prisoners.roster.filter((x) => x.fight && x.fight.mode !== 'seated')
  const rageOf = (p) => {
    const r = A.rage[p.trait] ?? 0
    return p.trait === 'nightOwl' ? r * (clock.night > 0.5 ? 1 : 0) : r
  }
  const calmOf = (x) => RESTRAINTS.find((r) => r.id === x.restraint)?.calm ?? 1

  function breakFree(x) {
    const f = state(x)
    f.mode = 'free'
    f.jolt = 0
    x.model.rotation.set(0, 0, 0)
    f.hp = lerp(A.hp[0], A.hp[1], (x.p.danger - 1) / 2) * enemyScale()
    const s = trip.seatPoint(x.seat)
    f.pos.x = s.x * 0.6
    f.pos.z = s.z + 0.6
    x.model.visible = false
    f.npc = standingModel(x.p)
    trip.rideRoot.add(f.npc)
    sfx.clank()
    sfx.growl()
    cue(`${x.p.name.split(' ')[0]} broke free!`)
    hud.toast(`${x.p.name} broke free! Fight back (click / F / HIT), then lock him back in.`, 'bad')
  }
  function relock(x) {
    const f = state(x)
    f.mode = 'seated'
    f.agit = 0
    f.warned = 0
    trip.rideRoot.remove(f.npc)
    f.npc = null
    x.model.visible = true
    sfx.clank()
    hud.toast(`${x.p.name} is locked back in.`, 'good')
  }
  function knockDown(x) {
    const f = state(x)
    f.mode = 'down'
    f.downT = A.getUp
    sfx.punch(1.3)
    cue(`${x.p.name.split(' ')[0]} is down! Hold E beside him to lock him back in.`)
  }

  // His walk toward a bus-frame point, stopping `stop` m short; returns the distance left.
  function walkTo(f, tx, tz, dt, stop = 0) {
    const left = Math.hypot(tx - f.pos.x, tz - f.pos.z)
    if (left <= stop) {
      f.face = Math.atan2(tx - f.pos.x, tz - f.pos.z)
      return left
    }
    let gx = tx
    let gz = tz
    // Down the aisle first (the benches either side), then across to the target.
    if (Math.abs(tz - f.pos.z) > 1.4 && Math.abs(f.pos.x) > 0.5) {
      gx = 0
      gz = f.pos.z
    }
    const dx = gx - f.pos.x
    const dz = gz - f.pos.z
    const d = Math.hypot(dx, dz)
    const dist = Math.hypot(tx - f.pos.x, tz - f.pos.z)
    if (d > 0.05) {
      const step = Math.min(d, A.speed * dt)
      f.pos.x += (dx / d) * step
      f.pos.z += (dz / d) * step
      f.walk += step * 3.2
      f.face = Math.atan2(dx, dz)
    }
    f.pos.x = Math.max(-HALF_X, Math.min(HALF_X, f.pos.x))
    return dist
  }
  function pose(x, dt) {
    const f = x.fight
    const n = f.npc
    if (!n) return
    n.position.set(f.pos.x, DECK, f.pos.z)
    if (f.mode === 'down') {
      n.rotation.set(-Math.PI / 2, f.face, 0, 'YXZ')
      n.position.y = DECK + 0.25
      return
    }
    n.rotation.set(0, f.face, 0)
    const sw = Math.sin(f.walk) * 0.6
    n.userData.legs[0].rotation.x = sw
    n.userData.legs[1].rotation.x = -sw
    const punch = f.hitT > A.hitEvery - 0.25 ? -1.4 : 0 // a jab as he hits
    n.userData.arms[0].rotation.x = -sw * 0.6
    n.userData.arms[1].rotation.x = punch || sw * 0.6
  }

  // The prisoner of `list` your swing would land on (at(x) = his bus-frame x, z): within
  // reach and the cone in front of you, favouring the one you are looking at.
  function aimed(camera, list, at) {
    camera.getWorldDirection(fwd)
    let best = null
    let bestScore = Infinity
    for (const x of list) {
      const s = at(x)
      trip.toWorld([s.x, DECK + 1.2, s.z], v)
      v.sub(camera.position)
      const d = Math.hypot(v.x, v.z)
      if (d > A.player.reach) continue
      const ang = d < 0.5 ? 0 : Math.acos(Math.max(-1, Math.min(1, (v.x * fwd.x + v.z * fwd.z) / (d * Math.hypot(fwd.x, fwd.z) || 1))))
      if (ang > A.player.cone || d + ang * 1.5 >= bestScore) continue
      bestScore = d + ang * 1.5
      best = x
    }
    return best
  }
  // The benches can be reached from inside the cabin: on foot or from a passenger seat.
  const seatedTarget = (camera, heldId) =>
    isArmed(heldId) && (trip.aboard || (trip.pinned && !trip.seated))
      ? aimed(camera, prisoners.roster.filter((x) => (!x.fight || x.fight.mode === 'seated') && x.seat !== trip.seatIndex), (x) => trip.seatPoint(x.seat))
      : null

  function hitSeated(x) {
    const f = state(x)
    f.jolt = JOLT
    sfx.punch(1.2)
    const name = x.p.name.split(' ')[0]
    if (!rageOf(x.p)) return cue(`${name}: "Ow! I didn't do anything!"`)
    f.agit = Math.min(1, f.agit + A.seatedHit * calmOf(x))
    sfx.growl()
    cue(`${name}: "You'll pay for that!"`)
  }

  // Your swing (click / F / the HIT button): a loose prisoner in front of you first, else one
  // on his bench.
  function swing(camera, heldId) {
    if (swingCool > 0 || dead || !trip.onRoad) return
    swingCool = A.player.every
    const best = aimed(camera, fighters().filter((x) => x.fight.mode === 'free'), (x) => x.fight.pos)
    if (!best) {
      const sitting = seatedTarget(camera, heldId)
      if (sitting) hitSeated(sitting)
      else sfx.swing()
      return
    }
    const f = best.fight
    const armed = isArmed(heldId)
    f.hp -= armed ? A.player.weapon * weaponPower(heldId) : A.player.fists
    f.hitT = Math.max(f.hitT, 0.5) // staggered
    // Knocked back a little, away from you.
    trip.localOf(you, v)
    const dx = f.pos.x - v.x
    const dz = f.pos.z - v.z
    const dl = Math.hypot(dx, dz) || 1
    f.pos.x += (dx / dl) * 0.45
    f.pos.z += (dz / dl) * 0.45
    sfx.punch(armed ? 1.2 : 0.8)
    if (f.hp <= 0) knockDown(best)
  }

  return {
    get health() {
      return health
    },
    get fighting() {
      return fighters().length > 0
    },
    get god() {
      return god
    },
    set god(on) {
      god = !!on
    },
    swing,
    // A blow from someone else (bandits, hazards.js): the same health, flash and death.
    damage(d) {
      if (!dead) hurt(d)
    },
    // A knock to the bus (trip.js): agitation jumps (hotheads most).
    knock(speed) {
      if (speed < CONDITION.hitFrom) return
      for (const x of prisoners.roster) {
        if (!rageOf(x.p)) continue
        const f = state(x)
        if (f.mode !== 'seated') continue
        f.agit = Math.min(1, f.agit + (x.p.trait === 'hothead' ? A.knock.hothead : A.knock.other) * calmOf(x))
      }
    },
    // A prisoner leaves the bus (taken into custody after you die, delivered): drop his fight.
    forget(x) {
      if (x.fight?.npc) trip.rideRoot.remove(x.fight.npc)
      x.fight = null
    },
    calmAll() {
      for (const x of prisoners.roster) {
        if (x.fight?.mode && x.fight.mode !== 'seated') relock(x)
        if (x.fight) x.fight.agit = 0
      }
    },
    revive() {
      health = HEALTH.max
      dead = false
    },
    reset() {
      health = HEALTH.max
      dead = false
      away = 0
      stopped = 0
      document.body.classList.remove('combat')
    },
    // Per frame. pos = feet (scene), heldId, pressing (E held), free (on foot).
    // Returns the HUD prompt (first aid, re-lock) or null.
    update(dt, { pos, heldId, pressing, free, camera }) {
      swingCool = Math.max(0, swingCool - dt)
      if (captionT > 0 && (captionT -= dt) <= 0) caption.classList.remove('on')
      hud.setHealth(health / HEALTH.max)
      if (!trip.onRoad || dead) {
        document.body.classList.remove('combat')
        return null
      }
      you.set(pos.x, pos.y, pos.z)
      trip.localOf(you, v)
      const px = v.x
      const pz = v.z
      const aboard = trip.aboard || trip.pinned
      const atWheel = trip.seated
      // Away from the bus, then back aboard: a jump.
      if (!aboard) away += dt
      else {
        if (away > A.awayFor) for (const x of prisoners.roster) if (rageOf(x.p)) state(x).agit = Math.min(1, state(x).agit + A.reboard * calmOf(x))
        away = 0
      }
      stopped = Math.abs(trip.speed) < 0.4 ? stopped + dt : 0

      // Engineer class: the engine puts itself right a little on the road.
      if (engineerFix() && trip.state === 'trip') trip.condition.engine = Math.min(100, trip.condition.engine + (engineerFix() / 60) * dt)
      let prompt = null
      const roadDanger = dangerAt(trip.focusZ) // agitation rises slowly on the easy early road, fast near the prison
      for (const x of prisoners.roster) {
        // A Mechanic aboard slowly puts the engine right.
        if (x.p.trait === 'mechanic') trip.condition.engine = Math.min(100, trip.condition.engine + (A.mechanicFix / 60) * dt)
        const rage = rageOf(x.p)
        const f = state(x)
        if (f.mode === 'seated') {
          if (f.jolt > 0) {
            // Reeling from your hit: rocked sideways on the bench, then upright again.
            f.jolt = Math.max(0, f.jolt - dt)
            const k = Math.sin((f.jolt / JOLT) * Math.PI)
            x.model.rotation.set(-0.12 * k, 0, 0.3 * k)
          }
          if (!rage) continue
          const seat = trip.seatPoint(x.seat)
          const near = aboard && Math.hypot(px - seat.x, pz - seat.z) < A.near
          const rate = A.base + (near ? A.nearBoost : 0) + (stopped > A.stopFor ? A.longStop : 0)
          f.agit = Math.min(1, f.agit + rate * rage * calmOf(x) * roadDanger * dt)
          // Warning signs.
          if (f.agit > A.warn) {
            if (f.warned < 1) {
              f.warned = 1
              sfx.rattle()
              cue('*chains rattling*')
            } else if ((f.cueT -= dt) <= 0) {
              f.cueT = 5 + Math.random() * 5
              const r = Math.random()
              if (r < 0.4) {
                sfx.rattle()
                cue('*chains rattling*')
              } else if (r < 0.75) {
                sfx.growl()
                cue('*low muttering from the back*')
              } else cue(`*${x.p.name.split(' ')[0]} is staring at you*`)
            }
            x.model.position.x = trip.seatPoint(x.seat).x + Math.sin(performance.now() / 70) * 0.012 * f.agit // fidgeting
          }
          if (f.agit > A.loose && f.warned < 2) {
            f.warned = 2
            sfx.clank()
            cue('*CLANK* restraints coming loose!')
          }
          if (f.agit >= 1 && aboard) breakFree(x)
          continue
        }
        if (f.mode === 'down') {
          f.downT -= dt
          pose(x, dt)
          if (f.downT <= 0) {
            f.mode = 'free'
            f.hp = lerp(A.hp[0], A.hp[1], (x.p.danger - 1) / 2) * enemyScale() * 0.4
            cue(`${x.p.name.split(' ')[0]} is getting back up!`)
            sfx.growl()
            continue
          }
          // Re-lock: hold E beside him.
          if (free && aboard && Math.hypot(px - f.pos.x, pz - f.pos.z) < 2.2 && !prompt) {
            if (relockKey !== x) {
              relockKey = x
              relockHeld = 0
            }
            if (pressing) relockHeld += dt
            else relockHeld = Math.max(0, relockHeld - dt * 2)
            if (relockHeld >= A.relockHold) {
              relockHeld = 0
              relock(x)
              continue
            }
            prompt = { text: `Lock ${x.p.name.split(' ')[0]} back in`, progress: relockHeld / A.relockHold }
          }
          continue
        }
        // Free: come for you (the cage first if you are at the wheel and it holds).
        f.hitT = Math.max(0, f.hitT - dt)
        if (!aboard) {
          walkTo(f, DOOR_WAIT.x, DOOR_WAIT.z, dt) // waits by the door for you to come back
        } else if (atWheel && trip.condition.cage >= 60) {
          const d = walkTo(f, CAGE_STAND.x, CAGE_STAND.z, dt)
          if (d < 0.6 && f.hitT <= 0) {
            f.hitT = A.hitEvery
            trip.setCage(trip.condition.cage - A.cageHit * (hasUpgrade('cage') ? upgrade('cage').k : 1))
            sfx.clank()
            cue('*BANG* he is hammering on the cage!')
          }
        } else {
          const d = walkTo(f, px, pz, dt, 1.0) // squares up in front of you
          if (d < A.reach && f.hitT <= 0) {
            f.hitT = A.hitEvery
            hurt(lerp(A.damage[0], A.damage[1], (x.p.danger - 1) / 2) * enemyScale())
          }
        }
        pose(x, dt)
      }
      // The touch HIT button: in a fight, or with a prisoner on a bench in range of what you hold.
      document.body.classList.toggle('combat', fighters().length > 0 || !!seatedTarget(camera, heldId))
      if (prompt) return prompt

      // First aid: hold E with a bandage / med kit selected.
      const heal = HEALTH.heal[heldId] * healScale() // Medic class: more
      if (heal && free && itemCount(heldId) > 0) {
        const name = heldId === 'bandage' ? 'Bandage' : 'Med Kit'
        if (health >= HEALTH.max - 0.5) {
          healHeld = 0
          return { text: `${name} (health is full)`, progress: null }
        }
        if (!pressing) {
          healHeld = 0
          return { text: `Use ${name} (+${heal})`, progress: 0 }
        }
        if (healHeld < 0) return { text: `Use ${name} (+${heal})`, progress: 1 }
        healHeld += dt
        if (healHeld >= HEALTH.useHold) {
          healHeld = -1
          if (useItem(heldId)) {
            health = Math.min(HEALTH.max, health + heal)
            sfx.fit()
            hud.toast(`${name}: +${heal} health`, 'good')
          }
        }
        return { text: `Use ${name} (+${heal})`, progress: Math.max(0, healHeld) / HEALTH.useHold }
      }
      healHeld = 0
      return null
    },
  }
}
