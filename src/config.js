// Every tunable constant lives here; the rest of src/ holds no theme values.

// --- Identity -------------------------------------------------------------
export const GAME_SLUG = 'prison-bus' // slug registered on bloxity.io
export const GAME_TITLE = 'Prison Bus'

// Forces the Bloxity SDK and avatar CDN to be treated as unavailable (see .env.example).
export const DEV_MODE = import.meta.env.VITE_DEV_MODE === 'true'

// --- Game server (net.js, remotePlayers.js; backend ../Prison-bus-backend) -----------
// Only the local dev server uses a fixed URL; built games ask the Bloxity matchmaker.
export const SERVER_URL = import.meta.env.DEV ? import.meta.env.VITE_SERVER_URL_DEV || 'ws://localhost:2567' : ''
export const NET = {
  saveEvery: 5, // s: a changed save is sent at most this often (and when the tab hides or closes)
  retry: 2, // s before the first reconnect; doubles after each failed resolve/join...
  retryMax: 30, // ...up to this (the matchmaker can hold a cold start for ~45 s)
  rejoin: 1, // s before resolving again after the room closed (e.g. its pod is being replaced)
  replacedCode: 4100, // the server's close code for "this account joined elsewhere" (CLOSE_REPLACED)
  poseHz: 10, // this player's pose is sent at most this often (skipped while standing still)
  remoteLerp: 10, // 1/s: remote players ease toward their last pose
  remoteFade: 130, // m: others are drawn within this
  maxRemotes: 24, // nearest drawn at once (fewer on touch)
  maxRemotesTouch: 12,
  nearHide: 0.8, // m: closer than this a remote would fill the first-person view
  labelHeight: 0.34, // m: name tag text
  labelAt: 2.25, // m above the feet
}

// --- World (metres: +X east, +Z south, +Y up) -------------------------------
export const GROUND_Y = 0
// The lobby yard (lobby/*.js): a fenced asphalt yard. Bus pads to the north (-Z),
// the prison gate to the south (+Z), the armory west, the garage + classes office east.
export const YARD = {
  minX: -66, maxX: 66, // fence lines
  minZ: -120, maxZ: 70, // north fence (room for the big buses + teleport field), prison wall
  fenceHeight: 5.2,
  asphaltTile: 14, // m per asphalt texture tile
}
export const SPAWN = { x: 0, y: 0.05, z: -6 }
// Every bus in the game (lobby pads + displays, the workshop wreck and ride bus) is
// the bus.js model scaled by this. 1 = real-world size: ~11 m long, 2.5 m wide,
// 3.2 m tall, floor 1.07 m up, 32 seats (2 + 2 benches). People are 1.8 m.
export const BUS_SCALE = 1
export const SPAWN_FACING = Math.PI // yaw the character faces on spawn (PI = toward -Z)

// --- Player modes (modes.js) -------------------------------------------------
// 'character' = third-person chase cam with the avatar on screen.
// 'player' = first-person, the camera is the player's eyes and the avatar is hidden.
// The lobby is third person, a ride (workshop and road) is first person; main.js
// setWorld picks the mode, the player can't switch it.
export const MODES = ['character', 'player']
export const START_MODE = 'character' // the game boots into the lobby

// --- Physics (physics.js, player.js) ------------------------------------------
export const PHYSICS = {
  gravity: -22, // m/s^2 for dynamic bodies and the player
  fixedStep: 1 / 60, // s per physics tick; rendering interpolates between ticks
  maxSubSteps: 5, // a long frame never runs more ticks than this
  walkSpeed: 5, // m/s (a brisk jog: first person in a real-size world)
  sprintSpeed: 8, // m/s with Shift held
  accel: 70, // m/s^2 toward the target velocity on the ground
  airAccel: 22, // m/s^2 steering while airborne
  decel: 60, // m/s^2 when no key is held
  turnSpeed: 12, // rad/s the body turns toward its heading
  jumpSpeed: 8.5, // m/s
  coyoteTime: 0.1, // s after leaving a ledge a jump still counts
  jumpBuffer: 0.12, // s a jump pressed before landing is remembered
  stepHeight: 0.45, // m autostep
  maxSlope: 50, // degrees the player can walk up
  snapToGround: 0.4, // m the controller stays glued to downward steps and slopes
  pushMass: 80, // kg the character weighs when shoving crates
  killY: -6, // sank this far: respawn
}
export const PLAYER_DIMS = { radius: 0.3, height: 1.8 } // capsule the character controller moves (fits a real bus aisle and door)

// --- Look ------------------------------------------------------------------
export const RENDER = { exposure: 1.0 }
export const FOG = { near: 140, far: 520 }
// The two lighting moods lighting.js blends between (key N toggles).
export const TIME_OF_DAY = {
  transition: 2.5, // s to blend day <-> night
  day: {
    zenith: '#1576f0',
    horizon: '#a9e2ff',
    sunColor: '#fff4de',
    // Sun + hemi + env together keep the pale sand (#eed39c) near its own tan;
    // much more and ACES washes it (and the props) out to grey-white.
    sunIntensity: 2.4,
    sunElevation: 55, // degrees above the horizon
    sunAzimuth: 35, // degrees, 0 = from +Z
    hemiSky: '#e4f2ff',
    hemiGround: '#8d8f94',
    hemiIntensity: 0.8,
    envIntensity: 0.45,
    lampIntensity: 0,
    stars: 0,
    exposure: 0.95,
  },
  night: {
    zenith: '#050b22',
    horizon: '#24345e',
    sunColor: '#9fb4ff', // the moon
    sunIntensity: 0.55,
    sunElevation: 38,
    sunAzimuth: -60,
    hemiSky: '#3a4c80',
    hemiGround: '#1a1a22',
    hemiIntensity: 0.35,
    envIntensity: 0.25,
    lampIntensity: 30,
    stars: 1,
    exposure: 1.15,
  },
  // Sunrise / sunset tint (clock.js drives it near the horizon): blended into the day mood.
  dusk: {
    zenith: '#3d5d9e',
    horizon: '#f6a865',
    sunColor: '#ffb070',
    hemiSky: '#e6b892',
  },
}

// --- Game clock (clock.js): the day/night cycle on the road (the lobby stays in daylight).
// One full day takes `dayMinutes` real minutes (the ~60 min road sees two nights). The sun
// rises at `sunrise` and sets at `sunset` (hours), peaking at `noonElevation` degrees and
// crossing the sky from `riseAzimuth` to `setAzimuth`. Key N jumps ahead `skipHours`.
export const CLOCK = {
  dayMinutes: 30,
  start: 8, // hour on arriving at the depot
  sunrise: 6,
  sunset: 19.5,
  noonElevation: 62,
  riseAzimuth: 100,
  setAzimuth: -100,
  twilight: 1.0, // hours either side of sunrise / sunset the light changes over
  skipHours: 6,
  faintHours: 3, // hours lost fainting from hunger
}
// Bus headlights (trip.js): a spot light on the nose that comes up as night falls.
export const HEADLIGHTS = { intensity: 5000, distance: 170, angle: 0.5, penumbra: 0.55, y: 1.5, cabin: 14 } // cabin: the ceiling strip's light at night
export const LIGHT = {
  shadowRange: 40, // half-width of the sun's shadow box around the player
  lampColor: '#ffb35c',
  lampDistance: 22,
}

// Default (fallback) character look, used only when player.glb cannot load.
export const CHARACTER_COLORS = { skin: '#f2c79a', suit: '#2f6fd0', hair: '#4a2f1c' }

export const MATERIAL_PBR = {
  PLAYER: { roughness: 0.7, metalness: 0 },
  GROUND: { roughness: 0.95, metalness: 0 },
}

// --- Graphics presets ------------------------------------------------------------
// 'Auto' (the default) lets quality.js pick and keep re-picking a level from the
// measured frame rate; a named preset pins it. Fields:
//  dpr: max device-pixel-ratio; shadows/shadowMap: sun shadows; bloom: post glow;
//  particles: fraction of each emitter's particles drawn; detail: 0..1 small props
//  (razor wire, tower light cones, fence shadows, tree count) drawn.
export const GRAPHICS_PRESETS = {
  Low: { shadows: false, shadowMap: 512, antialias: false, dpr: 1, bloom: false, particles: 0.3, detail: 0 },
  Medium: { shadows: true, shadowMap: 1024, antialias: false, dpr: 1.25, bloom: false, particles: 0.6, detail: 0.5 },
  High: { shadows: true, shadowMap: 2048, antialias: true, dpr: 1.75, bloom: true, particles: 1, detail: 1 },
  Ultra: { shadows: true, shadowMap: 4096, antialias: true, dpr: 2, bloom: true, particles: 1, detail: 1 },
}
export const PRESET_ORDER = ['Low', 'Medium', 'High', 'Ultra']

// Automatic quality (quality.js). The controller walks a ladder of
// (preset, resolution scale) rungs: it drops a rung when frames run slow and
// climbs back after a long stretch of headroom, with a cooldown and a memory of
// rungs that already failed so it never flickers between two levels.
export const AUTO_QUALITY = {
  ladder: [
    ['Low', 0.6], ['Low', 0.75], ['Low', 1],
    ['Medium', 0.8], ['Medium', 1],
    ['High', 0.85], ['High', 1],
    ['Ultra', 1],
  ],
  window: 1.5, // s of frames averaged per decision
  settle: 2.5, // s ignored after any change (shader compiles, shadow map realloc)
  dropBelow: 0.82, // fraction of the target frame rate that counts as slow
  raiseAbove: 0.96, // ...and as comfortably fast
  raiseAfter: 8, // s of comfortable frames before trying the next rung up
  failedRungCooldown: 45, // s before a rung that was too slow is tried again
  maxFailures: 2, // a rung that failed this often becomes the ceiling
}

