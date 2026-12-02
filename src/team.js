// Team pads: the lobby's bus pads, as the game server runs them (backend src/pads.ts), so everyone
// in the room sees the same teams. The lobby reports which pad the player stands on (stand(i)); we
// tell the server (enterPad / leavePad), and everything drawn about the pads (boards, the JOIN card,
// the team list) comes from the room state.
//
//   open      -> the first player on it hosts: the Create Lobby panel opens for them (onHost)
//   setup     -> OKAY (create): the team is open to join until the bus leaves
//   count     -> others standing on it get the JOIN card (join); stepping off leaves the team at any
//                time, nobody can be kicked, and the host leaving passes the team on
//   departed  -> everyone in the team gets `depart` (onDepart) and rides; the bay waits for a new bus
//
// Without a server (offline, or still connecting) the player's own pad runs the same flow locally,
// solo. Never throws.
import { LOBBY_SETUP } from './config.js'
import * as bloxity from './bloxity.js'
import { net, roster } from './net.js'
import { PAD_X } from './lobby/pads.js'

const S = LOBBY_SETUP
const REFUSED = {
  setup: (b) => `${b.hostName || 'Someone'} is setting up this bus. Wait for them to open it, or try another pad.`,
  full: () => 'That team is full.',
  friends: () => "That team is Friends Only: you're not on the host's friends list.",
  busy: () => 'Finish your ride first.',
  departed: () => 'That bus has just left. The next one is on its way.',
}

