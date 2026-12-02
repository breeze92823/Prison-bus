// Prisoners (GAME_DESIGN.md section 4; PRISONERS in config.js).
//   generate   a prisoner: name, age, inmate number, a mugshot, a crime history and
//              officer notes, all written from a hidden trait (calm, mechanic, snitch,
//              nightOwl, hothead, gang, violent). The report never shows a danger
//              level: violent crimes, crimes getting worse, recent violence, many
//              entries and notes like "attacked a guard" are the clues; some calm
//              prisoners have one scary old crime (red herrings) and some dangerous
//              ones look clean but for one buried note (hidden threats).
//   pickup     park the bus on a police station's lot (or press E at its doors): the
//              Criminal Reports open one by one (hud/report.js) under a PRISONER PICKUP
//              banner; ACCEPT seats the prisoner on a bench in the bus (orange jumpsuit,
//              cuffed), DECLINE sends them back; the banner counts down "Departing in 3".
//   pay        each prisoner earns their $/mile, paid at every checkpoint gantry for the
//              miles ridden since the last one, plus their delivery bonus at the prison.
// The traits do their work in step 7 (attacks); here they set the pay.
import { Group } from 'three'
import { DIFFICULTY, PRISONERS, RESTRAINTS, TRIP } from '../config.js'
import { dangerAt, payScale } from './areas.js'
import { addCash, spend, economy } from '../economy.js'
import { run } from './runstats.js'
import { hasUpgrade, upgrade } from './upgrades.js'

// Seats for prisoners: PRISONERS.capacity, more with the Extra Cells upgrade.
const capacity = () => P.capacity + (hasUpgrade('cells') ? upgrade('cells').seats : 0)
import { bake } from '../bake.js'
import { box, mat } from '../lobby/kit.js'
import { roadEnd, stationLocal } from './routepath.js'
import { SEATS } from './ridebus.js'

const P = PRISONERS
const NOW = P.year
const FIRST = ['Dale', 'Marcus', 'Earl', 'Vince', 'Ray', 'Tommy', 'Lyle', 'Hank', 'Duane', 'Rico', 'Floyd', 'Curtis', 'Wade', 'Jesse', 'Otis', 'Rusty', 'Glen', 'Darnell', 'Boyd', 'Clint', 'Leroy', 'Mickey', 'Sal', 'Dewey', 'Butch', 'Royce', 'Arlo', 'Nate', 'Cody', 'Elijah']
const LAST = ['Holloway', 'Briggs', 'Mercer', 'Tate', 'Doyle', 'Calloway', 'Reyes', 'Pruitt', 'Hatch', 'Vance', 'Kowalski', 'Burrows', 'Stokes', 'Ramsey', 'Fenton', 'Crane', 'Mahoney', 'Lusk', 'Gaines', 'Pickett', 'Spurlock', 'Dunn', 'Varga', 'Okafor', 'Lindqvist', 'Moreau', 'Haskins']
const CRIMES = {
  petty: ['Shoplifting', 'Petty theft', 'Vandalism', 'Trespassing', 'Disorderly conduct', 'Public intoxication'],
  fraud: ['Fraud', 'Tax evasion', 'Forgery', 'Embezzlement', 'Identity theft', 'Check fraud', 'Counterfeiting'],
  auto: ['Car theft', 'Running a chop shop', 'Joyriding', 'Stripping stolen cars'],
  night: ['Burglary', 'Breaking and entering', 'Night-time burglary', 'Prowling'],
  gang: ['Racketeering', 'Drug trafficking', 'Extortion', 'Gang-related assault'],
  hot: ['Bar fight', 'Assault', 'Road rage assault', 'Battery', 'Destruction of property'],
  violent: ['Aggravated assault', 'Armed robbery', 'Assault on a guard', 'Manslaughter', 'Attempted murder'],
}
const SENTENCE = {
  petty: ['30 days', '60 days', '6 months', '1 year'],
  fraud: ['18 months', '2 years', '3 years', '5 years'],
  auto: ['1 year', '2 years', '3 years'],
  night: ['2 years', '3 years', '4 years'],
  gang: ['5 years', '8 years', '10 years'],
  hot: ['6 months', '1 year', '2 years', '3 years'],
  violent: ['6 years', '10 years', '15 years', '25 years'],
}
const NOTES = {
  calm: ['Quiet, cooperative.', 'No incidents on record.', 'Follows instructions.', 'Polite with staff.', 'Keeps to himself.'],
  model: ['Model inmate for 10 years.', 'Clean record since 2011.', 'Mentors younger inmates. No incidents.'],
  mechanic: ['Worked in the prison motor pool.', "Fixes the guards' cars for free.", 'Good with engines.'],
  snitch: ['Informant. Testified against his old crew.', 'Kept in protective custody.', 'Tips off guards about trouble.'],
  nightOwl: ['Restless at night.', 'Night-shift guards report agitation.', 'Sleeps all day, paces after dark.'],
  hothead: ['Short temper.', 'Lashes out when startled.', 'Fights after transfers.', 'Punched a wall during a bumpy transport.'],
  gang: ['Known gang affiliation (tattoos).', 'Visitors include known gang members.', 'Ran a crew on the outside.'],
  violent: ['Attacked a guard.', 'Two stints in solitary confinement.', 'Transferred after cellmate incident.', 'Do not turn your back on him.'],
  hidden: {
    violent: 'Two weeks in solitary (fight in the yard).',
    hothead: 'Threw a tray when the van braked hard.',
    nightOwl: 'Found out of his bunk after lights-out.',
    gang: 'Received a coded letter last month.',
  },
}