// Bloom (postfx.js): only HDR-bright pixels (above threshold, linear, before
// tone mapping) glow: neon pad rims, sign lights, particles. Sunlit asphalt
// stays under the threshold.
export const BLOOM = { strength: 0.55, radius: 0.35, threshold: 2.0 }
// Neon materials (propkit.js): k = HDR colour multiplier with bloom on; with
// bloom off they are capped at plainMax so they stay coloured, not white.
export const NEON = { k: 3.5, plainMax: 1.2 }

// Phones and tablets start lower and are capped (a phone at DPR 3 renders 9x the
// pixels; bloom is a full-screen multi-pass blur, so it stays off on phones).
export const COARSE_POINTER = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
export const DEFAULT_GRAPHICS = 'Auto'
export const MOBILE_GRAPHICS_CAP = { dpr: 1.5, shadowMap: 1024, particles: 0.6 }

// The preset to render with on this device (`name` a PRESET_ORDER entry).
export function graphicsPreset(name) {
  const p = GRAPHICS_PRESETS[name] ?? GRAPHICS_PRESETS.Medium
  if (!COARSE_POINTER) return p
  const cap = MOBILE_GRAPHICS_CAP
  return { ...p, dpr: Math.min(p.dpr, cap.dpr), shadowMap: Math.min(p.shadowMap, cap.shadowMap), bloom: false, particles: Math.min(p.particles, cap.particles) }
}

// --- Audio (audio.js) -------------------------------------------------------------
// Everything is synthesised; no files. Voice caps keep overlapping one-shots
// from piling into distortion on weak devices.
export const AUDIO = {
  volume: 0.8,
  storageKey: 'prisonbus.audio',
  maxVoices: COARSE_POINTER ? 10 : 18, // one-shots sounding at once
  ambience: 0.22, // wind + birds bed
}

// --- Economy (economy.js) --------------------------------------------------------
// Two earned currencies only: Cash ($, from matches) and Wins. Nothing is sold for
// premium currency anywhere in the game.
// --- Lobby shop perks (perks.js; economy.js CATALOG has the prices) ---
// Priced against a road run (a good Route 1 run nets ~$5-7.5k and ~7 Wins; see CLAUDE.md
// "Economy balance"). Weapons: CATALOG `power` (melee damage x). Classes: Scout sprints x
// scoutSprint, Heavy moves x heavySpeed and takes x heavyDamage, Medic heals x medicHeal,
// Engineer: the engine repairs engineerFix points a minute on the road. Bus skins repaint
// the ride bus (skins: variant from lobby/bus.js BUS_VARIANTS; the Spiked Warden is armoured
// and counts as Armor Plating). The Season Pass: prison payouts x (1 + passPay), + passWins.
// The Supply Crate: `crate.items` random picks from `crate.from`.
export const LOBBY_PERKS = {
  scoutSprint: 1.15,
  heavySpeed: 0.92,
  heavyDamage: 0.75,
  medicHeal: 1.5,
  engineerFix: 0.6,
  passPay: 0.2,
  passWins: 2,
  crate: { items: 6, from: ['sandwich', 'chocolate', 'chips', 'soda', 'water', 'bandage', 'medkit', 'jerrycan'] },
  skins: {
    'bus-yellow': { variant: 'wreck' }, // the bus you fixed in the depot
    'bus-blue': { variant: 'blue' },
    'bus-red': { variant: 'red' },
    'bus-rust': { variant: 'rust' },
    'bus-gold': { variant: 'gold' },
    'bus-armored': { variant: 'red', armored: true },
  },
}
export const ECONOMY = {
  handoffKey: 'prisonbus.handoff', // sessionStorage: progress carried across the game's own reloads
  startCash: 0, // a new player earns every dollar
  startWins: 3,
}

// --- Create Lobby panel (hud/lobbysetup.js, runsetup.js; lobby/pads.js opens it) -----
// Stepping on a bus pad opens it: max players, friends only, the bus skin (the lobby shop's
// equipped one) and the game mode. The game has one chapter (the road to the State Prison).
// A mode's `road` scales the road's length (read at load: a different road reloads the page
// on departure),
// `enemies` x prisoners' and bandits' health and hits. Hardcore unlocks after one won round
// (any arrival at the prison) and has no revives: knocked out = the run is over; clearing it
// wins `reward`. Quick Mode is bought once, for Cash or Wins (never premium currency).
// The shared team ride (crew.js; backend rides.ts).
export const CREW = {
  poseHz: 12, // this player's feet are sent to the team this often
  busHz: 15, // the bus's owner sends it this often
  delay: 0.15, // s the followed bus is replayed behind the owner's snapshots
  coast: 0.3, // s it carries on past the newest snapshot before it holds
  stale: 3, // s without a pose and a teammate is no longer drawn
  drawWithin: 130, // m
  rejoinKey: 'prisonbus.ride', // sessionStorage: the ride to get back to after a reload
  rejoinFor: 30, // s to get back into it
}

export const LOBBY_SETUP = {
  storageKey: 'prisonbus.run.v1',
  autostartKey: 'prisonbus.autostart', // sessionStorage: depart straight after a reload (the ride's mode id)
  players: { min: 1, max: 8, start: 4 }, // team size (backend TEAM_MAX = max)
  // Team pads (team.js; the game server's pads.ts has the same timings for online play):
  countdown: 15, // s from OKAY to departure, time for others to walk over and join (backend COUNTDOWN_MS)
  fullCountdown: 3, // s at most once the team is full (backend FULL_COUNTDOWN_MS)
  setupTime: 60, // s the host's Create Lobby panel stays up before the pad frees (backend SETUP_MS)
  departedTime: 9, // s the bay stays empty after its bus leaves (backend DEPARTED_MS)
  modes: {
    normal: { name: 'NORMAL', desc: "The full road, as it's meant to be played.", road: 1, enemies: 1 },
    hardcore: { name: 'HARDCORE', desc: 'No revives: knocked out ends the run. Enemies 50% stronger. Win the Spiked Warden.', road: 1, enemies: 1.5, revives: false, reward: 'bus-armored', tag: 'HARDCORE' },
    quick: { name: 'QUICK MODE', desc: 'Half the road. Enemies 25% weaker.', road: 0.5, enemies: 0.75, buy: 'mode-quick', prices: [{ cash: 9000 }, { wins: 30 }], tag: 'QUICK' },
  },
  modeOrder: ['normal', 'hardcore', 'quick'],
}
// Progress is saved on the game server only, never kept in the browser. When the game reloads
// the page itself (Quick Mode's shorter road), economy.keepForReload() leaves the state here for the
// next load, which takes it once (economy.js removes it). null on any other load.
export const HANDOFF = (() => {
  try {
    const s = JSON.parse(globalThis.sessionStorage?.getItem(ECONOMY.handoffKey) || 'null')
    return s && typeof s === 'object' ? s : null
  } catch {
    return null
  }
})()

// The lobby choices saved last (read at load: the road length shapes the route that gets
// built). A mode the progress at load cannot use falls back to normal; `want` keeps the
// stored choice for when the server's save arrives (runsetup.js). `ride` is the mode of a team
// ride this page reloaded to start (the host's pick: a joiner rides it whether or not they own it),
// and `road` the mode whose road length is built.
export const RUN = (() => {
  const S = LOBBY_SETUP
  const out = { mode: 'normal', want: 'normal', ride: '', road: 'normal', maxPlayers: S.players.start, friendsOnly: false }
  try {
    const ride = globalThis.sessionStorage?.getItem(S.autostartKey) || ''
    if (S.modes[ride]) out.ride = ride
  } catch {
    // No session storage: no ride to start.
  }
  try {
    const r = JSON.parse(globalThis.localStorage?.getItem(S.storageKey) || 'null') ?? {}
    if (S.modes[r.mode]) out.mode = out.want = r.mode
    if (out.mode === 'quick' && !(HANDOFF?.owned ?? []).includes(S.modes.quick.buy)) out.mode = 'normal'
    if (Number.isInteger(r.maxPlayers)) out.maxPlayers = Math.min(S.players.max, Math.max(S.players.min, r.maxPlayers))
    out.friendsOnly = r.friendsOnly === true
  } catch {
    // Blocked or corrupt storage: the defaults.
  }
  out.road = out.ride || out.mode
  return out
})()

// --- Hunger (hunger.js) -------------------------------------------------------------
// The player's only food stat, 0..max. It drains on the road (workshop + trip), never
// in the lobby or during the intro cutscene. Food in the hotbar refills it (hold E /
// the prompt button with the food selected). At 0 the player faints: a blackout, a
// hospital bill, and they wake a little fed.
export const HUNGER = {
  max: 100,
  drainPerMin: 8, // points per real minute (a full bar lasts ~12.5 min; the road is ~60 min)
  sprintMul: 1.6, // drain multiplier while sprinting on foot
  low: 25, // below this the bar turns red and pulses ("You're getting hungry")
  starving: 10, // "You're starving!" warning
  eatHold: 0.7, // s to hold E to eat one item
  fullAt: 98, // at or above this the eat prompt says you're full
  faint: { bill: 150, wakeAt: 35, blackoutMs: 1400 }, // hospital bill ($), hunger on waking
  saveEvery: 10, // s between saves of the drained value
  // Food (hotbar consumables): hunger restored per item.
  foods: {
    water: { name: 'Water Bottle', hunger: 6 },
    soda: { name: 'Energy Drink', hunger: 12 },
    chips: { name: 'Bag of Chips', hunger: 14 },
    chocolate: { name: 'Chocolate Bar', hunger: 20 },
    sandwich: { name: 'Sandwich', hunger: 32 },
  },
  startFood: { sandwich: 2, water: 2 }, // in a fresh save's bag: enough to reach the first diner without worry
}

