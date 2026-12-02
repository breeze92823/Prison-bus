// The shared team ride (backend src/rides.ts): a team that left a pad together rides ONE bus.
// One member's client is the bus's `owner` (whoever has the wheel, or had it last; the host at
// first): trip.js drives it there and sends snapshots; everyone else's trip.js follows them
// (sample()), so the same bus moves under all of them. The server hands out the wheel and relays.
// Teammates' feet go up the same way (sendPose) and are drawn by level/crewview.js.
// With no team, or the link lost, `active` is false and the player rides their own bus.
//
// The team's world (the depot job, the reports and prisoners, roadblocks, camps) is shared as
// facts: world(key, value) / claim(key, value) go to the server, which sends them to everyone
// (the sender too) in one order, and each module applies them through on(prefix, fn). They are
// kept here and replayed after a world reset (enter / replay).
// Still per player (the next multiplayer step): health, fighting hits, hunger, money, weather.
import { CREW } from './config.js'
import { net, rideRoom, roster } from './net.js'

const KEY = CREW.rejoinKey // sessionStorage: { team, room } while the page reloads into a ride
const now = () => performance.now() / 1000
const turn = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from))

// The owner's snapshots, replayed CREW.delay behind them on a playhead advanced by physics ticks,
// so the followed bus moves evenly whatever the network does.
function createBusBuffer() {
  let list = [] // { t (the owner's sim time), x, z, h, v, ... }
  let got = 0 // local time the newest arrived
  let head = null
  return {
    clear() {
      list = []
      head = null
    },
    push(s) {
      if (list.length && s.t <= list[list.length - 1].t) {
        if (list[list.length - 1].t - s.t < 5) return // late
        list = [] // the owner's clock restarted (their page reloaded)
        head = null
      }
      list.push(s)
      got = now()
      if (list.length > 40) list.shift()
    },
    get latest() {
      return list[list.length - 1] ?? null
    },
    // The bus `step` s further on, or null before anything has arrived.
    sample(step) {
      const last = list[list.length - 1]
      if (!last) return null
      const target = last.t + Math.min(now() - got, CREW.coast) - CREW.delay
      if (head === null || Math.abs(target - head) > 1) head = target
      else head += step * Math.min(1.5, Math.max(0.5, 1 + (target - head) * 2))
      while (list.length > 2 && list[1].t <= head) list.shift()
      const a = list[0]
      const b = list[1]
      if (b && head <= b.t) {
        const k = Math.max(0, (head - a.t) / (b.t - a.t))
        const mix = (p, q) => p + (q - p) * k
        return { ...b, x: mix(a.x, b.x), z: mix(a.z, b.z), h: a.h + turn(a.h, b.h) * k, v: mix(a.v, b.v), yr: mix(a.yr, b.yr), st: mix(a.st, b.st), thr: mix(a.thr, b.thr), rpm: mix(a.rpm, b.rpm) }
      }
      // Past the newest: carry on along its heading for a moment, then hold.
      const s = b ?? a
      const over = Math.max(0, head - s.t)
      const t = Math.min(over, CREW.coast)
      const h = s.h - s.yr * t
      return { ...s, x: s.x + Math.sin(h) * s.v * t, z: s.z + Math.cos(h) * s.v * t, h, v: over > CREW.coast ? 0 : s.v }
    },
  }
}