// Seeded random (per prisoner) so a report and its mugshot always match.
function rng(seed) {
  let s = seed >>> 0 || 1
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const pick = (r, list) => list[Math.floor(r() * list.length)]
const between = (r, a, b) => a + Math.floor(r() * (b - a + 1))

// `roadDanger` (DIFFICULTY, at the police station): the dangerous traits' weights x
// roadDanger ^ traitPow, so early stations send mostly calm prisoners.
function pickTrait(r, roadDanger) {
  const all = Object.entries(P.traits)
  const w = (v) => v.weight * (v.danger > 0 ? Math.pow(roadDanger, DIFFICULTY.traitPow) : 1)
  let t = r() * all.reduce((s, [, v]) => s + w(v), 0)
  for (const [k, v] of all) if ((t -= w(v)) < 0) return k
  return 'calm'
}

export function generatePrisoner(seed, roadDanger = 1) {
  const r = rng(seed)
  const trait = pickTrait(r, roadDanger)
  const danger = P.traits[trait].danger
  const age = between(r, 22, 58)
  const history = []
  const notes = []
  const add = (kind, yearsAgo) => history.push({ year: NOW - yearsAgo, crime: pick(r, CRIMES[kind]), sentence: pick(r, SENTENCE[kind]) })
  let hidden = false
  let herring = false
  switch (trait) {
    case 'calm':
      for (let i = between(r, 1, 3); i > 0; i--) add(r() < 0.5 ? 'petty' : 'fraud', between(r, 1, 12))
      notes.push(pick(r, NOTES.calm))
      if (r() < P.redHerring && age > 38) {
        herring = true
        add('violent', between(r, 16, Math.min(25, age - 20)))
        notes.push(pick(r, NOTES.model))
      }
      break
    case 'mechanic':
      add('auto', between(r, 1, 6))
      if (r() < 0.6) add('petty', between(r, 4, 12))
      notes.push(pick(r, NOTES.mechanic), pick(r, NOTES.calm))
      break
    case 'snitch':
      add(r() < 0.5 ? 'gang' : 'fraud', between(r, 2, 8))
      notes.push(pick(r, NOTES.snitch))
      break
    case 'nightOwl':
      add('night', between(r, 1, 4))
      if (r() < 0.6) add('night', between(r, 5, 10))
      hidden = r() < P.hiddenThreat
      notes.push(hidden ? NOTES.hidden.nightOwl : pick(r, NOTES.nightOwl))
      break
    case 'hothead':
      hidden = r() < P.hiddenThreat
      if (hidden) {
        add('petty', between(r, 2, 6))
        add('fraud', between(r, 6, 10))
        notes.push(pick(r, NOTES.calm), NOTES.hidden.hothead)
      } else {
        add('hot', between(r, 0, 2))
        add('hot', between(r, 3, 7))
        if (r() < 0.5) add('petty', between(r, 6, 12))
        notes.push(pick(r, NOTES.hothead))
      }
      break
    case 'gang':
      add('gang', between(r, 1, 4))
      add(r() < 0.5 ? 'gang' : 'hot', between(r, 4, 9))
      hidden = r() < P.hiddenThreat
      notes.push(hidden ? NOTES.hidden.gang : pick(r, NOTES.gang))
      break
    case 'violent':
      hidden = r() < P.hiddenThreat
      if (hidden) {
        add('fraud', between(r, 1, 3))
        add('petty', between(r, 4, 9))
        notes.push(pick(r, NOTES.calm), NOTES.hidden.violent)
      } else {
        // Getting worse: theft, then assault, then something violent and recent.
        add('petty', between(r, 9, 14))
        add('hot', between(r, 4, 8))
        add('violent', between(r, 0, 2))
        notes.push(pick(r, NOTES.violent))
        if (r() < 0.5) notes.push(pick(r, NOTES.violent.filter((n) => n !== notes[0])))
      }
      break
  }
  history.sort((a, b) => a.year - b.year)
  const perMile = Math.round((P.perMile[0] + P.perMile[1] * danger + r() * 0.5) * 20) / 20
  const delivery = Math.round((P.delivery[0] + P.delivery[1] * danger + r() * 40) / 5) * 5
  return {
    seed,
    name: `${pick(r, FIRST)} ${pick(r, LAST)}`,
    age,
    number: `DOC-${between(r, 1000, 9999)}-${String(NOW % 100).padStart(2, '0')}`,
    trait, // hidden: never shown
    danger, // hidden
    hiddenThreat: hidden,
    redHerring: herring,
    history,
    notes,
    perMile,
    delivery,
    look: {
      skin: pick(r, ['#f1c9a5', '#e0ac7e', '#c68a5a', '#9c6640', '#6e4428', '#f5d6bf']),
      hair: pick(r, ['#1d1712', '#3b2a1c', '#6b4a2b', '#a8793e', '#d8c08a', '#8a8a8a', '#c43d1f']),
      style: pick(r, ['short', 'bald', 'buzz', 'long', 'mohawk']),
      beard: r() < 0.4,
      scar: r() < 0.25,
      brow: r() * 0.5 - 0.25,
    },
  }
}

// The mugshot, painted onto a canvas (w x h): height chart, face, jumpsuit, placard.
export function drawMugshot(canvas, p) {
  const ctx = canvas.getContext('2d')
  const w = canvas.width
  const h = canvas.height
  const L = p.look
  ctx.fillStyle = '#cfd3d6'
  ctx.fillRect(0, 0, w, h)
  ctx.strokeStyle = 'rgba(40,40,40,0.35)'
  ctx.fillStyle = 'rgba(40,40,40,0.55)'
  ctx.font = `${Math.round(h * 0.045)}px monospace`
  for (let i = 0; i < 8; i++) {
    const y = h * 0.08 + i * h * 0.1
    ctx.lineWidth = i % 2 ? 1 : 2
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(w, y)
    ctx.stroke()
    if (i % 2 === 0) ctx.fillText(`${6 - i / 2}'`, 4, y - 3)
  }
  const cx = w / 2
  // Jumpsuit shoulders.
  ctx.fillStyle = '#ef6a1a'
  ctx.beginPath()
  ctx.ellipse(cx, h * 1.02, w * 0.46, h * 0.3, 0, Math.PI, 0)
  ctx.fill()
  ctx.fillStyle = L.skin
  ctx.fillRect(cx - w * 0.08, h * 0.6, w * 0.16, h * 0.12) // neck
  // Head.
  ctx.beginPath()
  ctx.ellipse(cx, h * 0.45, w * 0.2, h * 0.2, 0, 0, Math.PI * 2)
  ctx.fill()
  for (const s of [-1, 1]) {
    ctx.beginPath()
    ctx.ellipse(cx + s * w * 0.2, h * 0.46, w * 0.035, h * 0.05, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  // Hair.
  ctx.fillStyle = L.hair
  if (L.style === 'short' || L.style === 'buzz') {
    ctx.beginPath()
    ctx.ellipse(cx, h * 0.34, w * 0.2, h * (L.style === 'buzz' ? 0.08 : 0.11), 0, Math.PI, 0)
    ctx.fill()
  } else if (L.style === 'long') {
    ctx.beginPath()
    ctx.ellipse(cx, h * 0.36, w * 0.22, h * 0.13, 0, Math.PI, 0)
    ctx.fill()
    ctx.fillRect(cx - w * 0.22, h * 0.36, w * 0.06, h * 0.2)
    ctx.fillRect(cx + w * 0.16, h * 0.36, w * 0.06, h * 0.2)
  } else if (L.style === 'mohawk') {
    ctx.fillRect(cx - w * 0.04, h * 0.2, w * 0.08, h * 0.12)
  }
  if (L.beard) {
    ctx.globalAlpha = 0.85
    ctx.beginPath()
    ctx.ellipse(cx, h * 0.56, w * 0.16, h * 0.09, 0, 0, Math.PI)
    ctx.fill()
    ctx.globalAlpha = 1
  }
  // Eyes, brows, nose, mouth (a flat, tired line).
  ctx.fillStyle = '#1b1b1b'
  for (const s of [-1, 1]) {
    ctx.beginPath()
    ctx.arc(cx + s * w * 0.075, h * 0.44, w * 0.018, 0, Math.PI * 2)
    ctx.fill()
    ctx.save()
    ctx.translate(cx + s * w * 0.075, h * 0.405)
    ctx.rotate(s * L.brow)
    ctx.fillStyle = L.hair
    ctx.fillRect(-w * 0.045, -h * 0.008, w * 0.09, h * 0.016)
    ctx.restore()
  }
  ctx.strokeStyle = 'rgba(60,30,20,0.6)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(cx, h * 0.45)
  ctx.lineTo(cx - w * 0.02, h * 0.5)
  ctx.lineTo(cx + w * 0.015, h * 0.505)
  ctx.stroke()
  ctx.strokeStyle = '#4a2418'
  ctx.lineWidth = 3
  ctx.beginPath()
  ctx.moveTo(cx - w * 0.06, h * 0.55)
  ctx.lineTo(cx + w * 0.06, h * 0.548)
  ctx.stroke()
  if (L.scar) {
    ctx.strokeStyle = 'rgba(150,60,60,0.8)'
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(cx + w * 0.11, h * 0.38)
    ctx.lineTo(cx + w * 0.06, h * 0.5)
    ctx.stroke()
  }
  // Placard.
  ctx.fillStyle = '#16181c'
  ctx.fillRect(w * 0.16, h * 0.76, w * 0.68, h * 0.16)
  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'center'
  ctx.font = `bold ${Math.round(h * 0.05)}px monospace`
  ctx.fillText(p.name.toUpperCase(), cx, h * 0.825)
  ctx.font = `${Math.round(h * 0.045)}px monospace`
  ctx.fillText(p.number, cx, h * 0.895)
  ctx.textAlign = 'left'
}

// A prisoner sitting on a bench, cuffed, in an orange jumpsuit. Origin = the floor
// under the seat's centre; facing +z (the way the benches face).
function seatedModel(p) {
  const g = new Group()
  const suit = mat('#ef6a1a', { roughness: 0.75 })
  const skin = mat(p.look.skin, { roughness: 0.7 })
  const hair = mat(p.look.hair, { roughness: 0.8 })
  const shoe = mat('#2a2a2a', { roughness: 0.8 })
  const steel = mat('#b9bec6', { roughness: 0.3, metalness: 0.8 })
  box(g, 0.44, 0.24, 0.5, suit, 0, 0.62, 0.12) // seat + thighs
  for (const s of [-1, 1]) {
    box(g, 0.18, 0.55, 0.18, suit, s * 0.12, 0.3, 0.38) // shins
    box(g, 0.2, 0.1, 0.28, shoe, s * 0.12, 0.05, 0.44)
  }
  box(g, 0.48, 0.66, 0.28, suit, 0, 1.06, -0.08, { rx: -0.08 }) // torso, leaning back a little
  box(g, 0.12, 0.08, 0.04, suit, 0, 1.32, 0.07) // collar
  box(g, 0.3, 0.32, 0.3, skin, 0, 1.58, -0.06) // head
  if (p.look.style !== 'bald') box(g, 0.32, p.look.style === 'mohawk' ? 0.12 : 0.1, 0.32, hair, 0, 1.76, -0.07)
  if (p.look.style === 'long') box(g, 0.33, 0.3, 0.1, hair, 0, 1.6, -0.2)
  if (p.look.beard) box(g, 0.28, 0.1, 0.06, hair, 0, 1.46, 0.09)
  for (const s of [-1, 1]) {
    box(g, 0.13, 0.42, 0.14, suit, s * 0.3, 1.1, -0.04) // upper arms
    box(g, 0.12, 0.12, 0.38, suit, s * 0.2, 0.86, 0.16, { ry: -s * 0.4 }) // forearms to the lap
    box(g, 0.11, 0.11, 0.11, skin, s * 0.07, 0.86, 0.34) // hands
  }
  box(g, 0.28, 0.06, 0.06, steel, 0, 0.88, 0.34) // the cuffs
  return bake(g, true)
}

export function createPrisoners({ trip, hud, sfx, report, crew }) {
  // A team shares the reports and the prisoners, and splits their pay at the prison (pot).
  const decided = new Set() // prisoner keys already accepted or declined
  let team = false
  let pot = 0
  let shares = 1
  let showing = null // { st, key, next } while a report is up
  const roster = [] // { p, seat, model, paidZ }
  const queues = new Map() // police stop -> pending prisoners
  let tripSeed = 1
  let dismissedAt = null // a stop whose reports were closed: not reopened till the bus leaves it
  let countdown = -1
  let parkedFor = 0
  const L = { a: 0, c: 0 }

  // --- The PRISONER PICKUP banner (after the user's reference) ---
  const banner = document.createElement('div')
  banner.className = 'pickup-banner'
  banner.innerHTML = '<b>PRISONER PICKUP</b><span></span>'
  document.body.appendChild(banner)
  const bannerSub = banner.querySelector('span')
  const showBanner = (text) => {
    banner.classList.toggle('on', text !== null)
    if (text !== null) bannerSub.textContent = text
  }

  const queueFor = (st) => {
    if (!queues.has(st)) {
      const r = rng(tripSeed * 7919 + st.index * 104729 + 17)
      const n = between(r, P.waiting[0], P.waiting[1])
      queues.set(st, Array.from({ length: n }, (_, i) => Object.assign(generatePrisoner(tripSeed * 1000003 + st.index * 97 + i * 13 + 5, dangerAt(st.z)), { key: `${st.index}:${i}` })))
    }
    return queues.get(st)
  }
  const pending = (st) => queueFor(st).filter((p) => !decided.has(p.key))
  // The free bench seats, back rows first.
  function freeSeat() {
    const taken = new Set(roster.map((x) => x.seat))
    const order = SEATS.map((s, i) => i).filter((i) => i > 0 && !taken.has(i) && !trip.seatBusy(i)).sort((a, b) => SEATS[a].z - SEATS[b].z || SEATS[a].x - SEATS[b].x)
    return order[0] ?? -1
  }
  function board(p, restraint = 'cuffs', wanted = -1) {
    const seat = wanted > 0 && SEATS[wanted] && !roster.some((x) => x.seat === wanted) ? wanted : freeSeat()
    if (seat < 0) return false
    const model = seatedModel(p)
    trip.addRider(seat, model)
    roster.push({ p, seat, model, paidZ: trip.busZ, restraint })
    run.picked++
    sfx.door?.()
    hud.toast(`${p.name} is aboard (${roster.length}/${capacity()}).`, 'good')
    refreshHud()
    return true
  }
  function refreshHud() {
    hud.setPrisoners(roster.length, capacity())
  }

  const restraintOf = (id) => RESTRAINTS.find((x) => x.id === id) ?? RESTRAINTS[0]
  const canPay = (r) => {
    if (!r.price || economy.cash >= r.price) return true
    sfx.error()
    hud.toast(`Not enough Cash for the ${r.name.toLowerCase()} ($${r.price}).`, 'bad')
    return false
  }
  // Open the reports for a police stop (the bus must be on its lot).
  function openReports(st) {
    lastPolice = st
    if (!pending(st).length) {
      hud.toast('No prisoners waiting here.')
      return
    }
    const total = pending(st).length
    const next = () => {
      const left = pending(st)
      const p = left[0]
      if (!p) {
        showing = null
        report.close()
        countdown = 3.2
        return
      }
      const index = Math.max(0, total - left.length)
      showing = { st, key: p.key, next }
      showBanner(`Report ${1 + index} of ${total}`)
      report.open({
        prisoner: p,
        index,
        total,
        seated: roster.length,
        capacity: capacity(),
        onAccept(id) {
          if (decided.has(p.key) || roster.length >= capacity()) return
          const r = restraintOf(id)
          if (!canPay(r)) return
          decided.add(p.key)
          // In a team the first answer the server takes counts, and everyone boards from it.
          if (!crew?.claim(`rep:${p.key}`, `${r.id}|${freeSeat()}`)) {
            if (r.price) spend(r.price)
            board(p, r.id)
          }
          next()
        },
        onDecline() {
          if (decided.has(p.key)) return
          decided.add(p.key)
          crew?.claim(`rep:${p.key}`, 'no')
          sfx.click()
          next()
        },
        onClose() {
          showing = null
          dismissedAt = st
          showBanner(null)
        },
      })
    }
    next()
  }
  // The team's answer to a report (crew.js facts).
  crew?.on('rep:', (key, v, mine, by) => {
    const [stop, i] = key.split(':').map(Number)
    const st = policeStops.find((s) => s.index === stop)
    const p = st && queueFor(st)[i]
    if (!p) return
    decided.add(key)
    if (v !== 'no' && !roster.some((x) => x.p.key === key)) {
      const [id, seat] = String(v).split('|')
      const r = restraintOf(id)
      if (mine && r.price) spend(r.price)
      board(p, r.id, Number(seat))
      if (!mine) hud.toast(`${crew.nameOf(by)} accepted ${p.name}.`)
    } else if (!mine && v === 'no') hud.toast(`${crew.nameOf(by)} declined ${p.name}.`)
    if (showing?.key === key && report.isOpen) showing.next()
  })
  function drop(x) {
    const i = roster.indexOf(x)
    if (i < 0) return
    if (x.fight?.npc) trip.rideRoot.remove(x.fight.npc)
    trip.removeRider(x.seat, x.model)
    roster.splice(i, 1)
    refreshHud()
  }
  crew?.on('gone:', (key) => {
    const x = roster.find((r) => r.p.key === key)
    if (x) drop(x)
  })
  // Which police stop's lot is the bus parked on (or null)?
  function policeLot() {
    const b = trip.busRoute
    for (const st of policeStops) {
      if (Math.abs(b.z - st.z) > st.lot.len) continue
      stationLocal(st, b.x, b.z, L)
      if (Math.abs(L.a) < st.layout.half && L.c < 0 && L.c > -st.layout.back) return st
    }
    return null
  }
  let policeStops = []
  let lastPolice = null // the last police stop the reports were opened at (where you respawn)

  return {
    setStops(list) {
      policeStops = list.filter((s) => s.kind === 'police')
    },
    get count() {
      return roster.length
    },
    get roster() {
      return roster
    },
    // E at a police station's doors (stops.js).
    get lastPolice() {
      return lastPolice
    },
    // Open the reports at a police stop (the police menu, stops.js), the bus must be on its lot.
    openAt(st) {
      this.atDoors(st)
    },
    // A prisoner leaves the bus without pay (taken back into custody after you die).
    remove(x) {
      crew?.world(`gone:${x.p.key}`)
      drop(x)
    },
    waitingAt(st) {
      return pending(st).length
    },
    atDoors(st) {
      if (policeLot() !== st) {
        hud.toast("Park the bus on the station's lot first.", 'bad')
        sfx.error()
        return
      }
      dismissedAt = null
      openReports(st)
    },
    // Per frame on the road: open the reports when the bus parks on a police lot;
    // the banner's countdown; the HUD count.
    update(dt) {
      if (countdown > 0) {
        countdown -= dt
        showBanner(countdown > 0.2 ? `Departing in ${Math.ceil(countdown - 0.2)}` : 'All aboard!')
        if (countdown <= 0) setTimeout(() => countdown <= 0 && showBanner(null), 900)
      }
      if (!trip.onRoad) return
      const st = policeLot()
      if (!st) {
        parkedFor = 0
        if (dismissedAt) dismissedAt = null
        showing = null
        if (report.isOpen) report.close()
        return
      }
      if (Math.abs(trip.speed) < 0.4) parkedFor += dt
      else parkedFor = 0
      if (parkedFor > 1 && !report.isOpen && countdown <= 0 && dismissedAt !== st && pending(st).length) {
        if (trip.pinned || trip.aboard) openReports(st)
      }
    },
    // Pay at a checkpoint gantry (route z cpZ): the miles each prisoner rode since the last,
    // x the hazard pay of that stretch (payScale at its middle: the harder road pays more).
    payTo(cpZ) {
      let sum = 0
      for (const x of roster) {
        const miles = (Math.max(0, cpZ - x.paidZ) / TRIP.length) * TRIP.displayMiles
        sum += miles * x.p.perMile * payScale((cpZ + Math.min(cpZ, x.paidZ)) / 2)
        x.paidZ = Math.max(x.paidZ, cpZ)
      }
      if (sum > 0.005) {
        const cash = Math.round(sum * 100) / 100
        this.earn(cash)
        hud.toast(`Transport pay for ${roster.length} prisoner${roster.length > 1 ? 's' : ''}: +$${cash.toFixed(2)}${team ? ' to the team pot' : ''}`, 'good')
      }
    },
    // Prisoner pay: yours at once alone; a team's waits in the pot for the prison.
    earn(cash) {
      if (team) pot += cash
      else addCash(cash)
    },
    // How many split the prisoners' pay (fixed once delivered).
    get shares() {
      return team ? shares : 1
    },
    // At the prison: the rest of the miles plus every delivery bonus, then a team's split between
    // those who made it.
    deliver() {
      if (team) shares = crew.shares
      if (roster.length) {
        this.payTo(roadEnd)
        const bonus = roster.reduce((s, x) => s + x.p.delivery, 0)
        this.earn(bonus)
        hud.toast(`${roster.length} prisoner${roster.length > 1 ? 's' : ''} delivered! Bonus +$${bonus}${team ? ' to the team pot' : ''}`, 'good')
      }
      if (!team || pot <= 0) return
      const share = Math.round((pot / shares) * 100) / 100
      addCash(share)
      hud.toast(`Team pot $${pot.toFixed(2)}, split ${shares} way${shares > 1 ? 's' : ''}: your share +$${share.toFixed(2)}`, 'good')
      pot = 0
    },
    reset() {
      for (const x of roster) {
        if (x.fight?.npc) trip.rideRoot.remove(x.fight.npc)
        trip.removeRider(x.seat, x.model)
      }
      lastPolice = null
      roster.length = 0
      queues.clear()
      team = !!crew?.seed
      tripSeed = crew?.seed || (Math.random() * 1e9) | 0
      decided.clear()
      showing = null
      pot = 0
      shares = 1
      dismissedAt = null
      countdown = -1
      showBanner(null)
      report.close()
      refreshHud()
    },
  }
}