// --- Bus fuel (level/fuel.js), in US gallons like the pumps ----------------------------
// The tank is trip state (filled to `start` when a trip begins). Burn per mile driven
// = perMile * (1 + speedK * (v / maxSpeed)^2) * (1 + climbK * uphill grade) * (1 + load),
// plus idle burn while the engine runs. Empty: the engine dies and the bus coasts to a
// stop. Refill at a fuel station pump, or pour a jerry can into the fuel cap (on the
// door side, behind the door). A full tank covers ~45% of the road at top speed, so a
// trip needs a stop or two (stations every ~18% of the road).
export const FUEL = {
  capacity: 30, // gallons
  start: 1, // fraction of the tank at the start of a trip
  perMile: 0.68, // gallons per mile, flat road, slow
  speedK: 0.6, // extra share of burn at top speed (squared in speed)
  climbK: 8, // extra share per unit of uphill grade (5% grade -> +40%)
  load: 0, // extra share for weight (prisoners, GAME_DESIGN.md step 6)
  idlePerMin: 0.02, // gallons per minute while the engine idles
  low: 0.2, // tank fraction: "fuel low" warning, the gauge and bar turn red
  reserve: 0.05, // below this the engine sputters (throttle cuts in and out)
  can: { gallons: 5, pourHold: 1.6 }, // jerry can: gallons, s to hold E
  capReach: 2.6, // m from the fuel cap to pour a can or pump
  startCans: 2, // jerry cans in a fresh save's bag
}

// --- Fuel stations (routepath.js places them, routeprops.js builds them, station.js
// runs them). On the driver's right (-x) at `at` fractions of the road, each moved to
// the straightest stretch within `search` m; the road is flattened round them (`flatten`
// m ramps) so the forecourt is level. Prices climb toward the prison (remote = dear).
// Everything is bought with Cash; the "Unlimited Fuel" pedestal (premium currency in
// the reference) costs Cash, a little more than the rest of a trip's fuel would.
export const STATIONS = {
  at: [0.12, 0.3, 0.48, 0.66, 0.84],
  search: 900,
  flatten: 360,
  lot: { len: 110, depth: 58, blend: 28 }, // m along the road, m back from the shoulder, m eased into the land
  price: [5.5, 9.5], // $ per gallon at the first and last station
  pumpRate: 1.5, // gallons per second while E is held
  hose: 8, // m the nozzle reaches from its pump
  unlimited: 500, // $ for unlimited fuel for the rest of this trip
  brand: 'LAST STOP FUEL',
}

// --- Side roads (GAME_DESIGN.md section 2): dirt roads off the highway to an
// abandoned farm or a quarry (scavenging and camps come later). routepath.js lays one
// every `every` m from `start` (moved to the straightest stretch within `search` m,
// clear of stations and gantries), alternating sides and kinds. Each leaves the road
// at `angle` rad and swings out to `angleEnd`, `length` m long, `halfWidth` m wide,
// climbing or falling at most `grade` toward the land at its end; the land is cut and
// filled flat `flat` m either side (easing back over `blend`) and round the lot
// (`lot.r`, easing over `lot.blend`). The bus can drive it (slow: off-road speed).
export const SIDEROADS = {
  start: 2400,
  every: 6400,
  search: 500,
  kinds: ['farm', 'quarry'],
  angle: 0.8,
  angleEnd: 1.25,
  length: 190,
  halfWidth: 5,
  grade: 0.07,
  flat: 9,
  blend: 40,
  lot: { r: 34, blend: 36 },
  step: 8, // m between the road's polyline points
}

// --- Road map (level/map.js; M or the MAP button). Fog of war: the road is explored in
// `cell` m bands within `reveal` m of the bus / the player; places (fuel stations,
// side roads) show once their band is explored. The local view spans `span` m.
export const MAP = { cell: 100, reveal: 700, span: 1400, refresh: 0.1 }

// --- Roadside stops besides the fuel stations (GAME_DESIGN.md section 8), on the driver's
// left (+x): diners (food for the player) and mechanic garages (repairs). Placed like the
// fuel stations (straightest stretch within STATIONS.search of each `at` fraction, the
// road levelled round them) and kept `spacing` m from every other stop. Prices in Cash.
export const STOPS = {
  spacing: 1500,
  // Police stations (prisoner pickup, GAME_DESIGN.md section 4) on the driver's right, the first one soon after the depot.
  police: { at: [0.025, 0.2, 0.38, 0.6, 0.72], side: -1, lot: { len: 104, depth: 58, blend: 28 } },
  diner: { at: [0.06, 0.22, 0.4, 0.57, 0.75, 0.92], side: 1, lot: { len: 90, depth: 46, blend: 26 } },
  garage: { at: [0.17, 0.53, 0.8], side: 1, lot: { len: 100, depth: 52, blend: 28 } },
  // Bandit camps (a fenced clearing: tarp shed, tents, a fire) and bandit villages (run-down
  // houses on a lane) off the road, GAME_DESIGN.md section 7 / step 9 (CAMPS has the rules).
  camp: { at: [0.09, 0.26, 0.44, 0.63, 0.87], side: 1, lot: { len: 84, depth: 58, blend: 26 } },
  village: { at: [0.14, 0.34, 0.51, 0.69, 0.96], side: -1, lot: { len: 140, depth: 60, blend: 30 } },
}
// --- Prisoners (level/prisoners.js; GAME_DESIGN.md sections 4 and 5) ---
// At each police station `waiting` prisoners have a Criminal Report each; ACCEPT seats
// them in the bus (up to `capacity`; more cells come with upgrades). The report never
// shows a danger level: a hidden trait decides it and the crimes and officer notes
// hint at it. `traits`: weight (how often), danger 0..3, attacks (used in step 7).
// Pay: perMile[0] + perMile[1] * danger $/mile, paid at every checkpoint gantry for the
// miles ridden since the last one, and delivery[0] + delivery[1] * danger at the prison.
export const PRISONERS = {
  capacity: 6,
  waiting: [2, 4], // reports per station (min, max)
  perMile: [2.5, 2.5],
  delivery: [200, 150],
  redHerring: 0.25, // share of calm prisoners whose record looks scary (one old violent crime)
  hiddenThreat: 0.3, // share of dangerous ones whose record looks clean but for one buried note
  year: 2026, // "now" on the reports
  traits: {
    calm: { weight: 30, danger: 0 },
    mechanic: { weight: 10, danger: 0 },
    snitch: { weight: 10, danger: 0 },
    nightOwl: { weight: 12, danger: 1 },
    hothead: { weight: 15, danger: 2 },
    gang: { weight: 10, danger: 2 },
    violent: { weight: 13, danger: 3 },
  },
}

