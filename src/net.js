// Colyseus link to ../Prison-bus-backend (room "world").
// Saving: a signed-in player's save of record is on the server. On join it answers `progress`
// (the stored save: economy.hydrate), `noProgress` { persisted } (persisted: a new account, whose
// first save is this tab's guest progress; otherwise a guest or no database: nothing is sent)
// or `serverError` (the save could not be read: never overwrite it). From then on
// economy.snapshot() is sent as `saveProgress` whenever it changed, at most every NET.saveEvery s,
// and when the tab hides or closes. The server's save is the only one: none is kept in the
// browser, so guests and offline play lose their progress when the page is closed or reloaded.
// Presence: this player's lobby pose, held item, Bloxity look and emote go up; the roster and the
// leaderboards come down.
// Identity: a signed-in player sends their Boxity game token; the server verifies it with Boxity
// and uses only the account id it gets back.
// Never throws and never blocks play: with no server (or an unreachable one) the game runs
// unsaved and keeps trying to connect.
import { Client } from '@colyseus/sdk'
import { CREW, DEV_MODE, NET, SERVER_URL } from './config.js'
import { addPlaytime, claimFor, hydrate, snapshot } from './economy.js'
import {
  authState,
  boxityEnv,
  canResolveServer,
  getEquippedAvatar,
  getOutfitKey,
  getProportions,
  getToken,
  launchRoomId,
  locateRoom,
  onEnvironmentChanged,
  playerInRoom,
  playerJoined,
  resolveServerEndpoint,
  subscribeAuth,
  updateRoom,
} from './bloxity.js'

export const net = {
  room: null,
  connected: false,
  saving: false, // the server answered and stores this player's saves
  replaced: false, // this account joined elsewhere: this tab stays offline
  leaderboard: null, // { boards: { wins, escapes: [{ name, value }] }, ranks: { wins, escapes } }
  get sessionId() {
    return this.room?.sessionId ?? null
  },
}

// --- Identity ----------------------------------------------------------------
// Signed-in players use their Bloxity id and send their game token (the server believes only the
// token); everyone else a per-browser guest id (never saved).
// Dev mode (no SDK) plays as a per-browser signed-in dev id, so a local server with Mongo keeps
// its progress.
function storedId(key, make) {
  try {
    let id = localStorage.getItem(key)
    if (!id) localStorage.setItem(key, (id = make()))
    return id
  } catch {
    return make()
  }
}
const rand = () => Math.random().toString(36).slice(2, 8)
const GUEST = storedId('prisonbus.guest', () => `guest-${rand()}`)
const DEV = DEV_MODE ? storedId('prisonbus.dev', () => `dev-${rand()}`) : ''

function identity() {
  if (DEV) return { userId: DEV, username: `Dev ${DEV.slice(4)}` }
  const u = authState.user
  const id = u && (u._id || u.id || u.userId || u.uid)
  if (!id) return { userId: GUEST, username: authState.guest?.displayName || authState.guest?.username || 'Guest' }
  return { userId: String(id), username: String(u.displayName || u.username || u.name || 'Player'), token: getToken() }
}

function send(type, payload) {
  try {
    net.room?.send(type, payload)
  } catch (err) {
    console.warn('[net] send failed', type, err)
  }
}

// --- Saving ------------------------------------------------------------------
let lastSaved = ''
let savedAt = 0
let sentId = '' // identity the server currently attributes saves to
let loadedId = '' // identity whose save this tab has already taken

export function saveNow() {
  if (!net.connected || !net.saving) return
  const json = JSON.stringify(snapshot())
  if (json === lastSaved) return
  lastSaved = json
  savedAt = performance.now()
  send('saveProgress', JSON.parse(json))
}

function onProgress(doc) {
  net.saving = true
  lastSaved = ''
  // A reconnect under the same identity: this tab is newer than the stored save (it may hold
  // changes not sent yet), so push it rather than load over it.
  if (loadedId !== sentId && doc) {
    loadedId = sentId
    hydrate(doc, sentId)
  }
  saveNow()
}
function onNoProgress(msg) {
  net.saving = !!msg?.persisted
  if (!net.saving) return
  loadedId = sentId
  lastSaved = ''
  claimFor(sentId)
  saveNow()
}

// --- Leaderboards ------------------------------------------------------------
const boardListeners = new Set()
export function onLeaderboard(fn) {
  boardListeners.add(fn)
  return () => boardListeners.delete(fn)
}

// --- Presence (remotePlayers.js) ----------------------------------------------
// The latest of each also rides on the join options, so a (re)join shows up right away.
const AVATAR_MAX = 3000 // backend AVATAR_MAX_LEN
// This player's look (signed in or guest) as JSON { equipped, proportions, outfitKey }: ids only,
// the others build the asset URLs themselves. "" = the default character.
function avatarJson() {
  const equipped = getEquippedAvatar()
  if (!equipped) return ''
  try {
    const json = JSON.stringify({ equipped, proportions: getProportions(), outfitKey: getOutfitKey() })
    return json.length <= AVATAR_MAX ? json : ''
  } catch {
    return ''
  }
}