// onHost(i): this player now hosts pad i (open the Create Lobby panel); onHostEnd(): that setup is
// over without OKAY (close the panel); onDepart({ pad, team, mode, members }): the bus left with us.
export function createTeam({ toast, onHost, onHostEnd, onDepart }) {
  let room = null
  let clockOffset = 0 // server time - local time
  const now = () => Date.now() + clockOffset

  // Offline pads (and the shape every caller reads).
  const emptyPad = () => ({ phase: 'open', host: '', hostName: '', max: 4, count: 0, mode: 'normal', friendsOnly: false, departAt: 0, cancelAt: 0 })
  const local = PAD_X.map(emptyPad)

  let standing = -1 // pad the player stands on (from the lobby), -1 = none
  let blocked = -1 // refused / cancelled / left here: step off before trying again
  let joined = -1 // pad whose team we are in
  let host = false // ...as its host
  let hostOpen = false // the Create Lobby panel is up for `joined`
  let sawSetup = false // the room state has shown our pad in setup since the panel opened
  let sawIn = false // the roster has shown us in `joined`'s team
  let joinedAt = 0
  let riding = false // departed: nothing in the lobby counts until landed()
  let told = -1 // pad whose "being set up" toast was shown while standing on it

  const online = () => !!room && net.connected
  const send = (type, payload) => {
    try {
      room?.send(type, payload)
    } catch {
      // Gone meanwhile: the room's onLeave puts us back on the local flow.
    }
  }

  function pad(i) {
    if (!online()) return local[i]
    return room.state?.pads?.[i] ?? local[i]
  }
  // The names in pad i's team, host first.
  function members(i) {
    if (!online()) return local[i].count ? [bloxity.displayName()] : []
    const b = pad(i)
    const out = []
    roster()?.forEach((p, sid) => {
      if (p.pad !== i) return
      const entry = { name: p.username || 'Player', me: sid === net.sessionId, host: sid === b.host }
      if (entry.host) out.unshift(entry)
      else out.push(entry)
    })
    return out
  }

  function openHost(i) {
    host = true
    hostOpen = true
    sawSetup = false
    onHost?.(i)
  }
  function endHost() {
    if (!hostOpen) return
    hostOpen = false
    onHostEnd?.()
  }
  function reset() {
    endHost()
    joined = -1
    host = false
    sawIn = false
  }
  function joinedPad(i, asHost) {
    joined = i
    host = asHost
    sawIn = false
    joinedAt = Date.now()
  }

  // --- Room wiring -----------------------------------------------------------------------
  let wired = null
  function wire(r) {
    if (wired === r) return
    wired = r
    room = r
    reset()
    for (let i = 0; i < local.length; i++) local[i] = emptyPad()
    if (!r) return
    r.onMessage('padJoined', (m) => {
      if (riding) return
      joinedPad(m.pad, !!m.host)
      if (joined !== standing) return void send('leavePad') // stepped off meanwhile
      if (host) openHost(joined)
    })
    r.onMessage('padRefused', (m) => {
      blocked = m.pad
      toast((REFUSED[m.reason] ?? (() => "You can't join that team."))(pad(m.pad)), 'bad')
    })
    r.onMessage('padCancelled', (m) => {
      reset()
      blocked = m.pad
      if (m.reason === 'timeout') toast('Lobby closed: step off the pad and back on to try again.', 'bad')
    })
    r.onMessage('depart', (m) => depart(m))
    // A rejoin while standing on a pad: ask again.
    if (standing >= 0 && standing !== blocked && !riding) enter(standing)
  }

  function depart(m) {
    if (riding) return
    riding = true
    reset()
    standing = -1
    onDepart?.({ pad: m.pad | 0, team: m.team || '', mode: S.modes[m.mode] ? m.mode : 'normal', members: Array.isArray(m.members) ? m.members : [] })
  }

  // --- Actions ----------------------------------------------------------------------------
  // Step onto pad i: host an open pad; a team that is counting down is joined from the JOIN card.
  function enter(i) {
    if (i === blocked || riding) return
    const b = pad(i)
    if (b.phase === 'count') return // the JOIN card asks first
    if (b.phase === 'setup') {
      if (told !== i) toast(REFUSED.setup(b), 'bad')
      told = i
      return
    }
    if (b.phase !== 'open') return
    if (online()) return send('enterPad', { pad: i })
    // Offline: my own pad, me as its host.
    local[i] = { ...emptyPad(), phase: 'setup', host: 'me', hostName: bloxity.displayName(), count: 1, cancelAt: now() + S.setupTime * 1000 }
    joinedPad(i, true)
    openHost(i)
  }

  function leave() {
    if (joined < 0) return
    const i = joined
    reset()
    blocked = i
    if (online()) send('leavePad')
    else local[i] = emptyPad()
  }

  return {
    pad,
    members,
    now,
    get joined() {
      return joined
    },
    get isHost() {
      return host
    },
    get standing() {
      return standing
    },
    get online() {
      return online()
    },
    // The JOIN card shows for this pad (-1 = none): standing on a team counting down, not in it.
    get offer() {
      if (riding || standing < 0 || joined === standing || standing === blocked) return -1
      return pad(standing).phase === 'count' ? standing : -1
    },
    // The lobby's pad detection: i = the pad the player stands on, -1 = none.
    stand(i) {
      if (riding || i === standing) return
      if (joined >= 0 && joined === standing) leave()
      standing = i
      if (i !== blocked) blocked = -1
      if (i !== told) told = -1
      if (i >= 0) enter(i)
    },
    // JOIN on the card.
    join() {
      const i = standing
      if (i < 0 || joined === i || i === blocked || riding) return
      if (!online()) return
      send('enterPad', { pad: i })
    },
    // LEAVE on the team card: out of the team, and the pad waits until the player steps off.
    leave,
    // The host's OKAY: { max, mode, friendsOnly }. Friends Only sends the host's friend ids.
    async create(opts) {
      const i = joined
      if (i < 0 || !host) return
      hostOpen = false
      let friends = []
      if (opts.friendsOnly && online()) friends = (await bloxity.getFriends()).map((f) => String(f?._id ?? f?.id ?? f?.userId ?? '')).filter(Boolean)
      if (joined !== i) return // stepped off while the friends list loaded
      const msg = { max: opts.max, mode: opts.mode, friendsOnly: !!opts.friendsOnly, friends }
      if (online()) return send('createLobby', msg)
      const solo = opts.max <= 1
      Object.assign(local[i], { phase: 'count', max: opts.max, mode: opts.mode, friendsOnly: !!opts.friendsOnly, cancelAt: 0, departAt: now() + (solo ? S.fullCountdown : S.countdown) * 1000 })
    },
    // The host's EXIT: the pad is free again; the player must step off before it opens again.
    cancel() {
      const i = joined
      if (i < 0) return
      reset()
      blocked = i
      if (online()) send('cancelLobby')
      else local[i] = emptyPad()
    },
    // Back in the lobby after a ride.
    landed() {
      riding = false
      standing = -1
      blocked = -1
      told = -1
      reset()
    },
    update() {
      if (net.room !== wired) wire(net.connected ? net.room : null)
      if (online() && room.state?.serverTime) clockOffset = room.state.serverTime - Date.now()
      // An offline bay comes back once its bus has gone.
      for (let i = 0; i < local.length; i++) if (local[i].phase === 'departed' && now() >= local[i].departAt) local[i] = emptyPad()
      if (riding || joined < 0) return
      if (online()) {
        // Our team's pad changed under us (the server reset it, the setup timed out...). `padJoined`
        // can arrive before the state patch that shows us in the team: give it a moment.
        const b = pad(joined)
        const mine = roster()?.get(net.sessionId)
        const settled = Date.now() - joinedAt > 1500
        if (mine?.pad === joined) {
          sawIn = true
          host = b.host === net.sessionId
        }
        if (hostOpen) {
          if (b.phase === 'setup' && b.host === net.sessionId) sawSetup = true
          else if (sawSetup || settled) endHost()
        }
        if (mine && mine.pad !== joined && (sawIn || settled)) {
          const i = joined
          reset()
          blocked = i
        }
        return
      }
      // Offline timers.
      const b = local[joined]
      if (b.phase === 'setup' && now() >= b.cancelAt) {
        const i = joined
        reset()
        blocked = i
        local[i] = emptyPad()
        toast('Lobby closed: step off the pad and back on to try again.', 'bad')
      } else if (b.phase === 'count' && now() >= b.departAt) {
        const i = joined
        const mode = b.mode
        local[i] = { ...emptyPad(), phase: 'departed', departAt: now() + S.departedTime * 1000 }
        depart({ pad: i, team: '', mode, members: [bloxity.displayName()] })
      }
    },
  }
}