// --- Player health (level/combat.js): 0..max, on the road only (a trip stat, not saved).
// Prisoners' blows take it; bandages and med kits (bag items, bought at police stations)
// put it back (hold E with one selected). At 0 you die: blackout, a hospital bill, and you
// and the bus are taken back to the last police station (or wake beside the bus before any).
export const HEALTH = {
  max: 100,
  low: 30,
  useHold: 1.2, // s to use a bandage / med kit
  heal: { bandage: 25, medkit: 60 },
  deathBill: 300,
}
// --- Prisoner attacks (level/combat.js; GAME_DESIGN.md section 5). Each prisoner aboard
// has an agitation meter 0..1 that only aggressive traits fill (`rage`; calm, mechanic and
// snitch never attack; nightOwl only after dark). It rises slowly by itself, faster with
// you close by (`near` m), after you climb back aboard from a while away, during a long stop,
// and in jumps after a knock (hotheads most). Restraints (`RESTRAINTS`) slow it. Past
// `warn` the prisoner rattles chains, mutters and stares (sounds + captions); at `loose`
// the restraints clank loose; at 1, with you aboard, he breaks free and comes for you. The
// driver's cage stops him while it holds (>= 60%): he bangs on it instead (`cageHit`).
// Fight back: click / F / the HIT button (baton or any weapon in hand hits harder than
// fists); knocked down, hold E to lock him back in his seat (else he gets up again).
export const ATTACKS = {
  rage: { violent: 1, hothead: 0.4, gang: 0.5, nightOwl: 0.75 },
  base: 0.0045, // per s, by itself
  nearBoost: 0.05, // per s with you within `near` m
  near: 3.5,
  reboard: 0.35, // jump when you get back on after `awayFor` s off the bus
  awayFor: 25,
  longStop: 0.015, // per s once the bus has stood still `stopFor` s
  stopFor: 40,
  knock: { hothead: 0.6, other: 0.15 }, // jump per knock
  warn: 0.55,
  loose: 0.85,
  hp: [90, 130], // attacker health at danger 1 .. 3
  damage: [10, 18], // per blow at danger 1 .. 3
  hitEvery: 1.15, // s between his blows
  reach: 1.7, // m he hits from
  speed: 3.2, // m/s he walks
  cageHit: 7, // cage points per blow on it
  getUp: 8, // s down before he gets up again (if not re-locked)
  relockHold: 1.5,
  player: { fists: 14, weapon: 32, reach: 2.4, cone: 0.85, every: 0.45 }, // damage, m, rad half-angle, s between swings
  seatedHit: 0.2, // agitation added by hitting an aggressive prisoner still on his bench
  mechanicFix: 0.25, // engine points per minute a Mechanic aboard puts back
}
// --- Road hazards (level/hazards.js; GAME_DESIGN.md section 7). routepath.js places them
// (seeded, the same every trip), clear of stops, side roads and gantries:
//   roadblocks  a tree trunk across the road with `bandits` bandits and a toll sign, about
//               every `roadblockEvery` m (+- `jitter`). The bus stops short of it. Pay the
//               toll (rising along the road: `toll`), or get out and fight them, then chop
//               the trunk twice with the Axe. Ramming needs the ram bar (an upgrade, later).
//   spikes      a strip across one lane (or, `fullWidth` of the time, the whole road) about
//               every `spikesEvery` m, and `beforeBlock` of the roadblocks have one hidden
//               `beforeGap` m before them. A wheel that rolls over it goes flat; on foot hold E
//               to drag a strip off the road.
// Flats: each one costs `flatSlow` of top speed and pulls the steering (`flatPull`). Change
// one on foot at the wheel with the Wrench selected and a spare (the bus carries
// `sparesPerTrip`; garages sell more for `spareTyre`). Thieves: a bus left parked in the open
// with you more than `thief.away` m off may be robbed (fuel siphoned or a tyre taken), a
// roll every `thief.every` s at `thief.chance` (doubled at night). A Snitch aboard warns of
// hazards `snitchWarn` m ahead.
// --- Bus upgrades (level/upgrades.js; GAME_DESIGN.md section 9 / step 10) ---
// Bought once with Cash at a mechanic garage or a police station desk and kept for good
// (saved in the economy's `owned` list as 'up-<key>'). `at`: which desks sell it. Effects:
// tank (FUEL.capacity x `k`), ram (the roadblock Ram row: the trunk knocked aside for
// `engine` points), winch (a beaten roadblock's trunk winched off in one hold of `hold` s,
// no Axe), armor (knocks do `k` of the damage), runflat (spikes leave a tyre at `tyre`, no
// flat), spotlights (headlights x `k` brighter, `reach` x further), cb (warns of hazards
// `warn` m ahead, like a Snitch), roof (+`spares` spare tyres a trip), cage (cage damage x
// `k`), cells (+`seats` prisoners).
export const UPGRADES = {
  list: {
    tank: { name: 'Bigger Fuel Tank', icon: '⛽', desc: '50% more fuel (45 gal)', price: 900, at: ['garage'], k: 1.5 },
    ram: { name: 'Ram Bar', icon: '🛡', desc: 'Ram through bandit roadblocks', price: 1400, at: ['garage'], engine: 18 },
    winch: { name: 'Winch', icon: '🪝', desc: 'Winch a trunk off the road, no Axe', price: 750, at: ['garage'], hold: 2.2 },
    armor: { name: 'Armor Plating', icon: '🔩', desc: 'Crashes do half the damage', price: 1600, at: ['garage'], k: 0.5 },
    runflat: { name: 'Run-Flat Tyres', icon: '🛞', desc: 'Spikes cannot flatten them', price: 1200, at: ['garage'], tyre: 35 },
    spotlights: { name: 'Spotlights', icon: '🔦', desc: 'Brighter, longer beams at night', price: 550, at: ['garage'], k: 1.8, reach: 1.6 },
    roof: { name: 'Roof Rack', icon: '🧳', desc: '+2 spare tyres every trip', price: 650, at: ['garage'], spares: 2 },
    cb: { name: 'CB Radio', icon: '📻', desc: 'Warns of roadblocks and spikes ahead', price: 700, at: ['police', 'garage'], warn: 450 },
    cage: { name: 'Reinforced Cage', icon: '⛓', desc: 'The cage takes 40% of the damage', price: 1300, at: ['police', 'garage'], k: 0.4 },
    cells: { name: 'Extra Cells', icon: '🚪', desc: 'Carry 4 more prisoners (10)', price: 3800, at: ['police'], seats: 4 },
  },
}
// --- Bandit camps and villages (level/camps.js, level/campprops.js; GAME_DESIGN.md step 9) ---
// Placed like the other stops (STOPS.camp / STOPS.village). Bandits stand guard at their
// posts; come within `guard` m (or hit one) and the whole camp comes for you, chasing you
// up to `leash` m from the camp before they go back and patch up. Knock them all down to
// clear it: a `bounty` (rising along the route) to collect at any police station desk, and
// every roadblock and spike strip in its `territory` (m of road either side) is gone for
// the rest of the trip. Left standing, a camp's roadblocks ask `spread` more toll per
// in-game day of the trip. Crates, barrels, wardrobes... hold E (`searchHold` s) to search
// each once: `loot` rolls by weight.
export const CAMPS = {
  bandits: { camp: [3, 4], village: [4, 6] },
  guard: 20,
  leash: 70,
  heal: 12, // hp / s back at their posts
  bounty: { camp: [250, 450], village: [450, 800] },
  territory: 2600,
  spread: 0.25,
  spreadMax: 1, // at most +100%
  searchHold: 1.4,
  loot: [
    { kind: 'cash', w: 40, min: 25, max: 110 },
    { kind: 'item', w: 16, id: 'jerrycan' },
    { kind: 'spare', w: 10 },
    { kind: 'parts', w: 10, engine: 20, scrap: 30 }, // engine points back ($scrap as Cash if the engine is fine)
    { kind: 'item', w: 12, id: 'bandage' },
    { kind: 'item', w: 4, id: 'medkit' },
    { kind: 'item', w: 18, id: 'chips' },
    { kind: 'item', w: 18, id: 'water' },
    { kind: 'item', w: 10, id: 'chocolate' },
    { kind: 'nothing', w: 14 },
  ],
}
export const HAZARDS = {
  start: 10000, // m of easy road before the first roadblock (spikes start at 0.6 of it)
  // The road's `danger` (DIFFICULTY) scales these: hazards come danger x as often, tolls x danger,
  // -1 bandit under DIFFICULTY.fewerBelow, +1 from moreFrom, bandits' hp and hits x danger.
  roadblockEvery: 9000,
  // Rockslides (areas with `rocks`): boulders across one lane every `rocksEvery` m; the bus
  // cannot drive through them (steer round on the other lane).
  rocksEvery: 2400,
  rockLane: [0.6, 6.4], // |u| span of the blocked lane
  spikesEvery: 6500,
  jitter: 2200,
  clear: 450, // m from stops, side road junctions and gantries
  bandits: [2, 3],
  toll: [60, 160],
  fullWidth: 0.3,
  beforeBlock: 0.5,
  beforeGap: [80, 130],
  bandit: { hp: 60, damage: 8, hitEvery: 1.25, reach: 1.6, speed: 3.6, aggro: 7, loot: [15, 40] },
  cutHold: 2.4,
  dragHold: 1.5,
  changeHold: 2.5,
  flatSlow: 0.16,
  flatPull: 0.07,
  sparesPerTrip: 1,
  spareTyre: 70,
  thief: { away: 30, every: 45, chance: 0.25, siphon: 0.35 },
  snitchWarn: 320,
}

// Restraints, chosen per prisoner on the Criminal Report (bought there, in Cash): `calm`
// multiplies how fast agitation rises.
export const RESTRAINTS = [
  { id: 'cuffs', name: 'Handcuffs', price: 0, calm: 1 },
  { id: 'shackles', name: 'Shackles', price: 45, calm: 0.5 },
  { id: 'chair', name: 'Restraint chair', price: 140, calm: 0.15 },
]

// The diner's menu: eat here (hunger now, `minutes` of the clock pass) or to go (the bag).
export const DINER_MENU = {
  eat: [
    { id: 'burger', name: 'Burger & Fries', price: 18, hunger: 45, minutes: 20, icon: '🍔' },
    { id: 'pancakes', name: 'Pancake Stack', price: 14, hunger: 35, minutes: 20, icon: '🥞' },
    { id: 'pie', name: 'Slice of Pie', price: 8, hunger: 18, minutes: 10, icon: '🥧' },
    { id: 'coffee', name: 'Coffee', price: 4, hunger: 6, minutes: 5, icon: '☕' },
  ],
  togo: ['sandwich', 'chips', 'soda', 'water'], // SHOP_ITEMS ids, same prices as the fuel stations
}
// --- Bus condition (trip.js; GAME_DESIGN.md section 3): engine, four tyres, the cage, 0..100.
// Knocks (scraping a rail, hitting a road block) cost `hit` points per m/s of impact over
// `hitFrom`; tyres also wear `tyreWearPerKm` per km. Low engine / tyres slow the bus (`slow`:
// the share of top speed lost at 0). `low`: the HUD shows it red. The mechanic garage fixes
// all three for Cash (`garage` prices per point / per tyre); the Welder fixes the cage too.
export const CONDITION = {
  hitFrom: 3,
  hit: { engine: 0.9, tyres: 0.45, cage: 1.2 },
  hitGap: 0.6, // s: knocks closer together than this (scraping along a rail) count once
  tyreWearPerKm: 0.5,
  slow: { engine: 0.55, tyres: 0.3 },
  low: 35,
  weldHold: 2.5,
  garage: { enginePerPoint: 3, tyre: 65, cagePerPoint: 1.5, serviceReach: 60 }, // serviceReach: the bus within this of the garage
}

// The station shop's shelves: what each item is, its price in Cash, and what it
// gives (food: HUNGER.foods; the jerry can is full: FUEL.can.gallons).
export const SHOP_ITEMS = {
  water: { name: 'Water Bottle', price: 5 },
  soda: { name: 'Energy Drink', price: 10 },
  chips: { name: 'Bag of Chips', price: 12 },
  chocolate: { name: 'Chocolate Bar', price: 20 },
  sandwich: { name: 'Sandwich', price: 30 },
  jerrycan: { name: 'Jerry Can (5 gal)', price: 40 },
  bandage: { name: 'Bandage', price: 15 }, // HEALTH.heal; sold at police stations
  medkit: { name: 'Med Kit', price: 45 },
}

// Hotbar order of the bag's stackable items (after the weapons).
export const BAG_ORDER = ['water', 'soda', 'chips', 'chocolate', 'sandwich', 'bandage', 'medkit', 'jerrycan']

// --- Touch controls (touch.js) --------------------------------------------------
export const TOUCH = {
  deadZone: 0.12, // fraction of the joystick radius that does nothing
  lookScale: 1.5, // touch drag pixels -> look, relative to a mouse pixel
  pinchPixelsPerNotch: 30, // finger spread change that equals one wheel notch
}