const pose = { x: 0, y: 0, z: 0, yaw: 0, speed: 0 }
const status = { onRoad: false, held: '' }
let poseKey = ''
let poseAt = 0
let statusKey = ''
let sentAvatar = ''
const round = (v) => Math.round(v * 100) / 100

// This player's feet in the lobby: at most NET.poseHz a second, nothing while it stands still.
export function sendPose(x, y, z, yaw, speed) {
  pose.x = round(x)
  pose.y = round(y)
  pose.z = round(z)
  pose.yaw = round(yaw)
  pose.speed = round(speed)
  if (!net.connected) return
  const now = performance.now()
  if (now - poseAt < 1000 / NET.poseHz) return
  const key = `${pose.x}|${pose.y}|${pose.z}|${pose.yaw}|${pose.speed}`
  if (key === poseKey) return
  poseKey = key
  poseAt = now
  send('pose', pose)
}
// Away on a ride, and the item in hand: sent when it changes.
export function sendStatus(onRoad, held) {
  status.onRoad = onRoad
  status.held = held || ''
  if (!net.connected) return
  const key = `${status.onRoad}|${status.held}`
  if (key === statusKey) return
  statusKey = key
  send('status', status)
}
// The Bloxity look changed (customizer, sign-in/out): send it if it differs.
export function syncAvatar() {
  if (!net.connected) return
  const avatar = avatarJson()
  if (avatar === sentAvatar) return
  sentAvatar = avatar
  send('setAvatar', { avatar })
}
// A Boxity emote picked or stopped (''): the server relays it in the roster.
export function sendEmote(id) {
  send('emote', { id })
}
// Everyone in the room (sessionId -> roster entry), null when offline.
export const roster = () => (net.connected ? net.room?.state?.players ?? null : null)

// "X joined you" / "you joined X": who was already here, and who arrives later.
let seen = null // session ids reported in this room; null = not looked yet
function reportRoommates() {
  const players = roster()
  if (!players?.get(net.sessionId)) return // not synced yet
  const first = !seen
  seen ??= new Set()
  players.forEach((p, id) => {
    if (id === net.sessionId || seen.has(id) || !p.username) return
    seen.add(id)
    if (first) playerInRoom(p.username)
    else playerJoined(p.username)
  })
}

// --- Rewarded ads -----------------------------------------------------------
// The server checks the single-use token with Boxity; resolves true only if it was accepted.
const rewards = new Map() // nonce -> resolve
let nonce = 0
function settleReward(id, ok) {
  rewards.get(id)?.(ok)
  rewards.delete(id)
}
export function verifyReward(rewardToken, placement) {
  if (!net.connected) return Promise.resolve(false)
  const id = ++nonce
  return new Promise((resolve) => {
    rewards.set(id, resolve)
    setTimeout(() => settleReward(id, false), 10000)
    send('adReward', { rewardToken, placement, nonce: id })
  })
}

// --- Connection --------------------------------------------------------------
let onReplaced = null

function attach(room) {
  net.room = room
  net.connected = true
  seen = null
  room.onMessage('adResult', (msg) => settleReward(msg?.nonce, msg?.ok === true))
  room.onMessage('progress', onProgress)
  room.onMessage('noProgress', onNoProgress)
  room.onMessage('serverError', () => {
    // The save exists but could not be read: never overwrite it.
    net.saving = false
    console.warn('[net] server could not read the saved progress; not saving to it this session')
  })
  room.onMessage('leaderboard', (msg) => {
    net.leaderboard = msg
    for (const fn of boardListeners) fn(msg)
  })
  // The SDK resumed a dropped session. Messages queued meanwhile may have been dropped, so send
  // the current state again.
  room.onReconnect?.(() => {
    lastSaved = poseKey = statusKey = ''
    saveNow()
    send('pose', pose)
    sendStatus(status.onRoad, status.held)
  })
  room.onLeave((code) => {
    if (net.room !== room) return
    net.room = null
    net.connected = false
    net.saving = false
    for (const id of [...rewards.keys()]) settleReward(id, false)
    updateRoom('')
    if (code === NET.replacedCode) {
      // Rejoining would evict the other tab, which would then evict this one, and so on.
      net.replaced = true
      onReplaced?.()
      return
    }
    // Resolve again rather than rejoin the old endpoint: that is how players move off a pod being
    // replaced. Keep trying; play is unaffected meanwhile.
    setTimeout(connect, NET.rejoin * 1000)
  })
}

