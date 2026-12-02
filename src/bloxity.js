// The Bloxity (Legion) SDK facade. Every SDK call goes through here. Nothing
// here may throw when the SDK is missing: a blocked sdk.bloxity.io leaves the
// game fully playable on the default avatar and keyboard controls.
// Docs: https://docs.bloxity.io/#html5
//
// What Boxity draws itself (menu, chat, emote wheel, avatar editor, invites,
// leaderboard trophy, sign-in, ads) the game never draws: it only feeds them.
import { AD_SCREENS, GAME_SLUG, GAME_TITLE, LEADERBOARDS, SETTINGS, DEV_MODE, coerceSetting } from './config.js'

export function sdk() {
  if (DEV_MODE) return null
  return (typeof window !== 'undefined' && window.Legion && window.Legion.SDK) || null
}

// Runs an SDK call; `fallback` when the SDK is missing, the method doesn't exist or it throws.
function call(fn, fallback = null) {
  const SDK = sdk()
  if (!SDK) return fallback
  try {
    return fn(SDK) ?? fallback
  } catch (err) {
    console.warn('[bloxity] call failed', err)
    return fallback
  }
}

// --- Environment ----------------------------------------------------------
// The platform tells the game where it runs (prod / stage / local); the game never works it out
// from a hostname. This is the only place Boxity URLs come from.
const PROD = {
  env: 'prod',
  apiUrl: 'https://api.bloxity.io',
  playUrl: 'https://play.bloxity.io',
  portalUrl: 'https://bloxity.io',
  staticUrl: 'https://static.bloxity.io',
}
export function boxityEnv() {
  const told = call((S) => S.environment?.()) ?? (typeof window !== 'undefined' ? window.BLOXITY_ENV : null)
  return told?.apiUrl ? { ...PROD, ...told } : PROD
}

// --- State --------------------------------------------------------------
export const settings = {}
for (const key of Object.keys(SETTINGS)) settings[key] = coerceSetting(key, SETTINGS[key].def)

// `user` is only written from onUserChanged (re-reading getUser()). `ready`
// flips once auth has settled so the signed-in avatar load isn't pre-empted.
export const authState = { ready: false, user: null, guest: null }

let latestEquipped = null
let latestProportions = null
const unsubscribers = []

// One listener set per portal event; each subscribe returns an unsubscribe.
function channel() {
  const fns = new Set()
  return {
    on(fn) {
      fns.add(fn)
      return () => fns.delete(fn)
    },
    emit(...args) {
      for (const fn of fns) {
        try {
          fn(...args)
        } catch (err) {
          console.warn('[bloxity] listener threw', err)
        }
      }
    },
  }
}
const avatarChannel = channel()
const proportionChannel = channel()
const authChannel = channel()
const settingChannel = channel()
const respawnChannel = channel()
const emoteChannel = channel()
const pointerLockChannel = channel()
const adBreakChannel = channel()
const chatChannel = channel()
const badgeChannel = channel()
const envChannel = channel()

// Fires on any customizer change (may fire twice: optimistic, then confirmed; keep handlers
// idempotent).
export const onAvatarChanged = avatarChannel.on
export const onProportionsChanged = proportionChannel.on
export const onSetting = settingChannel.on // fn(key, value), already coerced
export const onRespawnRequest = respawnChannel.on // the portal menu's Reset Character
export const onEmote = emoteChannel.on // fn(emoteId), '' = stop
export const onPointerLockChanged = pointerLockChannel.on // fn(locked)
export const onAdBreak = adBreakChannel.on // fn(active): pause and mute while true
export const onChatMessage = chatChannel.on // fn(ChatMessage)
export const onBadgeEarned = badgeChannel.on // fn(badge)
export const onEnvironmentChanged = envChannel.on // fn(environment)
export function subscribeAuth(fn) {
  const off = authChannel.on(fn)
  fn(authState)
  return off
}

// --- Auth ---------------------------------------------------------------
// The SDK fires onUserChanged immediately with a null user, then again once the
// portal handshake answers; a null user only settles auth after a grace period.
const GUEST_SETTLE_MS = 2500
let settleTimer = null

function settleAuth() {
  settleTimer = null
  if (authState.ready) return
  authState.ready = true
  authChannel.emit(authState)
}

function onUser() {
  const user = call((S) => S.auth.getUser())
  latestEquipped = null // a different account's equip event must not linger
  latestProportions = null

  if (user || authState.ready) {
    if (settleTimer) clearTimeout(settleTimer)
    settleTimer = null
    authState.ready = true
  } else if (!settleTimer) {
    settleTimer = setTimeout(settleAuth, GUEST_SETTLE_MS)
  }
  authState.user = user
  authState.guest = user ? null : call((S) => S.auth.getGuest?.())
  authChannel.emit(authState)
}