// --- Camera (camera.js) -------------------------------------------------------
export const CAMERA = {
  fov: 70,
  near: 0.15, // with far, keeps depth precision high enough that nothing z-fights
  far: 900,
  startPitch: 0.14, // radians above the horizon (low chase cam)
  minPitch: -0.35,
  maxPitch: 1.25,
  firstPersonPitch: 1.45, // |pitch| limit looking up/down in player mode
  eyeHeight: 0.92, // eye height as a fraction of player height (player mode)
  distance: 7, // resting boom length, m
  minDistance: 3, // closest the wheel / pinch zooms in
  maxDistance: 18,
  followLerp: 14, // 1/s: the one smoothing stage, on the point the camera follows
  targetHeight: 1.2, // look-at point as a fraction of player height
  lookSensitivity: 0.0026, // rad per pixel of mouse movement
  zoomStep: 0.9, // m per wheel notch
  zoomEase: 12, // 1/s the zoom glides to its target
  speedFov: 6, // degrees the FOV widens at sprint speed
  speedEase: 3, // 1/s the speed framing eases in and out
  clearEase: 6, // 1/s the boom eases back out once a wall stops blocking it
}

// --- Bloxity (bloxity.js, avatar/) -------------------------------------------------
// SDK setting keys this game listens for; registering a listener makes the control
// appear in the portal's settings menu. (Fullscreen is applied by the portal itself.)
export const SETTINGS = {
  graphics_quality: { def: DEFAULT_GRAPHICS, type: 'enum', values: ['Auto', 'Low', 'Medium', 'High', 'Ultra'] },
  camera_sensitivity: { def: '1', type: 'number', min: 0.1, max: 5 },
  show_fps: { def: 'false', type: 'bool' },
  master_volume: { def: '80', type: 'number', min: 0, max: 100 },
  music_volume: { def: '80', type: 'number', min: 0, max: 100 }, // the ambience (wind, birds)
  background_transparency: { def: '0.9', type: 'number', min: 0.2, max: 1 }, // 0.9 = panels as designed
}

// No banners while the player plays (the user's decision): the game only ever reports the
// 'gameplay' screen, lobby and panels included, and Boxity keeps gameplay ads off unless a
// game asks for them with `show: true` (docs "Ads").
export const AD_SCREENS = { gameplay: {} }

// Boxity leaderboards. The game server reports the scores (backend src/reporting.ts).
export const LEADERBOARDS = [
  { id: 'wins', label: 'Wins', order: 'desc', mode: 'best', format: 'number', reset: 'none' },
  { id: 'escapes', label: 'Escapes', order: 'desc', mode: 'best', format: 'number', reset: 'none' },
]

// The base rig, measured from player.glb: origin at the feet, 6.4 units tall at bind pose.
export const RIG_HEIGHT = 6.4
// Bind-pose values of the rig nodes the SDK proportions drive.
export const RIG = { armOffsetX: 2, legOffsetX: 0.6, neckOffsetY: 0.6 }
// getProportions() ranges, straight from the SDK spec; clamped before they reach the scene graph.
export const PROPORTIONS = {
  height: { def: 1, min: 0.5, max: 1.6 },
  shoulderWidth: { def: 1, min: 0.5, max: 1.5 },
  armLength: { def: 1, min: 0.05, max: 3 },
  legOffsetX: { def: 1, min: -0.7, max: 5 },
  torsoScaleX: { def: 1, min: 0.3, max: 2 },
  neckHeight: { def: 1, min: 0.94, max: 1.2 },
  headScale: { def: 1, min: 0.3, max: 2.6 },
}

// Procedural animation (avatar/animator.js), ported from Clean Leaves for Loot.
// Rotations are radians in CHARACTER space: +X swings a limb backward, +Y yaws, +Z rolls.
const deg = (d) => (d * Math.PI) / 180
export const ANIM = {
  airborneDelay: 0.07, // s off the ground before the air pose (ignores a step down a ledge)
  // Walk -> run is one cycle at two depths; phase advances with distance travelled.
  locomotion: {
    minFrequency: 0.7,
    maxFrequency: 3.6,
    strideDistance: 2.6, // m per cycle
    idleSpeed: 0.6,
    walkSpeed: 1.5,
    runSpeed: 5, // PHYSICS.walkSpeed: a full run pose
    sprintSpeed: 8, // PHYSICS.sprintSpeed
    hipSwing: { walk: deg(22), run: deg(42), sprint: deg(56) },
    kneeBend: { walk: deg(30), run: deg(58), sprint: deg(72) },
    armSwing: { walk: deg(18), run: deg(36), sprint: deg(52) },
    elbowBend: { walk: deg(14), run: deg(44), sprint: deg(70) },
    torsoTwist: { walk: deg(4), run: deg(7), sprint: deg(9) },
    torsoLean: { walk: deg(3), run: deg(10), sprint: deg(18) },
    headCounterTwist: { walk: deg(2), run: deg(4), sprint: deg(5) },
    torsoRoll: { walk: deg(2), run: deg(3), sprint: deg(3) },
    bob: { walk: 0.03, run: 0.07, sprint: 0.09 }, // m, on the avatar root
    bankAngle: deg(9),
    bankRate: 8,
  },
  idle: {
    breathFrequency: 0.35,
    breathAmount: deg(1.8),
    breathBob: 0.007,
    basePose: {
      ArmL1: { x: deg(-4), z: deg(8) },
      ArmL2: { x: deg(12) },
      ArmR1: { x: deg(-4), z: deg(-8) },
      ArmR2: { x: deg(12) },
      LegL1: { x: deg(-4) },
      LegR1: { x: deg(4) },
    },
  },
  airborne: {
    rise: {
      LegL1: { x: deg(-38) }, LegR1: { x: deg(8) }, LegL2: { x: deg(62) }, LegR2: { x: deg(40) },
      ArmL1: { x: deg(-40), z: deg(34) }, ArmR1: { x: deg(-30), z: deg(-34) },
      ArmL2: { x: deg(30) }, ArmR2: { x: deg(30) }, Spine1: { x: deg(6) },
    },
    fall: {
      LegL1: { x: deg(-14) }, LegR1: { x: deg(10) }, LegL2: { x: deg(22) }, LegR2: { x: deg(18) },
      ArmL1: { x: deg(-70), z: deg(40) }, ArmR1: { x: deg(-60), z: deg(-40) },
      ArmL2: { x: deg(20) }, ArmR2: { x: deg(20) }, Spine1: { x: deg(-4) },
    },
    velocityReference: 8, // m/s vertical speed that reads as fully rising / falling
  },
  landing: {
    duration: 0.16,
    pose: {
      LegL1: { x: deg(-34) }, LegR1: { x: deg(-34) }, LegL2: { x: deg(58) }, LegR2: { x: deg(58) },
      ArmL1: { x: deg(-18), z: deg(20) }, ArmR1: { x: deg(-18), z: deg(-20) }, Spine1: { x: deg(14) },
    },
    bobY: -0.2,
  },
  // Sitting at the wheel of the bus: thighs forward, shins down, hands on the wheel.
  // `input.steer` (-1..1) leans the arms into the turn.
  seated: {
    LegL1: { x: deg(-88) }, LegR1: { x: deg(-88) }, LegL2: { x: deg(84) }, LegR2: { x: deg(84) },
    ArmL1: { x: deg(-62), z: deg(10) }, ArmR1: { x: deg(-62), z: deg(-10) },
    ArmL2: { x: deg(28) }, ArmR2: { x: deg(28) }, Spine1: { x: deg(-4) },
  },
  transitions: { toLocomotion: 0.14, toAirborne: 0.12, toLanding: 0.06 }, // s to blend a pose change
}

export const FONT_FAMILY = 'Fredoka'

export function clamp(n, min, max) {
  return n < min ? min : n > max ? max : n
}

// Coerce one raw SDK string against its SETTINGS entry.
export function coerceSetting(key, raw) {
  const spec = SETTINGS[key]
  if (!spec) return raw
  const value = raw === '' || raw == null ? spec.def : raw
  if (spec.type === 'bool') return value === 'true' || value === true
  if (spec.type === 'enum') return spec.values.includes(value) ? value : spec.def
  const n = Number(value)
  return clamp(Number.isFinite(n) ? n : Number(spec.def), spec.min, spec.max)
}

// --- Workshop + intro cutscene (level/workshop.js, level/cutscene.js) ----------------
// Where a departed bus takes the player: the repair yard, built far from the lobby
// (which is hidden while the player is there). All set positions are local to
// WORKSHOP.origin: the garage's bay faces +Z, the wrecked bus pokes out of it.
export const WORKSHOP = {
  origin: { x: 0, z: 1400 },
  fence: { minX: -34, maxX: 36, minZ: -32, maxZ: 44 },
  garage: { x: 0, z: -13, w: 36, d: 26, h: 9, bayX: -7, bayW: 11, bayH: 6.2 },
  bus: { x: -7, z: 8 }, // wreck centre; it faces +Z, its rear 4.6 m inside the bay
  // The workshop bus is the big low-floor model (bus.js BUS: ~25 m long, 7 m wide,
  // 4.4 m tall); its cabin (level/ridebus.js) is built on the shell's own floor.
  busScale: BUS_SCALE,
  start: { x: -26, z: 36, facing: Math.PI * 0.85 }, // where the cutscene begins (player feet)
  free: { x: -7, z: 26, facing: Math.PI }, // where control is handed back if the scene is skipped
  trees: 70, // instanced trees outside the fence at full detail
}