export function createCrew({ toast }) {
  let wired = null
  let info = null // the server's rideState
  let team = '' // the ride we are on ("" = none: alone, or back in the lobby)
  let rejoining = null // { until }: back from a reload, asking for our place
  const poses = new Map() // sessionId -> { f, x, y, z, yaw, speed, seat, hide, ready, at }
  const buffer = createBusBuffer()
  let onOp = null
  const facts = new Map() // key -> { v, by }
  const handlers = [] // [prefix, fn(rest of the key, value, mine, by)]
  let live = false // the workshop world is set up: facts are applied as they come
  let size = 0 // the team's size at departure (0 = alone)
  let poseAt = 0
  let busAt = 0
  let claimAt = 0

  const send = (type, payload) => {
    try {
      wired?.send(type, payload)
    } catch {
      // Gone meanwhile.
    }
  }
  const me = () => net.sessionId
  const active = () => !!team && !!wired && net.connected && info?.team === team
  const nameOf = (sid) => roster()?.get(sid)?.username || 'Your teammate'
  const mates = () => (active() ? info.members.filter((sid) => sid !== me()) : [])

  function apply(k) {
    const f = facts.get(k)
    if (!live || !f) return
    for (const [prefix, fn] of handlers) if (k.startsWith(prefix)) fn(k.slice(prefix.length), f.v, f.by === me(), f.by)
  }
  function take(f) {
    if (typeof f?.k !== 'string') return
    facts.set(f.k, { v: f.v, by: f.by })
    apply(f.k)
  }

  function onState(next) {
    const prev = info
    info = next
    if (rejoining && next.team === team) rejoining = null
    if (!prev || prev.team !== next.team || prev.owner !== next.owner) buffer.clear()
    if (!team || prev?.team !== team || next.team !== team) return
    for (const sid of prev.members) {
      if (next.members.includes(sid)) continue
      poses.delete(sid)
      if (!next.waiting) toast(`${nameOf(sid)} left the ride.`)
    }
  }

  function wire(room) {
    if (wired === room) return
    const lost = !!wired && !!team && info?.team === team && !rejoining
    wired = room
    info = null
    poses.clear()
    buffer.clear()
    if (lost) {
      team = ''
      toast('Lost the connection to your team: you are driving your own bus now.', 'bad')
    }
    if (!room) return
    room.onMessage('rideState', onState)
    room.onMessage('crew', (m) => poses.set(m.id, { ...m, at: now() }))
    room.onMessage('bus', (s) => buffer.push(s))
    room.onMessage('busOp', (m) => onOp?.(m.op, m.a, m.b))
    room.onMessage('world', take)
    room.onMessage('worldAll', (list) => list.forEach(take))
    if (rejoining) send('rideRejoin', { team })
  }

  // Back from a reload into a ride (Quick Mode's road length).
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) || 'null')
    sessionStorage.removeItem(KEY)
    if (saved?.team) {
      team = saved.team
      size = saved.size | 0
      rejoining = { until: now() + CREW.rejoinFor }
    }
  } catch {
    // No session storage.
  }

  return {
    get active() {
      return active()
    },
    // Someone else's client drives the bus: follow it.
    get following() {
      return active() && !!info.owner && info.owner !== me()
    },
    // A teammate holds the driver's seat.
    get wheelTaken() {
      return active() && !!info.wheel && info.wheel !== me()
    },
    get waitingToRejoin() {
      return !!rejoining
    },
    mates,
    nameOf,
    pose(sid) {
      const p = poses.get(sid)
      return p && now() - p.at < CREW.stale ? p : null
    },
    seatTaken(i) {
      return mates().some((sid) => this.pose(sid)?.seat === i)
    },
    // The pad's bus left with us (team.js depart), `members` strong.
    start(id, members = 0) {
      team = id || ''
      size = team ? members : 0
      facts.clear()
      live = false
      poses.clear()
      buffer.clear()
      },
    // Back in the lobby: the server drops us from the ride when our status says so.
    leave() {
      team = ''
      size = 0
      live = false
      facts.clear()
      rejoining = null
      poses.clear()
      buffer.clear()
      },
    // About to reload the page mid-departure: keep our place.
    park() {
      if (!team || !wired) return
      try {
        sessionStorage.setItem(KEY, JSON.stringify({ team, room: rideRoom(), size }))
      } catch {
        return
      }
      send('ridePark')
    },
    // Why the order cannot be accepted yet (everyone has to be on the bus), or null.
    blocker() {
      if (rejoining) return 'Getting your team back together...'
      if (!active()) return null
      if (info.wheel !== me()) return 'Taking the wheel...'
      if (info.waiting) return `Waiting for ${info.waiting === 1 ? 'a teammate' : `${info.waiting} teammates`} to arrive.`
      const late = mates().filter((sid) => !this.pose(sid)?.ready)
      if (late.length) return `Waiting for ${late.map(nameOf).join(', ')}: finish the depot job and get on the bus.`
      return null
    },
    // Sitting in the driver's seat (true, every frame there: asked until it is ours) / up from it.
    claimWheel(take) {
      if (!active()) return
      if (take) {
        if (info.wheel === me() || now() - claimAt < 0.5) return
        claimAt = now()
      } else claimAt = 0
      send('wheel', { take })
    },
    // --- The shared world ---
    // A number the whole team agrees on (the police stations' prisoners), 0 when alone.
    get seed() {
      let n = 0
      for (let i = 0; i < team.length; i++) n = (Math.imul(n, 31) + team.charCodeAt(i)) | 0
      return team ? (n >>> 1) || 1 : 0
    },
    // How many share a pot: those still in the ride (the departing size if the link is gone).
    get shares() {
      return Math.max(1, active() ? info.members.length : size)
    },
    on(prefix, fn) {
      handlers.push([prefix, fn])
    },
    // Tell the team (false = alone: nothing sent). claim: only if nobody holds the key.
    world(k, v = 1, claim = false) {
      if (!active()) return false
      send('world', { k, v, claim })
      return true
    },
    claim(k, v = 1) {
      return this.world(k, v, true)
    },
    // The workshop world has just been reset for this ride: apply what the team already did.
    enter() {
      live = true
      this.replay()
    },
    replay(prefix = '') {
      for (const k of [...facts.keys()]) if (k.startsWith(prefix)) apply(k)
    },
    // --- The bus ---
    get busLatest() {
      return buffer.latest
    },
    sample: (step) => buffer.sample(step),
    // A change a follower made to the shared bus (fuel, repairs): the owner applies it too.
    sendOp(op, a = 0, b = 0) {
      if (active()) send('busOp', { op, a, b })
    },
    onOp(fn) {
      onOp = fn
    },
    // Per frame on a ride: snapshot() = the bus (if we own it), feet() = our pose.
    update(snapshot, feet) {
      if (rejoining && now() > rejoining.until) {
        rejoining = null
        team = ''
        toast("Couldn't get back to your team: you are driving your own bus.", 'bad')
      }
      if (!active() || !mates().length) return
      const t = now()
      if (t - poseAt >= 1 / CREW.poseHz) {
        poseAt = t
        send('crew', feet())
      }
      if (info.owner === me() && t - busAt >= 1 / CREW.busHz) {
        const s = snapshot()
        if (!s) return
        busAt = t
        send('bus', s)
      }
    },
    // Every frame, lobby or road: follow the room.
    wire() {
      const room = net.connected ? net.room : null
      if (room !== wired) wire(room)
    },
  }
}