// The signed-in player's game token: the game server verifies it with Boxity. '' for guests.
export function getToken() {
  const token = call((S) => S.auth.getToken?.())
  return typeof token === 'string' ? token : ''
}

// Name for name tags and the intro.
export function displayName() {
  const u = authState.user
  if (u) return u.displayName || u.username || u.name || 'Player'
  const g = authState.guest
  if (g) return g.displayName || g.username || g.name || 'Guest'
  return sdk() ? 'Guest' : 'Offline'
}

// The player's Bloxity profile picture (user, else the guest's derived one) as an absolute
// http(s) URL, '' when there is none. Relative paths resolve against the CDN (staticUrl).
export function getPfp() {
  const raw = authState.user?.pfp || authState.guest?.pfp
  if (typeof raw !== 'string' || !raw) return ''
  try {
    const url = new URL(raw, boxityEnv().staticUrl)
    return /^https?:$/.test(url.protocol) ? url.href : ''
  } catch {
    return ''
  }
}

// The signed-in player's Bloxity friends ([] for guests, offline or a blocked SDK): a Friends Only
// team sends their ids to the game server, which lets only those accounts join (team.js).
export async function getFriends() {
  try {
    const list = await sdk()?.social?.getFriends?.()
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

// --- Init ---------------------------------------------------------------
let initialised = false

// Each feature is wired on its own: one the portal or an older SDK lacks must not take the
// others down with it.
function wire(name, fn) {
  const SDK = sdk()
  if (!SDK) return
  try {
    const off = fn(SDK)
    if (typeof off === 'function') unsubscribers.push(off)
  } catch (err) {
    console.warn(`[bloxity] ${name} unavailable`, err)
  }
}

function onPlayerEvent(event, data) {
  if (event === 'respawn_request') respawnChannel.emit()
  else if (event === 'play_emote' && typeof data === 'string') emoteChannel.emit(data)
  else if (event === 'stop_emote') emoteChannel.emit('')
  else if (event === 'pointer_lock_changed') pointerLockChannel.emit(!!data)
}

export function init() {
  if (initialised) return
  initialised = true

  if (!sdk()) {
    if (DEV_MODE) console.info('[bloxity] VITE_DEV_MODE=true: skipping SDK/CDN, running on the default avatar')
    else console.info('[bloxity] SDK not loaded: running offline on the default avatar')
    authState.ready = true
    authChannel.emit(authState)
    return
  }

  wire('init', (S) => void S.init({ gameSlug: GAME_SLUG }))
  // The emote button only appears over games that register, and has to be asked for at once.
  wire('emotes', (S) => void S.game.registerFeature('emotes'))
  wire('loadingStep', (S) => void S.game.loadingStep(`Loading ${GAME_TITLE}`))
  wire('player events', (S) => S.player.onEvent(onPlayerEvent))
  // Ad breaks can start at any time (a death, Boxity's menu): subscribe before anything else runs.
  wire('ad breaks', (S) => S.ads.onBreakStart(() => adBreakChannel.emit(true)))
  wire('ad breaks', (S) => S.ads.onBreakEnd(() => adBreakChannel.emit(false)))
  wire('ad screens', (S) => void S.ads.declareScreens(AD_SCREENS))
  // Declaring the boards is what puts the trophy button on the toolbar; the game server submits.
  wire('leaderboards', (S) => void S.leaderboard.define(LEADERBOARDS))
  wire('chat', (S) => S.chat.onMessage((m) => chatChannel.emit(m)))
  wire('badges', (S) => S.badges.onEarned((b) => badgeChannel.emit(b)))
  wire('environment', (S) => S.onEnvironmentChanged((e) => envChannel.emit(e)))

  for (const key of Object.keys(SETTINGS)) {
    wire(`setting ${key}`, (S) =>
      S.settings.listen(key, (raw) => {
        const next = coerceSetting(key, raw)
        if (settings[key] === next) return
        settings[key] = next
        settingChannel.emit(key, next)
      }),
    )
  }

  wire('avatar changes', (S) =>
    S.avatar.onAvatarChanged((equipped) => {
      // The event payload wins over getEquipped(), which can lag the event.
      if (equipped && typeof equipped === 'object') latestEquipped = equipped
      avatarChannel.emit()
    }),
  )
  wire('proportion changes', (S) =>
    S.avatar.onProportionsChanged((proportions) => {
      if (proportions && typeof proportions === 'object') latestProportions = proportions
      proportionChannel.emit()
    }),
  )

  wire('auth', (S) => S.auth.onUserChanged(onUser))
  if (!unsubscribers.length) {
    authState.ready = true
    authChannel.emit(authState)
  }
}

// --- Game lifecycle ---------------------------------------------------------
export function loadingStep(text) {
  call((S) => S.game.loadingStep(text))
}

let announcedFirstFrame = false

// Call once the scene has rendered: tells the portal loading is done.
export function notifyFirstFrame() {
  if (announcedFirstFrame) return
  announcedFirstFrame = true
  call((S) => S.game.loadingEnd())
  call((S) => S.settings.triggerAll?.()) // every system exists by now
}

// A ride (workshop and road) is a round of play; the lobby is between rounds.
let playing = false
export function setGameplay(on) {
  if (on === playing) return
  playing = on
  call((S) => (on ? S.game.gameplayStart() : S.game.gameplayEnd()))
}

// Reports the room this player is in ('' = not in a joinable room), so the portal's friend invites
// and the game page's Open Rooms land in it.
export function updateRoom(roomId) {
  call((S) => S.game.updateRoom(roomId))
}
// "X joined you" / "you joined X": the portal only shows them for friends.
export function playerJoined(name) {
  call((S) => S.game.playerJoined(name))
}
export function playerInRoom(name) {
  call((S) => S.game.playerInRoom(name))
}

export function teardown() {
  setGameplay(false)
  for (const off of unsubscribers.splice(0)) {
    try {
      off()
    } catch {
      // Tearing down anyway.
    }
  }
}

// --- Avatar accessors (null when the SDK is unavailable or the call throws) ---
// The signed-in player's, or the guest's, equipped ids.
export function getEquippedAvatar() {
  return latestEquipped ?? call((S) => S.avatar.getEquipped())
}

// { height, shoulderWidth, armLength, legOffsetX, torsoScaleX, neckHeight,
// headScale }, normalised around 1.0; loader.js applyProportions() consumes it.
export function getProportions() {
  const current = call((S) => S.avatar.getProportions())
  return latestProportions ? { ...current, ...latestProportions } : current
}

const urlOrNull = (url) => (typeof url === 'string' && url ? url : null)
// Skin texture URL with the worn face, shirt and pants already drawn on: mine, or another player's.
export const getSkinTextureUrl = () => urlOrNull(call((S) => S.avatar.getSkinTextureUrl?.()))
export const getSkinTextureUrlFor = (equipped) => urlOrNull(call((S) => S.avatar.getSkinTextureUrlFor?.(equipped)))
// Bone-attached accessory slots (hair ... shoes and whatever Boxity adds later), and their files.
export const getAccessorySlots = () => call((S) => S.avatar.getAccessorySlots?.())
export const getAccessoryUrls = (field, id) => call((S) => S.avatar.getAccessoryUrls?.(field, id))
// A custom character (worn through characterId) replaces the whole body.
export async function getCharacterFor(equipped) {
  try {
    return (await sdk()?.avatar.getCharacterFor?.(equipped)) ?? null
  } catch (err) {
    console.warn('[bloxity] custom character unavailable', err)
    return null
  }
}
export const characterAccessoryMatrix = (character, bone) => call((S) => S.avatar.characterAccessoryMatrix?.(character, bone))
// Platform character kit: one outfit key names a whole look. dressRig resolves null while the kit
// is off, and the caller draws the avatar by hand.
export const getOutfitKey = () => urlOrNull(call((S) => S.avatar.getOutfitKey?.()))
export const canDress = (key) => !!key && call((S) => S.character?.canDress?.(key), false) === true
export async function dressRig(options) {
  try {
    return (await sdk()?.character?.dress?.(options)) ?? null
  } catch (err) {
    console.warn('[bloxity] character kit failed', err)
    return null
  }
}

// --- Overhead chat ------------------------------------------------------------
// Puts the portal's bubble above `target` (a character's root). Returns { remove() } or null.
export function attachChatBubble(THREE, target, message) {
  return call((S) => S.chat.attachBubble(THREE, target, S.chat.bubbleText(message)))
}

// --- Ads ------------------------------------------------------------------------
export const adsAvailable = () => call((S) => S.ads?.isAvailable?.(), false) === true
// Never rejects. Reward only on status 'completed', and only after the server checks rewardToken.
export async function showRewardedAd(placement) {
  try {
    return (await sdk()?.ads?.showRewarded?.(placement)) ?? { status: 'disabled' }
  } catch (err) {
    console.warn('[bloxity] rewarded ad failed', err)
    return { status: 'error' }
  }
}
let adScreen = ''
// Which of the game's screens is showing: Boxity decides its banners from this.
export function setAdScreen(type) {
  if (type === adScreen) return
  adScreen = type
  call((S) => S.ads?.screen?.(type))
}

// --- Death screen -------------------------------------------------------------
// The portal's ads + countdown around the game's own death card. Outside Boxity (or if the SDK
// can't) the player may respawn at once.
export function openDeathScreen() {
  adScreen = '' // the death screen takes over: report ours again once it is gone
  const handle = call((S) => S.deathScreen?.show?.())
  return {
    onCountdown(fn) {
      try {
        if (handle) return void handle.onCountdown(fn)
      } catch (err) {
        console.warn('[bloxity] death countdown unavailable', err)
      }
      fn(0)
    },
    // true: the screen closed and the player may respawn now.
    respawn() {
      try {
        return handle ? handle.respawn() !== false : true
      } catch {
        return true
      }
    },
    // Closes it without a respawn.
    hide() {
      call((S) => S.deathScreen?.hide?.())
    },
  }
}

// --- Game server ------------------------------------------------------
// Bloxity hosting has no fixed socket URL: the matchmaker picks a pod with room (or wakes one) and
// the SDK returns its endpoint (the dev channel reaches the dev backend, prod the prod one). Each
// endpoint is pinned to one pod, so net.js builds a new Client per resolve. Parties and CrazyGames'
// "Play with friends" are seated by the matchmaker as long as joins go through it.
export function canResolveServer() {
  return typeof sdk()?.net?.resolveEndpoint === 'function'
}
// { endpoint, relayRoomId }: relayRoomId is the matchmaker relay pinning the pod (the endpoint is
// {playUrl}/v1/ws/<relayRoomId>). Rejects (net.js retries with backoff) when the matchmaker can't answer.
export async function resolveServerEndpoint(userId) {
  const { endpoint, roomId, cold } = await sdk().net.resolveEndpoint(GAME_SLUG, userId ? { userId } : undefined)
  if (cold) console.info('[net] waking up a server...')
  return { endpoint, relayRoomId: roomId }
}

// The ?roomId= the page was opened with: the game page's Open Rooms Join button (a bare Colyseus
// room id) or a friend invite (what updateRoom() reported: "<relayRoomId>~<colyseusRoomId>").
export function launchRoomId() {
  try {
    return new URLSearchParams(location.search).get('roomId') || ''
  } catch {
    return ''
  }
}

// Where a launch room lives: { endpoint, roomId, relayRoomId }, or null when it is gone, full or
// can't be found. A bare id needs the matchmaker's cross-pod directory (a plain joinById through
// any relay would usually land on another pod); a relay~room id is joined through its relay.
export async function locateRoom(id) {
  if (!sdk() || !id) return null
  const base = boxityEnv().playUrl.replace(/\/$/, '')
  const [relay, roomId] = id.includes('~') ? id.split('~', 2) : ['', id]
  if (relay) return { endpoint: `${base.replace(/^http/i, 'ws')}/v1/ws/${encodeURIComponent(relay)}`, roomId, relayRoomId: relay }
  const res = await fetch(`${base}/v1/dir/${encodeURIComponent(GAME_SLUG)}/list`)
  const rooms = res.ok ? (await res.json())?.rooms ?? [] : []
  const r = rooms.find((r) => r.colyseusRoomId === roomId && !r.locked && r.players < r.maxPlayers)
  return r ? { endpoint: r.joinUrl, roomId: r.colyseusRoomId, relayRoomId: r.relayRoomId } : null
}

// --- Portal -----------------------------------------------------------
export function showMenu() {
  call((S) => S.portal.showMenu(true))
}

// Where Boxity draws its own controls over the game: the toolbar in the top-left corner and
// the chat feed under it, as [{ id, left, top, width, height }] in CSS px. fn runs now and on
// every change (resize, toolbar change). Without the SDK (dev mode, blocked CDN) it gets the
// default footprint the SDK itself assumes until the portal reports, so the HUD is laid out
// the same everywhere. Returns an unsubscribe.
export function onReservedAreas(fn) {
  const off = call((S) => S.ui?.onReservedAreasChange?.((areas) => fn(Array.isArray(areas) ? areas : [])))
  if (typeof off === 'function') return off
  const update = () => fn(estimatedReservedAreas(window.innerWidth, window.innerHeight))
  window.addEventListener('resize', update)
  update()
  return () => window.removeEventListener('resize', update)
}

// The SDK's estimate (legion-sdk ui.estimatedAreas): an 8 px margin round one row of buttons,
// the whole width on narrow phones, and the chat feed under it.
function estimatedReservedAreas(w, h) {
  const compact = w < 640 || h <= 500
  const toolbarHeight = 16 + (w < 640 ? 32 : w < 768 ? 40 : 44)
  const chatWidth = compact ? Math.min(w * 0.7, 260) : Math.min(w * 0.8, 360)
  return [
    { id: 'toolbar', left: 0, top: 0, width: Math.min(w, w < 480 ? w : 330), height: toolbarHeight },
    { id: 'chat', left: 0, top: toolbarHeight, width: Math.round(chatWidth + 8), height: compact ? 140 : 180 },
  ]
}