// The intro: the actor (the player's own avatar) jogs a path of waypoints while the
// camera cuts between shots. Events: 'pN' = the actor reaches waypoint N, 'lN' = it
// leaves waypoint N, 'end' = the last waypoint's wait is over. A waypoint's `wait`
// is a minimum: the actor also stays until the dialogue line shown there is closed.
// cam: 'fixed' (position, look at a point or the actor) or 'follow' (offset behind
// the actor, smoothed). Positions are set-local metres; `push` dollies in slowly.
export const CUTSCENE = {
  runSpeed: 6.5, // m/s the actor jogs between waypoints
  letterbox: 0.12, // fraction of the screen height each bar covers
  typeRate: 36, // characters per second the dialogue types out
  readTime: 1.6, // s a fully typed line stays before it closes by itself
  fade: 0.6, // s fade in at the start and out at the end
  path: [
    // Jog past the wreck's nose, into the bay down its right, round the back, out down its left.
    { x: -26, z: 36 }, { x: -2.2, z: 24 }, { x: -2.2, z: 8 }, { x: -2.2, z: -7 }, { x: -11.8, z: -7 },
    { x: -11.8, z: 22 }, { x: -7, z: 24.5, wait: 1.2, face: Math.PI },
    // Then off to one side, turn round and size up the job.
    { x: -18, z: 27, wait: 1.0, face: Math.PI * 0.78 },
  ],
  shots: [
    { until: 'p2', cam: 'fixed', pos: [-31, 1.6, 42], look: 'actor', lookHeight: 1.4, fov: 58 },
    { until: 'p4', cam: 'fixed', pos: [10, 2.6, -14], look: 'actor', lookHeight: 1.2, fov: 62 },
    { until: 'p6', cam: 'follow', offset: [0.35, 1.75, -2.6], lookHeight: 1.5, fov: 66 },
    { until: 'l6', cam: 'fixed', pos: [-9, 1.8, 30], look: [-6, 2, 16], fov: 62, push: 0.03 },
    { until: 'end', cam: 'fixed', pos: [5, 1.7, 36], look: [-9, 2.2, 14], fov: 56, push: 0.04 },
  ],
  lines: [
    { at: 'p6', delay: 0.35, text: 'No wheels, and the engine is a pile of rust...' },
    { at: 'p7', delay: 0.3, text: "Hmm... we've got some work to do." },
  ],
}

// The repair job after the intro (level/repair.js): carry the parts from the garage
// to the wreck and hold E (or the on-screen button) at each glowing slot to fit them.
// Positions are set-local (WORKSHOP.origin). Slots are where the part ends up;
// `stand` is where the player stands to fit it.
export const REPAIR = {
  pickHold: 0.5, // s E is held to pick a part up
  fitHold: 2, // s E is held to fit a part
  reach: 2.2, // m from a part / stand point that the prompt appears
  reward: { cash: 400, wins: 1 },
  // Parts are the bus's own wheels and engine: x, z on the floor, y = centre.
  parts: [
    { id: 't1', kind: 'tyre', x: 15.5, y: 1.05, z: -8 },
    { id: 't2', kind: 'tyre', x: 15.5, y: 1.05, z: -10.5 },
    { id: 't3', kind: 'tyre', x: 15.5, y: 1.05, z: -13 },
    { id: 't4', kind: 'tyre', x: 15.5, y: 1.05, z: -15.5 },
  ],
  // The engine is not in the garage: it is buried in one of the scrapyard's junk piles
  // (yard, east side). Hold E `searchHold` s to search a pile; the `engineIn`-th pile
  // searched has it (the others give scrap Cash or nothing). x, z = the pile, r = reach.
  scrapyard: {
    searchHold: 1.2,
    engineIn: 3,
    scrapCash: 15,
    piles: [
      { kind: 'car', x: 27, z: 12, r: 3.6 },
      { kind: 'tyres', x: 22, z: 21, r: 2.4 },
      { kind: 'crates', x: 30, z: 24, r: 2.6 },
      { kind: 'metal', x: 24, z: 32, r: 2.6 },
      { kind: 'drums', x: 31, z: 37, r: 2.2 },
    ],
  },
  // The tool cart in the yard: the wrench (tyres), the welder (the cage) and a jerry can (fuel).
  cart: { x: 4.5, z: 12 },
  // Slots on the wreck (bus at WORKSHOP.bus: wheels at bus-local x +-3.1, z 10.4 / -9.25;
  // the engine goes in under the hood). Stand points are in the lanes beside the bus.
  slots: [
    { kind: 'tyre', side: -1, x: -10.1, y: 1.05, z: 18.4, stand: { x: -11.8, z: 18.4 } },
    { kind: 'tyre', side: 1, x: -3.9, y: 1.05, z: 18.4, stand: { x: -2.2, z: 18.4 } },
    { kind: 'tyre', side: -1, x: -10.1, y: 1.05, z: -1.25, stand: { x: -11.8, z: -1.25 } },
    { kind: 'tyre', side: 1, x: -3.9, y: 1.05, z: -1.25, stand: { x: -2.2, z: -1.25 } },
    { kind: 'engine', x: -7, y: 2.6, z: 18.6, stand: { x: -7, z: 22.6 } },
  ],
  guide: { chevrons: 64, spacing: 0.8, speed: 1.6 }, // floor arrow trail to the current target
}

// After the bus is fixed (level/tutorial.js, GAME_DESIGN.md section 1): weld the cage
// (welder) and fuel it from a jerry can (the depot then tops the tank off). Then it
// pays `reward` and hands over the Axe. Each tool stays in the hotbar.
export const TUTORIAL = {
  weldHold: 2.5, // s to weld the cage
  pourHold: 1.6, // s to pour the yard's jerry can (the depot then fills the tank)
  reach: 2.4, // m from a task point that its prompt appears
  reward: { cash: 150, wins: 1 }, // the cage welded and the tank full
}

// Tools (hotbar, after the weapons): picked up once in the tutorial, kept in the save.
export const TOOLS = {
  wrench: { name: 'Wrench' },
  welder: { name: 'Welder' },
  shovel: { name: 'Shovel' },
  axe: { name: 'Axe' },
}
export const TOOL_ORDER = ['wrench', 'welder', 'shovel', 'axe']