export const hasServer = () => !!(SERVER_URL || canResolveServer())

// The ?roomId= this page was opened with (Open Rooms Join / friend invite): tried on the first
// connect only, then normal matchmaking.
let launchRoom = savedRideRoom() || launchRoomId()
// A reload on the way into a team ride goes back to the team's room (crew.js).
function savedRideRoom() {
  try {
    return JSON.parse(sessionStorage.getItem(CREW.rejoinKey) || 'null')?.room || ''
  } catch {
    return ''
  }
}
let roomRef = '' // the current room, as launchRoom takes it
export const rideRoom = () => roomRef
async function joinLaunchRoom(options) {
  const id = launchRoom
  launchRoom = ''
  if (!id) return null
  try {
    if (SERVER_URL) return { room: await new Client(SERVER_URL).joinById(id.split('~').pop(), options), relay: '' }
    const at = await locateRoom(id)
    if (at) return { room: await new Client(at.endpoint).joinById(at.roomId, options), relay: at.relayRoomId }
  } catch (err) {
    console.info('[net] the invited room is gone or full; matchmaking instead', err?.message ?? err)
  }
  return null
}

// Deployed builds ask the matchmaker on every connect (a new Client per endpoint, each is pinned to
// one pod). userId lets it reuse this player's seat on retries; guest/dev ids are not Bloxity ids.
async function joinAnyRoom(options) {
  if (SERVER_URL) return { room: await new Client(SERVER_URL).joinOrCreate('world', options), relay: '' }
  playUrl = boxityEnv().playUrl
  const { endpoint, relayRoomId } = await resolveServerEndpoint(/^(guest|dev)-/.test(options.userId) ? undefined : options.userId)
  return { room: await new Client(endpoint).joinOrCreate('world', options), relay: relayRoomId }
}

let playUrl = '' // the matchmaker the current room came from
let connecting = false
let retryIn = NET.retry // s: backoff while the matchmaker / server can't be reached
async function connect() {
  if (!hasServer() || connecting || net.connected) return
  connecting = true
  try {
    const id = identity()
    sentId = id.userId
    sentAvatar = avatarJson()
    statusKey = `${status.onRoad}|${status.held}`
    poseKey = ''
    const options = { ...id, avatar: sentAvatar, pose, status }
    const { room, relay } = (await joinLaunchRoom(options)) ?? (await joinAnyRoom(options))
    retryIn = NET.retry
    attach(room)
    // Signed in or out while the join was in flight.
    if (identity().userId !== sentId) identityChanged()
    // relay~room lets an invited friend join this exact room through its pod's relay (bloxity.js locateRoom).
    roomRef = relay ? `${relay}~${room.roomId}` : room.roomId
    updateRoom(roomRef)
  } catch (err) {
    console.info(`[net] could not reach the server (retrying in ${retryIn}s); progress is not being saved`, err?.message ?? err)
    setTimeout(connect, retryIn * 1000)
    retryIn = Math.min(retryIn * 2, NET.retryMax)
  } finally {
    connecting = false
  }
}

// A sign-in / sign-out (or a name change) while connected.
function identityChanged() {
  const id = identity()
  syncAvatar() // the others see the new look
  if (id.userId === sentId) return send('identify', { username: id.username }) // a name change
  saveNow() // under the old id, before switching
  net.saving = false
  sentId = id.userId
  send('identify', id)
}

// replaced(): called once if this account joins somewhere else and this tab is dropped.
export function initNet({ replaced } = {}) {
  onReplaced = replaced ?? null
  // Playtime ticks once a second while the tab is visible; a changed save goes out every so often.
  setInterval(() => {
    reportRoommates()
    if (document.hidden) return
    addPlaytime(1)
    if (performance.now() - savedAt >= NET.saveEvery * 1000) saveNow()
  }, 1000)
  window.addEventListener('pagehide', () => {
    saveNow()
    // Leave on purpose, so no stand-in lingers in the others' lobby while the server waits for a
    // reconnect. A page restored from the back/forward cache rejoins (onLeave).
    net.room?.leave()?.catch?.(() => {})
  })
  document.addEventListener('visibilitychange', () => document.hidden && saveNow())
  if (!hasServer()) return console.info('[net] no server configured; progress is not saved')
  // The platform switched environment (e.g. to stage): leave, and resolve against the new one.
  onEnvironmentChanged(() => {
    if (!SERVER_URL && net.room && boxityEnv().playUrl !== playUrl) net.room.leave()?.catch?.(() => {})
  })
  // The first ready call connects; later ones are sign-in / sign-out.
  subscribeAuth((s) => {
    if (!s.ready) return
    if (net.connected) return identityChanged()
    if (net.replaced) {
      if (identity().userId === sentId) return
      net.replaced = false // a different account: free to connect again
    }
    void connect()
  })
}