// The drive to the prison (level/route.js, level/trip.js, level/ridebus.js).
// Set-local metres (WORKSHOP.origin): the road leaves the yard through a gate in
// the south fence (+Z) and winds south to the prison.
export const TRIP = {
  gate: { x: -7, z: 44, halfWidth: 6.5 }, // opening in the yard's south fence
  minutes: 60, // the drive at max speed; `length`, `displayMiles` and `checkpoints` are derived below
  roadHalf: 7, // m, two 7 m lanes (the bus is 7 m wide)
  shoulder: 2, // m of gravel each side
  rail: 10.5, // m from the centre line to the guard rails
  checkpointEvery: 5000, // m between checkpoint gantries (each pays `checkpointCash`)
  checkpointCash: 8, // per prisoner aboard

  // Getting off anywhere: on the road the door opens by itself once the bus has stood
  // still (under `stopBelow` m/s) for `openAfter` s, and shuts as it moves off.
  door: { stopBelow: 0.4, openAfter: 0.8 },
  // Walkable ground off the bus (level/groundpatch.js): a heightfield of the road and
  // land `size` m square at `cell` m, rebuilt round the player once they are `recenter`
  // m from its middle. `killDepth`: fallen this far under the ground = respawn.
  ground: { size: 64, cell: 1, recenter: 16, killDepth: 6 },
  // Shape of the road's middle (routepath.js): sines { a: amplitude m, w: wavelength m,
  // phase (omit = seeded from STREAM.seed), fade: m over which the term eases in after the
  // gate ramp and out before the prison ramp (0 = just those ramps) }. Incommensurate
  // wavelengths, so it never visibly repeats. Curvature rule: sum a/w² <= 1/300 (keeps the
  // bends gentle at 63 mph); the total amplitude stays well inside the 600 m grass.
  // The first two keep the old 2.6 km road's shape out of the gate.
  bends: [
    { a: 30, w: 190, phase: 0, fade: 0 },
    { a: 9, w: 71, phase: 1.3, fade: 0 },
    { a: 26, w: 613, fade: 1200 },
    { a: 22, w: 1370, fade: 2700 },
  ],
  // Height of the road (routepath.js roadY): sines { a: amplitude m, w: wavelength m,
  // phase (omit = seeded) }, the same idea as `bends` but up and down. Grade rule:
  // sum a*2π/w <= ~0.12 (12% only where every term climbs at once; ~5% typical).
  // Crest rule: sum a*(2π/w)² <= 6e-4 (under 0.5 m/s² of lift over a crest at 63 mph).
  rise: [
    { a: 1.5, w: 470 },
    { a: 5, w: 1100 },
    { a: 14, w: 2600 },
    { a: 30, w: 6300 },
  ],
  // Each area scales the rise (`hills` in AREAS: 0.6 the desert flats .. 1.65 the mountains)
  // and the mountain areas add a long pass (`pass` 0..1 in AREAS): one more sine that
  // carries the road over a high saddle and down the far side. Grades reach ~15-18% there.
  pass: { a: 24, w: 4400 },
  riseIn: [300, 2000], // route z: flat until the yard's grass square ends, fully in by the second
  riseOut: [5000, 250], // m before the road end: back to flat ground at the prison
  bank: 0.045, // max cross-slope on the tightest bend (rise over run, ~2.6°), outside edge high
  // Arcade driving (m, s): the bus is moved by trip.js, not by Rapier.
  drive: {
    maxSpeed: 28, // m/s (63 mph)
    reverseSpeed: 7,
    accel: 5.6, // m/s^2 of drive at full throttle in 3rd gear at peak torque (lower gears pull harder)
    brake: 12, // m/s^2 service brakes on dry tarmac (x weather grip)
    coast: 0.55, // m/s^2 rolling drag with no throttle (engine braking is added per gear)
    aero: 0.0034, // air drag, m/s^2 per (m/s)^2 (2.7 m/s^2 at 63 mph)
    offRoadSpeed: 16, // speed cap off the tarmac (gravel, grass, fields, sand, snow): the bus goes anywhere, slower
    gradePull: 0.9, // fraction of g * grade that slows the bus uphill / pushes it downhill
    climbSlow: 1.1, // uphill top-speed loss per unit grade (on top of the engine running out of pull)
    steerRate: 2.2, // 1/s the wheel turns toward the stick
    centerRate: 3.4, // 1/s the wheel returns to centre when let go
    maxSteer: 0.5, // rad at the front wheels
    wheelBase: 19.65, // the model's axles (bus.js BUS.wheel: z 10.4 and -9.25)
    mphPerMs: 2.237,
    // Pedals (keys and sticks are digital-ish): how fast the throttle and brake build and let off, 1/s.
    pedal: { up: 2.6, down: 5, brakeUp: 4.5 },
    // Automatic gearbox (diesel): top speed per gear at `redline` rpm, the drive multiplier
    // per gear (low gears pull harder), shift points and how long a shift cuts the power.
    gears: { top: [6.5, 11.5, 17, 23, 30.5], pull: [1.45, 1.2, 1, 0.84, 0.7], idle: 650, redline: 2500, up: 2150, down: 1150, shift: 0.42, cut: 0.12 },
    engineBrake: 0.9, // m/s^2 of engine braking off the throttle, at the redline (less at low rpm)
    // Tyres: the most sideways grip (m/s^2) before the bus washes wide (understeer; x weather
    // grip, x `offRoadGrip` off the tarmac), how much steer still bites past it, and how
    // long the heavy body takes to follow the wheels into a turn (s).
    grip: 5.2,
    offRoadGrip: 0.72,
    slide: 0.22,
    yawLag: 0.22,
    // Sprung body (trip.js suspension): natural frequencies (Hz) and damping ratios for
    // the body on its springs, and how far braking / accelerating pitch it and cornering
    // rolls it. `tyreHz` is the wheel on its tyre, `travel` the bump-stop travel (m).
    susp: {
      heaveHz: 1.25, pitchHz: 1.05, rollHz: 1.15, damp: 0.32,
      dive: 0.0011, // body slope per m/s^2 of braking / accelerating (nose down braking; ~0.8° at full brakes)
      lean: 0.0075, // body roll slope per m/s^2 sideways (leans out of a turn; ~2.3° at 5 m/s^2)
      tyreHz: 9, tyreDamp: 0.45, travel: 0.32,
      rough: [0, 0.03, 0.04], // ground undulation amplitude (m): tarmac (smooth), gravel / grass, dirt side road
      roughW: 7, // m, wavelength of the undulation (long: a gentle rocking off-road, never a buzz)
      hit: 2.5, // m/s of wheel speed into the bump stops that sounds a thump
    },
    // The driver's head on the seat (cockpit camera): sways against the bus's accelerations.
    head: { hz: 2.1, damp: 0.42, k: 0.012, max: 0.16, tilt: 0.35 },
  },
  // Bus-local metres below (origin on the ground under its middle, +Z forward, door on -X).
  board: { x: -4.8, z: 6.2 }, // just outside the front door (the guide leads here once the bus is fixed)
  boardHold: 0.3, // s, hold E on a seat to sit / stand
  seatReach: 1.6, // m, a seat this close (on the same level) offers Sit / Drive Bus
  seatLook: 0.8, // m, seats are picked nearest a point this far ahead of the player
  orderView: { pos: [2.48, 2.51, 7.15], look: [1.9, 2.22, 8.06] }, // the driver glances at the order monitor
  cockpit: { pos: [2.6, 2.51, 7.16], look: [2.6, -6.29, 44.8] }, // driver's eyes just behind the wheel (up on the platform), looking a little down the road
  look: { yaw: 2.2, pitch: 0.9, back: 1.2 }, // cockpit mouse look: rad limits, 1/s it eases forward at speed
}
// Derived: m of road from the gate to the prison gate, what the trip bar calls it,
// and the checkpoint fractions (one every `checkpointEvery` m, none in the last 400 m).
TRIP.length = Math.round(TRIP.drive.maxSpeed * 60 * TRIP.minutes * LOBBY_SETUP.modes[RUN.road].road) // Quick Mode: half the road
TRIP.displayMiles = Math.round(TRIP.length / 1609)
TRIP.checkpoints = []
for (let d = TRIP.checkpointEvery; d < TRIP.length - 400; d += TRIP.checkpointEvery) TRIP.checkpoints.push(d / TRIP.length)

// The land along the road (routepath.js landY, chunks.js terrain grid). Route-space metres,
// distances measured sideways from the road's centreline.
// The strip next to the road follows TRIP.rail, so widening the road moves it too.
const RAIL = TRIP.rail
// Potholes in the road (routepath.js potholesIn / potholeY, chunks.js draws them): per
// chunk `perChunk` clusters on average (x the area's `potholes`, rising `grow` x by the
// prison), each 1..`cluster` holes `r` m across-radius and `d` m deep, kept `clear` m from
// stops, junctions, hazards and gantries. None before `start` m (the depot road).
// The bus thumps through them (trip.js suspension); a hard hit at speed wears the tyre.
// Bus particle effects (level/busfx.js): pools of one-shot puffs fired in turn.
// dust: wheel clouds (off the tarmac, wet spray, snow, desert haze), one every `every` s
// at full speed (slower when slow), from `from` m/s; exhaust: the tail pipe (bus frame
// `at`, behind the rear on the door side), a puff every `every` s at idle.
export const BUSFX = {
  dust: { pool: 12, count: 16, life: 1.7, size: 1.5, every: 0.09, from: 2.5 },
  exhaust: { pool: 7, count: 10, life: 1.5, every: 0.5, at: [-2.6, 0.2, -12.6] },
}

export const POTHOLES = {
  start: 900,
  perChunk: 2.2,
  grow: 0.8,
  cluster: 4,
  r: [0.75, 1.7], // sized for the 2.4x bus world (a real 0.3-0.7 m pothole)
  d: [0.08, 0.22],
  clear: 40,
  max: 40, // holes per chunk at most (instances per slot)
  wear: 0.9, // tyre points lost per m/s over `wearFrom` hitting one
  wearFrom: 12,
}

export const TERRAIN = {
  flat: RAIL + 0.7, // m: ground at road height out to here (shoulders, guard rails)
  blend: 24, // m past `flat` over which the ground eases onto the land (embankments, cuttings)
  ditch: { at: RAIL + 3, width: 1.8, depth: 0.45 }, // drainage dip just past the rails
  // Rolling relief: value-noise octaves { w: wavelength m, a: amplitude m }, faded in from
  // reliefIn[0] to reliefIn[1] m off the road so the road keeps its own line.
  relief: [
    { w: 260, a: 16 },
    { w: 110, a: 6 },
    { w: 42, a: 1.6 },
  ],
  reliefIn: [RAIL - 0.5, RAIL + 63],
  ridge: { from: 240, to: 520, h: 75, w: 700 }, // valley walls rising both sides (close the horizon), height varies over w m
  // Grid columns: m from the centreline (mirrored both sides), dense near the road: just
  // inside the rails (under the road's edge), past them, the ditch, then out to the walls.
  cols: [...[-0.1, 0.9, 3, 5.5, 9.5, 15.5, 23.5, 35.5, 51.5].map((d) => RAIL + d), 84, 114, 150, 200, 270, 360, 460, 560],
  rowStep: 8, // m between grid rows (a divisor of STREAM.chunk)
  tile: 10, // m per grass texture repeat
}

// Road detail (level/roadplan.js decides where, level/roadside.js builds it). Sizes are
// for the 4 m lane design and scale with the road (`k`). Bends are |bendAt| (1 = tightest).
export const ROADSIDE = {
  k: TRIP.roadHalf / 4,
  // Paint (m): double yellow centre lines `line` wide `gap` apart, white edge lines `edge`
  // wide `edgeIn` inside the tarmac edge; passing zones get one broken line (`dash` on, `cycle` repeat).
  paint: { line: 0.12, gap: 0.14, edge: 0.15, edgeIn: 0.15, dash: 3, cycle: 12 },
  // Passing zones (broken centre line): in `block` m pieces where the road ahead (`look` m)
  // bends less than `bend` and has no crest (road height curvature below `crest`).
  pass: { block: 96, look: 150, bend: 0.58, crest: -3.2e-4, from: 700, until: 600 },
  // Guard rails (in `block` m pieces, run on one piece past each end): where the land drops
  // more than `drop` m just past the rail, on the outside of bends past `bend`, and `gantry` m round gantries.
  rail: { block: 40, drop: 2.2, probe: 8, bend: 0.72, gantry: 40 },
  delineator: 40, // m between white reflector posts along stretches with no rail
  chevron: { bend: 0.7, gap: 30 }, // chevron boards on the outside of bends past `bend`
  warn: { bend: 0.7, ahead: 150, step: 10 }, // curve-ahead diamonds `ahead` m before a bend starts
  speed: { every: 4000, from: 1200, limit: 65 }, // speed limit signs (mph)
  // Utility poles on the driver's left (+x): `gap` m apart, `off` m past the rail, `h` m tall, wires sag `sag` m.
  poles: { gap: 45, off: 9, h: 9, sag: 0.9, from: 400 },
  // Field fences: in `block` m stretches, each side with `chance`, `off` m past the rail, posts `gap` m apart.
  fence: { block: 160, chance: 0.45, off: 17, gap: 5, from: 500 },
  verge: '#cdbb98', // worn gravel tint on the strip between the tarmac and the rails
}

// Areas along the road (level/areas.js). Each starts `at` km past the yard gate and runs
// to the next; neighbours blend over `blend` m (colours, relief, plants, haze, mountains).
//   ground / steep: land colour on the flat / on steep faces (multiplied over a neutral grass texture)
//   relief / ridge: multipliers on TERRAIN.relief and the valley walls' height
//   density: share of STREAM.treesPerChunk that grows; spread: how far from the road it reaches (1 = default)
//   plants: relative weights { pine, round, dead, cactus, bush, rock }; rock / bush: their tints
//   fences: multiplier on ROADSIDE.fence.chance
//   haze: horizon + fog tint and how much of it (0 = the plain sky)
//   peaks: the distant mountain ring (level/mountains.js): height m, mesa 0 (pointed) .. 1 (flat tops), colour
const FARMLAND = {
  ground: '#6cb24e', steep: '#a8946e', relief: 1, ridge: 1, density: 0.65, spread: 1,
  plants: { pine: 0.35, round: 0.55, dead: 0.02, bush: 0.1, rock: 0.05 }, rock: '#908c86', bush: '#5d8c3a', fences: 1.3,
  haze: { color: '#a9e2ff', k: 0 }, peaks: { h: 150, mesa: 0, color: '#93acbb' },
  hills: 1, pass: 0, potholes: 1,
}
// Each area also sets `rocks` (0..1: rockslides happen here) and `weather` (weights for weather.js).
// --- Weather on the road (level/weather.js; GAME_DESIGN.md step 11) ---
// Every `change` s (real time, rolled) the weather is drawn again from the area's weights
// (AREAS weather) and fades over `fade` s. A kind: `overcast` (sky and light toward `color`),
// `fog` (FOG distances x), `grip` (the bus's top speed x: a slick road), `rain` / `snow` /
// `dust` (particles round the camera, x WEATHER.drops / flakes), `lightning` ([min, max] s
// between flashes). Fog and storms hide roadblocks and spikes until you are close.
export const WEATHER = {
  change: [150, 360],
  fade: 20,
  drops: 900,
  flakes: 700,
  box: 34, // m round the camera the particles fill
  kinds: {
    clear: { icon: '', label: 'Clear', overcast: 0, fog: 1, grip: 1, color: '#ffffff', say: 'The sky clears up.' },
    rain: { icon: '🌧', label: 'Rain', overcast: 0.55, fog: 0.62, grip: 0.88, rain: 1, color: '#8d99a6', say: 'Rain is coming in. The road is slick: spikes are hard to see.' },
    storm: { icon: '⛈', label: 'Thunderstorm', overcast: 0.85, fog: 0.45, grip: 0.8, rain: 1.6, lightning: [5, 13], color: '#5f6873', say: 'A thunderstorm! Slow down: the road is slick and the view is short.' },
    fog: { icon: '🌫', label: 'Fog', overcast: 0.45, fog: 0.24, grip: 0.97, color: '#c9cfd4', say: 'Thick fog rolls in. Roadblocks will appear out of nowhere.' },
    snow: { icon: '❄', label: 'Snow', overcast: 0.5, fog: 0.42, grip: 0.72, snow: 1, color: '#dde4ea', say: 'Snow is falling. Icy road: keep it slow.' },
    dust: { icon: '🌪', label: 'Dust storm', overcast: 0.5, fog: 0.3, grip: 0.92, dust: 1, color: '#c8a473', say: 'A dust storm blows across the desert.' },
  },
}
// --- Difficulty curve (level/areas.js dangerAt) --------------------------------------
// One number, `danger`, says how hard the road is at a point. It starts well under 1 (the
// first stretch is very easy) and climbs exponentially toward the prison:
//   danger(f) = min + (max - min) * (e^(k f) - 1) / (e^k - 1),  f = 0 at the gate .. 1 at the prison
// With min 0.45, max 2.2, k 2.6: 0.45 at the gate, 0.58 a quarter in, 0.82 half way, 1.3 at
// three quarters, 2.2 at the prison (its average over the road is ~1, so a whole run earns
// about what it did with the old stepped area danger).
// It scales: how often roadblocks and spike strips come (/ danger), tolls and camp bounties
// (x danger), bandits' health and hits (x danger; one bandit fewer under `fewerBelow`, one more
// from `moreFrom`), how fast prisoners get agitated (x danger at the bus), how often the
// dangerous traits turn up at a police station (their weight x danger ^ `traitPow`), how
// often thieves strike, and the pay: per-mile and checkpoint pay x (1 - payK + payK x danger).
export const DIFFICULTY = {
  min: 0.45,
  max: 2.2,
  k: 2.6,
  fewerBelow: 0.7,
  moreFrom: 1.4,
  traitPow: 1.5,
  payK: 0.5, // hazard pay: 0.72x at the gate .. 1.6x at the prison
}
export const AREAS = {
  blend: 1500,
  list: [
    { name: 'farmland', label: 'Farmland', at: 0, ...FARMLAND, rocks: 0, weather: { clear: 0.62, rain: 0.28, fog: 0.1 } },
    {
      name: 'forest', label: 'Pine Forest', at: 16, ground: '#4c9140', steep: '#7a6750', relief: 1.4, ridge: 1.3, density: 1, spread: 0.7,
      plants: { pine: 0.82, round: 0.12, dead: 0.04, bush: 0.06, rock: 0.06 }, rock: '#85827c', bush: '#3f7a35', fences: 0.2,
      haze: { color: '#bfdcdc', k: 0.35 }, peaks: { h: 250, mesa: 0, color: '#7f9aa8' },
      rocks: 0, weather: { clear: 0.45, rain: 0.35, fog: 0.2 }, hills: 1.25, pass: 0, potholes: 0.8,
    },
    {
      name: 'mountains', label: 'Mountains', at: 33, ground: '#7f9466', steep: '#8a847c', relief: 2.2, ridge: 1.9, density: 0.55, spread: 0.9,
      plants: { pine: 0.55, rock: 0.35, dead: 0.08, bush: 0.06 }, rock: '#8d8a86', bush: '#5f7a4a', fences: 0.1,
      haze: { color: '#c9d6e3', k: 0.35 }, peaks: { h: 430, mesa: 0, color: '#8f9fb0' },
      rocks: 1, weather: { clear: 0.4, fog: 0.25, rain: 0.2, storm: 0.15 }, hills: 1.65, pass: 1, potholes: 1.3,
    },
    {
      name: 'desert', label: 'Desert', at: 50, ground: '#e6cb93', steep: '#c48d63', relief: 0.55, ridge: 0.75, density: 0.42, spread: 1.5,
      plants: { cactus: 0.34, bush: 0.36, rock: 0.24, dead: 0.06 }, rock: '#ba8e6b', bush: '#8c8448', fences: 0.12,
      haze: { color: '#f2dfba', k: 0.55 }, peaks: { h: 220, mesa: 0.85, color: '#cfa88c' },
      rocks: 0, weather: { clear: 0.68, dust: 0.32 }, hills: 0.6, pass: 0, potholes: 1.6,
    },
    {
      name: 'scrub', label: 'Dry Hills', at: 70, ground: '#aab25f', steep: '#a8865e', relief: 0.95, ridge: 0.9, density: 0.4, spread: 1.15,
      plants: { round: 0.32, pine: 0.1, bush: 0.36, rock: 0.16, dead: 0.06 }, rock: '#a09584', bush: '#77803f', fences: 0.8,
      haze: { color: '#dbe6d2', k: 0.25 }, peaks: { h: 175, mesa: 0.3, color: '#a5aeac' },
      rocks: 0, weather: { clear: 0.5, rain: 0.28, storm: 0.22 }, hills: 1.15, pass: 0, potholes: 1.4,
    },
    {
      name: 'frozen', label: 'Frozen Pass', at: 82, ground: '#e8eef3', steep: '#b4bec8', relief: 1.9, ridge: 1.7, density: 0.5, spread: 1,
      plants: { pine: 0.62, dead: 0.18, rock: 0.2 }, rock: '#9aa3ad', bush: '#7d8f86', fences: 0.05,
      haze: { color: '#e6eef5', k: 0.5 }, peaks: { h: 400, mesa: 0, color: '#dfe8f0' },
      rocks: 0.7, weather: { snow: 0.55, fog: 0.25, clear: 0.2 }, hills: 1.5, pass: 1, potholes: 1.8,
    },
  ],
}

// Long-route streaming (level/routepath.js now; level/chunks.js + origin.js later).
// See docs/ROUTE_STREAMING_PLAN.md. Route-space metres (= workshop-local).
export const STREAM = {
  chunk: 320, // m of road per chunk (multiple of 16: rows, posts, road texture, grass tile line up)
  behind: 2, // chunks kept behind the bus (the chase camera can look back)
  ahead: 3, // chunks kept ahead (loaded beyond FOG.far)
  fillsPerFrame: 1,
  shiftAt: 1600, // m from the scene origin before the world shifts
  seed: 1337,
  treesPerChunk: 80, // plants per chunk at full area density (AREAS density uses a share of them)
  drawPad: 60, // m past FOG.far (camera behind / beside the bus): roadside props farther than FOG.far + drawPad from the focus are fully fogged, so they are not drawn
}

// --- The end of the road (GAME_DESIGN.md step 12; level/finale.js, hud/finale.js) ---
// At the prison: a payout of `base` + `perPrisoner` for each prisoner delivered + `perStar`
// for each star, and `wins[stars - 1]` Wins.
// Stars (1..5): 1 for arriving, +1 for `stars.prisoners`+ delivered, +1 with no knockouts or
// faints, +1 with the engine and cage averaging `stars.condition`%+, +1 inside
// `stars.fastHours` game hours. There is one road (no New Game+): every ride is this one.
export const FINALE = {
  base: 600,
  perPrisoner: 450,
  perStar: 300,
  wins: [2, 3, 5, 7, 10],
  stars: { prisoners: 4, condition: 60, fastHours: 64 },
}
