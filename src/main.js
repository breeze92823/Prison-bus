import { ACESFilmicToneMapping, Clock, Group, PCFSoftShadowMap, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer } from 'three'
import { CAMERA, CLOCK, COARSE_POINTER, FOG, HEALTH, LOBBY_SETUP, PHYSICS, REPAIR, RENDER, TRIP, WORKSHOP } from './config.js'
import * as bloxity from './bloxity.js'
import { initNet, net, onLeaderboard, roster, saveNow, sendPose, sendStatus, syncAvatar } from './net.js'
import { createPlatform } from './platform.js'
import { createRemotePlayers } from './remotePlayers.js'
import { createCrew } from './crew.js'
import { createCrewView } from './level/crewview.js'
import { inputState, install as installInput, isKeyDown, onKey } from './input.js'
import { installTouch } from './touch.js'
import { createPlayerBody, interpolate as interpolatePlayer, player, resetPlayer, respawn } from './player.js'
import { getCameraSensitivity, setCameraSensitivity, syncYawToPlayer, update as updateCamera } from './camera.js'
import { onModeChanged, setMode, toggleMode } from './modes.js'
import { bodyCount, initPhysics, stepPhysics } from './physics.js'
import { initOrigin, origin, resetOrigin } from './origin.js'
import { createLighting } from './lighting.js'
import { createPostFx } from './postfx.js'
import { setNeonBloom } from './propkit.js'
import { createQuality } from './quality.js'
import { isMuted, setMasterVolume, setMusicVolume, setMuted, sfx, startAmbience, updateAmbience } from './audio.js'
import { addRideBonus, charge, claimReward, claimed, economy, keepForReload, onEconomy, owns } from './economy.js'
import { createHud } from './hud/hud.js'
import { createHunger } from './hunger.js'
import { clock as gameClock } from './clock.js'
import { buildLobby } from './lobby/index.js'
import { configureParticles, updateParticles } from './lobby/particles.js'
import { buildWorkshop } from './level/workshop.js'
import { createCutscene } from './level/cutscene.js'
import { createRepair } from './level/repair.js'
import { createTutorial } from './level/tutorial.js'
import { buildRoute } from './level/route.js'
import { buildMountains } from './level/mountains.js'
import { buildRideBus } from './level/ridebus.js'
import { createTrip } from './level/trip.js'
import { createStations } from './level/station.js'
import { createMap } from './level/map.js'
import { createStops } from './level/stops.js'
import { createMenu } from './hud/menu.js'
import { createLobbySetup } from './hud/lobbysetup.js'
import { needsReload, runMode, runModeId, saveSetup, setRideMode, setup as runSetup } from './runsetup.js'
import { createTeam } from './team.js'
import { createTeamCard } from './hud/teamcard.js'
import { PAD_HALF, PAD_X, PAD_Z } from './lobby/pads.js'
import { createReport } from './hud/report.js'
import { createPrisoners } from './level/prisoners.js'
import { createCombat } from './level/combat.js'
import { createViewModel } from './level/viewmodel.js'
import { createHazards } from './level/hazards.js'
import { createCamps } from './level/camps.js'
import { hasUpgrade } from './level/upgrades.js'
import { createWeather } from './level/weather.js'
import { createBusFx } from './level/busfx.js'
import { payOut, score } from './level/finale.js'
import { run } from './level/runstats.js'
import { createFinaleCard } from './hud/finale.js'
import { busSkin } from './perks.js'
import { BUS } from './lobby/bus.js'
import { CAMP_LIST, FUEL_STATIONS, HAZARD_LIST, SIDE_ROADS, STATION_LIST, centerX, stationLocal, stationRoute } from './level/routepath.js'
import { createRouteDebug } from './level/routedebug.js'
import { makeHeldItem } from './lobby/held.js'
import { buildDefaultCharacter } from './avatar/character.js'
import { applyProportions } from './avatar/loader.js'
import { buildLook } from './avatar/look.js'
import { disposeAnimator, makeAnimator } from './avatar/animator.js'

// Boot order: Bloxity SDK -> renderer + quality -> Rapier (async wasm) -> lighting,
// lobby, player body, HUD -> avatar (async, swaps in when ready) -> loop.
let lighting = null
let stations = null
let roadMap = null
let menu = null
let lobbySetup = null // the Create Lobby panel a bus pad opens (hud/lobbysetup.js)
let setupPad = -1 // the pad it was opened from
let team = null // the team pads (team.js): who hosts and joins which bus
let teamCard = null // the JOIN / team card (hud/teamcard.js)
// The team's shared ride (crew.js): one bus, teammates drawn by level/crewview.js.
const crew = createCrew({ toast: (text, kind) => hud?.toast(text, kind) })
let prisoners = null
let combat = null
let hazards = null
let camps = null
let weather = null
let lobby = null
let workshop = null
let route = null
let showFps = false

// --- Renderer ---------------------------------------------------------------
bloxity.init()
const renderer = new WebGLRenderer({
  // MSAA on the default framebuffer can't be toggled later: on for desktop only.
  antialias: !COARSE_POINTER,
  powerPreference: 'high-performance',
  stencil: false,
})
renderer.outputColorSpace = SRGBColorSpace
renderer.toneMapping = ACESFilmicToneMapping
renderer.toneMappingExposure = RENDER.exposure
renderer.shadowMap.type = PCFSoftShadowMap
document.body.appendChild(renderer.domElement)
installInput(() => bloxity.showMenu(), renderer.domElement) // Esc opens the portal menu

const scene = new Scene()
const camera = new PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far)
const postfx = createPostFx(renderer, scene, camera)

let preset = null
function resize() {
  const w = window.innerWidth
  const h = window.innerHeight
  renderer.setSize(w, h)
  postfx.setSize(w, h)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  if (preset) configureParticles(preset, renderer.domElement.height, CAMERA.fov)
}

// Quality: every level change lands here (auto or pinned by the portal setting).
const quality = createQuality(renderer, (next, scale) => {
  const firstTime = !preset
  preset = next
  renderer.shadowMap.enabled = next.shadows
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, next.dpr) * scale)
  lighting?.setShadows(next)
  postfx.configure(next)
  setNeonBloom(next.bloom)
  lobby?.setDetail(next)
  workshop?.setDetail(next)
  route?.setDetail(next)
  if (!firstTime) resize()
})
quality.start()
window.addEventListener('resize', resize)
resize()

function applySetting(key, value) {
  if (key === 'camera_sensitivity') setCameraSensitivity(value)
  else if (key === 'master_volume') setMasterVolume(value)
  else if (key === 'music_volume') setMusicVolume(value)
  // Boxity's background transparency: how solid the full-screen panels are (0.9 = as designed).
  else if (key === 'background_transparency') document.documentElement.style.setProperty('--panel-solid', `${Math.min(100, Math.round((value / 0.9) * 100))}%`)
  else if (key === 'graphics_quality') quality.setMode(value)
  else if (key === 'show_fps') showFps = !!value
}
bloxity.onSetting(applySetting)
for (const key of Object.keys(bloxity.settings)) applySetting(key, bloxity.settings[key])

// The lobby boards: the server's top players, with your own place in the last row when you are
// below them; just you while offline (or with no saved players yet).
function leaderboardRows(kind) {
  const rows = net.leaderboard?.boards?.[kind]
  const mine = { name: bloxity.displayName(), value: kind === 'wins' ? economy.wins : economy.escapes }
  if (!rows?.length) return [mine]
  const rank = net.leaderboard.ranks?.[kind]
  return rank > rows.length ? [...rows.slice(0, 9), { ...mine, rank }] : rows
}

// --- Physics, sky, lobby ----------------------------------------------------------
bloxity.loadingStep('Starting physics')
await initPhysics()

lighting = createLighting(scene, renderer, preset)
scene.fog.near = FOG.near
scene.fog.far = FOG.far

const fade = document.createElement('div')
fade.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;pointer-events:none;transition:opacity .45s;z-index:30'
document.body.appendChild(fade)

let hud = null
bloxity.loadingStep('Building the yard')
const beforeLobby = new Set(scene.children)
// The team pads (team.js, the game server's pads.ts): the first player on a pad hosts it (the
// Create Lobby panel), others join from the team card; when it leaves, everyone in the team rides
// the host's mode, in one shared bus (crew.js).
team = createTeam({
  toast: (text, kind) => hud?.toast(text, kind),
  onHost(i) {
    setupPad = i
    lobbySetup?.open()
  },
  onHostEnd: () => lobbySetup?.close(),
  // The bus has gone through the gate: black out and take them to the workshop. A road length
  // other than the one built at load (Quick Mode) reloads the page first (config.js reads it at
  // load), then departs straight away in that mode (LOBBY_SETUP.autostartKey).
  onDepart(ride) {
    setRideMode(ride.mode)
    crew.start(ride.members.length > 1 ? ride.team : '', ride.members.length)
    if (ride.members.length > 1) hud?.toast(`Your team of ${ride.members.length} is off, all in one bus!`, 'good')
    fade.style.opacity = '1'
    if (needsReload()) {
      saveSetup()
      saveNow()
      try {
        sessionStorage.setItem(LOBBY_SETUP.autostartKey, ride.mode)
      } catch {
        // No session storage: they land in the lobby and step on a pad again.
      }
      setTimeout(() => {
        crew.park() // our place in the team's ride, for after the reload
        keepForReload() // guests have no server save to come back to
        location.reload()
      }, 900)
      return
    }
    setTimeout(() => {
      enterWorkshop()
      fade.style.opacity = '0'
    }, 900)
  },
})
lobby = buildLobby(scene, preset, {
  sfx,
  leaderboardRows,
  team: () => team, // lobby/pads.js draws the pads from it
})
lobby.setDetail(preset)
// Everything the lobby added to the scene, so it can be hidden while the player is away.
const lobbyObjects = scene.children.filter((o) => !beforeLobby.has(o))

// --- Workshop: the intro cutscene, then the repair job ----------------------------------
bloxity.loadingStep('Building the workshop')
workshop = buildWorkshop(scene, preset)
route = buildRoute(scene, preset)
workshop.objects.push(route.root) // shown and hidden with the workshop
const mountains = buildMountains(scene)
workshop.objects.push(mountains.mesh)
const hazeRGB = [0, 0, 0]
let areaShown = null // the area the driver was last told about
workshop.setVisible(false)
let where = 'lobby'
const cutscene = createCutscene({
  sfx,
  name: () => bloxity.displayName(),
  onEnd() {
    syncYawToPlayer()
    if (repair.done) return // the team finished it during the intro
    repair.setActive(true)
    hud.toast('Fix the bus! Grab the wrench from the tool cart, then fit the tyres.')
  },
})
let tutorial = null
const repair = createRepair(scene, workshop, {
  sfx,
  crew,
  get hud() {
    return hud
  },
  held: () => heldId,
  selectTool: (id) => hud.selectItem(id),
  onComplete() {
    addRideBonus(REPAIR.reward.cash, REPAIR.reward.wins)
    hud.toast(`Bus fixed! +$${REPAIR.reward.cash} and +${REPAIR.reward.wins} Win`, 'good')
    // The repaired, drivable bus takes the wreck's place; the tutorial's second half
    // (cage, fuel, the road out) takes over the objective card.
    trip.show()
    repair.hideParts()
    repair.setActive(false)
    tutorial.start()
    crew.replay('tut:') // a teammate may be ahead
  },
  canBoard: () => trip.state === 'parked' && !trip.pinned && !trip.aboard, // still outside the bus

})
// Fade to black, run fn while it is dark, fade back.
function blackout(fn, ms = 450) {
  fade.style.opacity = '1'
  setTimeout(() => {
    fn()
    fade.style.opacity = '0'
  }, ms)
}
// The ride to prison: board, accept the order, drive, deliver.
const rideBus = buildRideBus()
// The results card at the prison: stars, payout, New Game+ (finale.js).
const finaleCard = createFinaleCard({ sfx })
// Bus upgrades show on the bus once bought (and when a save loads): upgrades.js.
const showUpgrades = () => {
  rideBus.setUpgrades(hasUpgrade)
  rideBus.setSkin(busSkin()) // the bus skin equipped in the lobby shop
}
showUpgrades()
onEconomy(showUpgrades)
const trip = createTrip(workshop, rideBus, {
  sfx,
  grip: () => weather?.grip() ?? 1, // weather.js: a slick road
  canAccept: () => tutorial?.canAccept(), // the depot tutorial: weld + fuel before the order
  crew,
  // The teammate at the wheel drove off while this player was still on the depot job.
  onTeamDrive() {
    cutscene.skip()
    repair.finish()
    repair.hideParts()
    repair.setActive(false)
    trip.show()
    tutorial.finish()
  },
  onCheckpoint: (z) => prisoners?.payTo(z), // each prisoner's per-mile pay
  onDeliver: () => prisoners?.deliver(), // and their delivery bonuses
  earn: (cash) => prisoners?.earn(cash), // checkpoint pay (a team's goes into its pot)
  onKnock: (v) => combat?.knock(v), // prisoners get agitated by crashes
  get hud() {
    return hud
  },
  sensitivity: getCameraSensitivity,
  night: () => lighting.night, // headlights
  timeScale: () => (import.meta.env.DEV ? timeScale : 1), // dev soak tests speed the drive up
  blackout,
  onExit(spot) {
    teleport(spot.x, spot.y ?? 0.2, spot.z, spot.facing)
  },
  onWarp(z) {
    route.prewarm(z)
  },
  // At the prison gate: score the trip, pay it, show the results card; then home.
  onArrive() {
    platform.death.cancel() // arrived while the death card was up: settle it first
    const result = score({ delivered: prisoners.roster.length, shares: prisoners.shares, condition: trip.condition, hours: (gameClock.day - 1) * 24 + gameClock.hours })
    payOut(result)
    claimReward('round-won', [], 0) // unlocks Hardcore (runsetup.js)
    const mode = runMode()
    if (mode.reward && !owns(mode.reward)) {
      claimReward(`${runModeId()}-win`, [mode.reward], 0)
      hud.toast(`${mode.name} cleared! You won the Spiked Warden bus. Equip it in BUS SKINS.`, 'good')
    }
    finaleCard.show(result, {
      onChoice() {
        blackout(() => {
          trip.reset()
          setWorld('lobby')
          respawn()
          syncYawToPlayer()
          hud.toast('Back in the yard. Pick a bus for the next ride!')
        }, 700)
      },
    })
  },
})
function setWorld(next) {
  platform.death.cancel() // a ride ending (or starting) never leaves the death card up
  where = next
  const inLobby = next === 'lobby'
  setMode(inLobby ? 'character' : 'player') // third person in the lobby, first person on a ride
  if (inLobby) resetOrigin() // the lobby is only ever seen at origin 0
  if (inLobby) lighting.setHaze(null, 0) // the road's area haze stays on the road
  if (inLobby) lighting.clearClock() // the lobby is always in daylight
  if (inLobby) {
    crew.leave()
    crewView?.clear()
    team?.landed() // back from a ride: on no pad, in no team
    setRideMode(null) // a team ride's mode was the host's; the panel shows this player's own again
  }
  gameClock.running = !inLobby
  for (const o of lobbyObjects) o.visible = inLobby
  if (!inLobby) remotes.clear()
  workshop.setVisible(!inLobby)
  document.body.classList.toggle('in-workshop', !inLobby)
  repair.setActive(false)
  tutorial?.reset()
  roadMap?.close()
  menu?.close()
  prisoners?.reset() // a new trip starts with an empty bus
  combat?.reset()
  hazards?.reset()
  camps?.reset()
  stations?.reset() // a nozzle in hand goes back on its pump
}
function enterWorkshop() {
  gameClock.reset() // a new trip starts in the morning
  roadMap?.reset() // and with the road unexplored
  setWorld('workshop')
  trip.reset()
  repair.reset()
  route.prewarm(WORKSHOP.bus.z) // the yard end of the road, while the teleport is still dark
  cutscene.start()
  crew.enter() // what teammates who got here first have already done
}
// Respawn: in the workshop it takes the player back to the lobby (rounds come later).
function respawnAny() {
  if (cutscene.active) return
  if (where !== 'workshop') {
    respawn()
    return
  }
  blackout(() => {
    trip.reset()
    setWorld('lobby')
    respawn()
  }, 500)
}
configureParticles(preset, renderer.domElement.height, CAMERA.fov)
createPlayerBody()
initOrigin(scene, camera) // floating origin for the long drive (origin.js)
syncYawToPlayer()
startAmbience()

function teleport(x, y, z, facing = player.facing) {
  resetPlayer({ x, y, z }, facing)
  syncYawToPlayer()
}

// --- Player avatar + held item ----------------------------------------------------------
const playerGroup = new Group()
scene.add(playerGroup)
let avatar = null
let animator = null
let generation = 0
let avatarReady = false
const held = makeHeldItem(scene)
const remotes = createRemotePlayers(scene) // the others in the lobby
const crewView = createCrewView(scene, { crew, trip, roster, toast: (text, kind) => hud?.toast(text, kind) })
// Chat bubbles go over whoever is drawn, in the lobby or on the ride.
const drawnPlayers = {
  say(message) {
    remotes.say(message)
    crewView.say(message)
  },
}

function setAvatar(next) {
  disposeAnimator(animator)
  if (avatar) {
    avatar.userData.dispose?.()
    playerGroup.remove(avatar)
  }
  avatar = next
  playerGroup.add(avatar)
  animator = makeAnimator(avatar)
  held.attach(avatar)
}
setAvatar(buildDefaultCharacter())

async function loadAvatar() {
  const mine = ++generation
  try {
    const group = await buildLook({
      equipped: bloxity.getEquippedAvatar(), // the signed-in player's, or the guest's
      proportions: bloxity.getProportions(),
      outfitKey: bloxity.getOutfitKey(),
      skinTextureUrl: bloxity.getSkinTextureUrl(),
    })
    if (mine !== generation) return group.userData.dispose?.()
    setAvatar(group)
  } finally {
    if (mine === generation) avatarReady = true
  }
}
let signedIn = null // who the avatar was last built for
bloxity.subscribeAuth((s) => {
  const now = s.ready ? (s.user?._id ?? 'guest') : 'boot'
  if (now !== signedIn) {
    signedIn = now
    loadAvatar()
    for (const b of lobby.boards) b.refresh()
  }
})
bloxity.onAvatarChanged(() => {
  loadAvatar()
  syncAvatar() // the others see the new look too
})
bloxity.onProportionsChanged(() => {
  applyProportions(avatar, bloxity.getProportions())
  syncAvatar()
})
// Boxity's Reset Character: at once, even from the death card.
bloxity.onRespawnRequest(() => {
  platform.death.cancel()
  respawnAny()
})

// --- HUD + interactions --------------------------------------------------------------
const PROMPTS = {
  'bundle:inferno': () => ['Inferno Bundle', () => hud.openPanel('shop', 'bundle-inferno')],
  'bundle:volt': () => ['Volt Bundle', () => hud.openPanel('shop', 'bundle-volt')],
  exclusive: () => ['Spiked Warden bus', () => hud.openPanel('shop', 'bus-armored')],
  gold: () =>
    claimed('gold')
      ? ['Gold Bus Skin (claimed)', () => hud.openPanel('vehicles', 'bus-gold')]
      : [
          'Claim Gold Bus Skin',
          () => {
            if (claimReward('gold', ['bus-gold'], 800)) {
              sfx.buy()
              hud.toast('Thanks for following! Gold Bus Skin + $800', 'good')
            }
          },
        ],
}
let promptAction = null
// Nearest lobby interactable in range drives the prompt button; with none, the
// held food's "Eat" prompt (hold E / the button).
function lobbyPrompt(p, dt, pressing) {
  let best = null
  let bestD = Infinity
  for (const it of lobby.interactables) {
    const d = Math.hypot(p.x - it.x, p.z - it.z)
    if (d < it.radius && d < bestD) {
      best = it
      bestD = d
    }
  }
  if (best && !hud.isOpen()) {
    const [text, action] = PROMPTS[best.id]()
    promptAction = action
    hud.setPrompt(`<kbd>E</kbd>${text}`)
  } else {
    promptAction = null
    const r = hud.isOpen() ? null : hunger.prompt(dt, heldId, pressing)
    hud.setPrompt(r ? `<kbd>E</kbd>${r.text}` : null, r ? r.progress : null)
  }
}
hud = createHud({
  sfx,
  onRespawn: () => respawnAny(),
  onToggleSound: () => setMuted(!isMuted()),
  isMuted,
  onHotbar: (id) => (heldId = id),
  onPrompt: () => promptAction?.(),
  onPanel: () => {},
  onMap: () => where === 'workshop' && roadMap?.toggle(),
})
bloxity.onReservedAreas((areas) => hud.setReserved(areas))
// Ads, emotes, chat, badges, gameplay reporting and the death card (platform.js). Made before the
// panels below, so while dead its keys come first.
const platform = createPlatform({ sfx, hud: () => hud, blackout, remotes: drawnPlayers, animator: () => animator })
onEconomy(() => {
  for (const b of lobby.boards) b.refresh()
})
let heldId = 'baton' // hotbar slot 1 starts selected
let heldShown // what the hand shows (empty while carrying a part or in a cutscene)
// Fuel stations on the road: pumps, the shop, the Unlimited Fuel pedestal (station.js).
stations = createStations({ scene, sfx, hud, trip })
// The road map with fog of war (M / the MAP button).
roadMap = createMap({ trip, sfx, onOpen: () => document.exitPointerLock?.() })
// Diners and mechanic garages (stops.js) open their menus in this panel (hud/menu.js).
menu = createMenu({ sfx })
// The Create Lobby panel (the host of a bus pad): OKAY opens the team and starts the countdown,
// EXIT frees the pad and steps the player back off it.
const stepOff = (i) => i >= 0 && teleport(PAD_X[i], 0.3, PAD_Z + PAD_HALF + 2.5, Math.PI)
lobbySetup = createLobbySetup({
  sfx,
  hud,
  onOkay() {
    saveSetup()
    void team.create({ max: runSetup.maxPlayers, mode: runSetup.mode, friendsOnly: runSetup.friendsOnly })
    hud.toast(runSetup.maxPlayers > 1 ? `${runMode().name}: your team is open. Stay on the pad to depart!` : `${runMode().name}: stay on the pad to depart!`, 'good')
  },
  onExit() {
    team.cancel()
    stepOff(setupPad)
  },
})
// The team card: JOIN a team counting down on the pad you stand on, or LEAVE yours.
teamCard = createTeamCard({
  sfx,
  busy: () => lobbySetup.isOpen || hud.isOpen() || !!menu?.isOpen,
  onJoin: () => team.join(),
  onLeave() {
    const i = team.joined
    team.leave()
    stepOff(i)
  },
})
// What the team card shows this frame (null = nothing).
function teamView() {
  if (where !== 'lobby' || lobbySetup.isOpen) return null
  const i = team.joined >= 0 ? team.joined : team.offer
  if (i < 0) return null
  const b = team.pad(i)
  if (b.phase !== 'count') return null // the host is still setting up: their panel is up
  const m = LOBBY_SETUP.modes[b.mode] ?? LOBBY_SETUP.modes.normal
  return {
    kind: team.joined === i ? 'joined' : 'offer',
    host: b.hostName,
    modeId: LOBBY_SETUP.modes[b.mode] ? b.mode : 'normal',
    mode: { name: m.name, desc: m.desc },
    count: b.count,
    max: b.max,
    friends: !!b.friendsOnly,
    left: Math.max(0, Math.ceil((b.departAt - team.now()) / 1000)),
    members: team.members(i),
  }
}
const stops = createStops({ trip, hud, sfx, hunger: { get value() { return hunger.value }, set: (v) => hunger.set(v) }, menu, tutorialActive: () => tutorial.active, onPolice: (st) => prisoners.atDoors(st), policeWaiting: (st) => prisoners.waitingAt(st) })
// Police stations: Criminal Reports, prisoners seated in the bus, their pay (prisoners.js).
const report = createReport({ sfx })
prisoners = createPrisoners({ trip, hud, sfx, report, crew })
prisoners.setStops(STATION_LIST)
// Prisoner attacks, health and fighting back (combat.js). Dying: a blackout, a hospital
// bill, the attacker is taken back into custody (his pay is lost), and you and the bus
// are taken to the last police station (or you wake beside the bus before the first).
combat = createCombat({
  trip,
  hud,
  sfx,
  prisoners,
  onDeath(attacker) {
    run.knockouts++
    if (trip.pinned) trip.standUp() // nobody at the wheel: the bus brakes to a stop
    hud.setHealth(0)
    menu?.close()
    roadMap?.close()
    if (runMode().revives === false) {
      // Hardcore: no revives, the run is over (no bill either).
      platform.death.open({
        title: 'RUN OVER',
        text: `${attacker ? `${attacker.p.name} got the better of you.` : 'You were knocked out.'} Hardcore has no revives.`,
        bill: 0,
        ms: 1400,
        respawn() {
          trip.reset()
          setWorld('lobby')
          respawn()
          syncYawToPlayer()
          hud.toast('Hardcore run over. Back in the yard: pick a bus to try again!', 'bad')
        },
      })
      return
    }
    platform.death.open({
      title: 'KNOCKED OUT',
      text: attacker ? `${attacker.p.name} got the better of you.` : 'You were knocked out.',
      bill: HEALTH.deathBill,
      ms: 1400,
      respawn(waived) {
        const paid = waived ? 0 : charge(HEALTH.deathBill)
        if (attacker) {
          prisoners.remove(attacker)
          run.lost++
        }
        combat.calmAll()
        combat.revive()
        const st = prisoners.lastPolice
        if (st) {
          const q = stationRoute(st, -6, -24, { x: 0, z: 0 })
          trip.parkAt(q.x, q.z, st.side > 0 ? st.hd - Math.PI : st.hd) // facing along the road
        }
        const door = new Vector3()
        trip.toWorld([BUS.door.side * (BUS.W / 2 + 1.4), 0.2, (BUS.door.z0 + BUS.door.z1) / 2], door)
        teleport(door.x, door.y, door.z, trip.heading)
        const bill = waived ? 'The hospital bill was waived.' : `Hospital bill: -$${paid.toFixed(2)}`
        hud.toast(`You were knocked out!${attacker ? ` ${attacker.p.name} was taken back into custody (his pay is lost).` : ''} ${bill}`, 'bad')
      },
    })
  },
})
// Road hazards: spike strips, flats, bandit roadblocks, thieves (hazards.js).
hazards = createHazards({ trip, hud, sfx, menu, combat, prisoners, crew })
// Bandit camps and villages off the road: guards, loot, bounties (camps.js).
camps = createCamps({ trip, hud, sfx, combat, hazards, crew })
// Weather on the road: rain, storms, fog, snow, dust (weather.js).
weather = createWeather({ scene, lighting, hud, sfx, trip })
// Dust, spray, exhaust, pothole grit and sparks round the driven bus (busfx.js).
const busFx = createBusFx(scene, trip, { weather: () => weather })
// The tool in your hand on a ride (first person), swung with every hit.
const viewModel = createViewModel(scene, camera)
// A swing hits a bandit if one is in front of you, else a prisoner (or air).
const swing = () => {
  if (where !== 'workshop' || cutscene.active || hud.isOpen() || platform.paused || platform.death.active) return
  viewModel.swing()
  if (!hazards.swing(camera, heldId) && !camps.swing(camera, heldId)) combat.swing(camera, heldId)
}
// A left click swings. With the cursor captured at once; without it (the first click, or where
// the lock is refused) on release, if the mouse did not drag the view round.
let clickFrom = null
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || e.pointerType !== 'mouse') return
  if (document.pointerLockElement === renderer.domElement) swing()
  else clickFrom = { x: e.clientX, y: e.clientY }
})
window.addEventListener('pointerup', (e) => {
  if (e.button !== 0 || !clickFrom) return
  const still = Math.hypot(e.clientX - clickFrom.x, e.clientY - clickFrom.y) < 6
  clickFrom = null
  if (still && !document.pointerLockElement) swing()
}) // hunger is made just below
// The depot tutorial's second half (tutorial.js): weld, fuel.
tutorial = createTutorial({ crew, scene, workshop, trip, ride: rideBus, cart: repair.cart, sfx, hud, held: () => heldId, selectTool: (id) => hud.selectItem(id) })
// Hunger drains on the road; fainting at the wheel gets you up (the bus brakes to a stop).
const hunger = createHunger({
  hud,
  sfx,
  die: (request) => platform.death.open(request),
  onFaint() {
    run.faints++
    if (trip.pinned) trip.standUp()
    menu?.close()
    roadMap?.close()
    if (where === 'workshop') gameClock.advance(CLOCK.faintHours) // lost time
  },
})

let modeShowsAvatar = true
onModeChanged((mode) => {
  modeShowsAvatar = mode !== 'player'
})
const skipTime = () => (where === 'workshop' ? gameClock.advance(CLOCK.skipHours) : lighting.toggleDayNight())
onKey('KeyN', skipTime)
onKey('KeyF', () => swing())
onKey('KeyM', () => where === 'workshop' && !cutscene.active && roadMap.toggle())
onKey('KeyR', respawnAny)
onKey('KeyE', () => {
  if (cutscene.active) cutscene.next()
  else if (trip.state === 'order') trip.accept()
  else promptAction?.()
})
onKey('KeyQ', () => trip.decline())
onKey('Enter', () => cutscene.skip())
for (let i = 0; i < 9; i++) onKey(`Digit${i + 1}`, () => hud.selectSlot(i))
installTouch({ day: skipTime, respawn: respawnAny, attack: () => swing() })

const sunNow = { elevation: 0, azimuth: 0 }
// --- Loop -------------------------------------------------------------------
const clock = new Clock()
let shownLoading = true
let readySince = 0
let stepDist = 0
let wasGrounded = true
let fallSpeed = 0
let fpsTimer = 0
// Dev only: __game.timeScale speeds up the drive (soak tests); ?debug=route shows the route overlay.
let timeScale = 1
const routeDebug =
  import.meta.env.DEV && new URLSearchParams(location.search).get('debug') === 'route' ? createRouteDebug(renderer, { busZ: () => trip.busZ, chunks: () => route.stats(), origin: () => origin }) : null

// Departing after a reload (another road length): straight to the workshop once
// the avatar is in (or after a few seconds without it).
try {
  if (sessionStorage.getItem(LOBBY_SETUP.autostartKey)) {
    sessionStorage.removeItem(LOBBY_SETUP.autostartKey)
    fade.style.opacity = '1'
    const t0 = performance.now()
    const go = () => {
      if (!avatarReady && performance.now() - t0 < 5000) return setTimeout(go, 200)
      enterWorkshop()
      fade.style.opacity = '0'
    }
    go()
  }
} catch {
  // No session storage.
}

renderer.setAnimationLoop(() => {
  const raw = clock.getDelta()
  const dt = Math.min(raw, 0.1) // clamp huge frames (tab switch, breakpoint)
  const elapsed = clock.elapsedTime
  quality.frame(raw)
  if (platform.paused) return postfx.render() // a Boxity ad break
  routeDebug?.frameStart()

  crew.wire()
  stepPhysics(dt)
  interpolatePlayer()

  // At the wheel: the trip moves the bus (and owns the camera). In any seat (the
  // wheel or a passenger bench) the avatar is drawn sitting there.
  const driving = where === 'workshop' && !cutscene.active && trip.update(dt, camera)
  const seated = where === 'workshop' && !cutscene.active && trip.pinned
  if (where === 'workshop') trip.recenter() // floating origin: shift by whole chunks once the bus (with the player in it) is far from 0
  if (where === 'workshop') {
    route.update(trip.focusZ) // stream the road's chunks around the bus / player
    // The road's areas: haze on the horizon, distant mountains, and a toast on the way into a new one.
    lighting.setHaze(hazeRGB, route.areaHaze(trip.focusZ, hazeRGB))
    const area = trip.state === 'trip' ? route.areaLabel(trip.busZ) : null
    if (area && areaShown && area !== areaShown) hud.toast(`Entering: ${area}`)
    areaShown = area
  }
  if (driving && inputState.jump) trip.horn()
  if (seated) inputState.jump = false
  const p = player.renderPosition
  if (seated) {
    playerGroup.position.set(trip.seat.x, trip.seat.y, trip.seat.z)
    playerGroup.rotation.y = trip.seat.facing
  } else {
    playerGroup.position.set(p.x, p.y, p.z)
    playerGroup.rotation.y = player.facing
  }
  // The avatar shows in the third-person lobby and the intro cutscene; first person hides it.
  playerGroup.visible = cutscene.active || (modeShowsAvatar && (!seated || trip.showAvatar))
  const speed = seated ? 0 : Math.hypot(player.velocity.x, player.velocity.z)
  animator?.update(dt, { grounded: seated || player.grounded, speed, verticalVelocity: seated ? 0 : player.velocity.y, turn: 0, seated, steer: trip.steer })

  // Footsteps: two per stride, only on the ground; jump + landing thuds.
  if (player.grounded) {
    stepDist += speed * dt
    if (stepDist > 1.3 && speed > 1) { // m per footstep (half the run stride)
      stepDist = 0
      sfx.step(speed)
    }
    if (!wasGrounded && fallSpeed < -4) sfx.land(Math.min(1, -fallSpeed / 16))
  } else {
    if (wasGrounded && player.velocity.y > 3) sfx.jump()
    fallSpeed = player.velocity.y
  }
  wasGrounded = player.grounded

  if (cutscene.active) cutscene.update(dt, camera)
  else if (!driving) updateCamera(camera, dt)
  if (where === 'lobby') {
    team.stand(lobby.pads.padAt(p))
    team.update()
    lobby.update(dt, elapsed, p, camera)
    remotes.update(dt, p)
    sendPose(p.x, p.y, p.z, player.facing, speed)
  } else {
    workshop.update(elapsed)
    workshop.dust.visible = !seated // motes in the cab camera would fill the screen
    busFx.update(dt, elapsed)
    updateParticles(elapsed)
    // The team: send our feet (and the bus, if we drive it), draw theirs.
    crew.update(
      () => trip.snapshot(),
      () => crewView.feet({ hide: cutscene.active || platform.death.active, ready: !tutorial.active && (trip.state === 'parked' || trip.state === 'order') }),
    )
    crewView.update(dt, camera.position)
  }
  const wantHeld = where === 'workshop' && (cutscene.active || repair.carrying || seated) ? null : heldId
  if (wantHeld !== heldShown) {
    heldShown = wantHeld
    held.set(wantHeld)
  }
  held.update(playerGroup, dt)
  viewModel.update(dt, where === 'workshop' && !cutscene.active && !repair.carrying && !trip.seated && !platform.death.active ? heldId : null)
  sendStatus(where !== 'lobby', heldId)
  teamCard.show(teamView())
  // The day/night cycle runs on the road (not in the intro): the sun follows the clock.
  if (where === 'workshop') {
    if (!cutscene.active) gameClock.update(dt)
    gameClock.sun(sunNow)
    lighting.setClock(gameClock.night, gameClock.dusk, sunNow.elevation, sunNow.azimuth)
    hud.setClock(gameClock.text(), gameClock.night > 0.5, weather.icon)
    roadMap.update(dt, !cutscene.active)
    prisoners.update(dt)
  }
  weather.update(dt, { active: where === 'workshop' && trip.onRoad && !cutscene.active, z: trip.focusZ, camera })
  lighting.update(dt, playerGroup.position)
  if (where === 'workshop') mountains.update(camera.position)
  updateAmbience(dt)

  // Hunger: drains on the road (not in the lobby or the intro), faster when sprinting.
  const sprinting = !seated && player.grounded && inputState.sprint && speed > PHYSICS.walkSpeed + 0.3
  hunger.update(dt, { draining: where === 'workshop' && !cutscene.active && !platform.death.active, sprinting })
  hud.setHunger(hunger.fraction)

  const pressing = isKeyDown('KeyE') || hud.promptPressed()
  if (where === 'workshop') {
    // Repair job: hold E (or the prompt button) to pick up / fit parts.
    const free = !cutscene.active && !driving
    let r = cutscene.active ? null : repair.update(dt, elapsed, p, player.facing, free && pressing, free)
    // The fixed bus: hold E at any seat to sit (the driver's seat brings up the order),
    // and to stand up again (even at the wheel on the road: the bus brakes to a stop).
    // The tutorial's cage / fuel / road tasks first (runs every frame: carried loads, the guide).
    const tp = cutscene.active ? null : tutorial.update(dt, elapsed, p, player.facing, pressing, free && !trip.pinned)
    if (!r) r = tp
    // Prisoners' agitation and attacks, your health, first aid, re-locking (runs every frame).
    const cp = cutscene.active || platform.death.active ? null : combat.update(dt, { pos: p, heldId, pressing, free: free && !trip.pinned, camera })
    if (!r) r = cp
    const hzp = cutscene.active ? null : hazards.update(dt, { pos: p, heldId, pressing, free: free && !trip.pinned, time: elapsed })
    if (!r) r = hzp
    const cmp = cutscene.active ? null : camps.update(dt, { pos: p, heldId, pressing, free: free && !trip.pinned, time: elapsed })
    if (!r) r = cmp
    if (!r && !cutscene.active && trip.state !== 'off' && trip.state !== 'order') r = trip.prompt(dt, p, player.facing, pressing, camera)
    // Fuel stations (pumps, shop, pedestal) and the fuel cap; runs every frame (hose, shop goods).
    const sp = cutscene.active ? null : stations.update(dt, { pos: p, camera, heldId, pressing, free: free && !trip.pinned })
    if (!r) r = sp
    // Diner counters, garage service windows, welding the cage on the road.
    const op = cutscene.active ? null : stops.update(dt, { pos: p, heldId, pressing, free: free && !trip.pinned })
    if (!r) r = op
    // Otherwise the held food (not at the wheel, not while carrying a part).
    if (!r && free && !repair.carrying && !trip.seated) r = hunger.prompt(dt, heldId, pressing)
    promptAction = r?.action ?? null // a press (E / tap), not a hold
    hud.setPrompt(r && !hud.isOpen() ? `<kbd>E</kbd>${r.text}` : null, r ? r.progress : null)
  } else lobbyPrompt(p, dt, pressing)

  fpsTimer += raw
  if (fpsTimer > 0.5) {
    fpsTimer = 0
    const c = quality.current()
    hud.setFps(showFps, `${quality.fps.toFixed(0)} fps · ${quality.mode === 'Auto' ? 'Auto ' : ''}${c.name} ${Math.round(c.scale * 100)}%`)
  }

  platform.update({ riding: where !== 'lobby' })
  postfx.render()
  routeDebug?.update(raw)

  if (shownLoading) {
    readySince += dt
    if (avatarReady || readySince > 5) {
      shownLoading = false
      bloxity.notifyFirstFrame()
    }
  }
})

// The game server (net.js): saves a signed-in player's progress, shares the lobby and the boards.
sendPose(player.position.x, player.position.y, player.position.z, player.facing, 0) // for the join options
sendStatus(false, heldId)
onLeaderboard(() => {
  for (const b of lobby.boards) b.refresh()
})
initNet({ replaced: () => hud.toast('Signed in somewhere else: this tab is no longer saving online.', 'bad') })

window.addEventListener('beforeunload', bloxity.teardown)

if (import.meta.env.DEV) {
  // One call to the wheel: skip the cutscene and repair, board, accept the order.
  const devDrive = () => {
    setWorld('workshop')
    trip.reset()
    repair.reset()
    repair.finish()
    trip.show()
    tutorial.finish()
    repair.hideParts()
    trip.board(true)
    trip.accept()
    route.prewarm(trip.focusZ)
  }
  window.__game = {
    player, scene, renderer, camera, postfx, quality, economy, bodies: bodyCount, toggleMode, teleport, hud, lobby, workshop, cutscene, repair, trip, route, enterWorkshop, setWorld, devDrive, hunger, stations, stationList: STATION_LIST, fuelStations: FUEL_STATIONS, sideRoads: SIDE_ROADS, get roadMap() { return roadMap }, get prisoners() { return prisoners }, get combat() { return combat }, get hazards() { return hazards }, hazardList: HAZARD_LIST, get camps() { return camps }, campList: CAMP_LIST, get weather() { return weather }, get finale() { return finaleCard }, run, origin, gameClock, net, remotes, crew, crewView, platform,
    // Dev: the player's feet in station i's frame { a, c, y } (y above the lot).
    lotPos(i = 0) {
      const st = typeof i === 'object' ? i : STATION_LIST[i] // an index into every stop, or a stop
      const out = stationLocal(st, player.position.x + origin.x - WORKSHOP.origin.x, player.position.z + origin.z - WORKSHOP.origin.z, { a: 0, c: 0 })
      return { a: +out.a.toFixed(2), c: +out.c.toFixed(2), y: +(player.position.y - st.y).toFixed(2) }
    },
    // Dev: the bus parked on the road `back` m before fuel station i (0-based), engine running.
    toStation(i = 0, back = 90) {
      if (trip.state !== 'trip') devDrive()
      const st = FUEL_STATIONS[i]
      trip.warp((st.z - back - TRIP.gate.z) / TRIP.length)
    },
    // Dev: route (z, u across the road) -> scene feet point, for tests on the road.
    roadPoint(z, u = 0) {
      return { x: WORKSHOP.origin.x + centerX(z) + u - origin.x, z: WORKSHOP.origin.z + z - origin.z }
    },
    get tutorial() {
      return tutorial
    },
    // Dev: stand at station i's frame point (a along the road, c across; the lot is c < 0),
    // looking at (la, lc). Feet on the lot, y = the station's level (+ up).
    standAt(i, a, c, la, lc, up = 0.1) {
      const st = typeof i === 'object' ? i : STATION_LIST[i] // an index into every stop, or a stop
      const p = stationRoute(st, a, c, { x: 0, z: 0 })
      const q = stationRoute(st, la, lc, { x: 0, z: 0 })
      if (trip.pinned) trip.standUp()
      teleport(WORKSHOP.origin.x + p.x - origin.x, st.y + up, WORKSHOP.origin.z + p.z - origin.z, Math.atan2(q.x - p.x, q.z - p.z))
    },
    // Dev: the bus parked in station i's pump lane, fuel cap by the first pump.
    parkAtPump(i = 0) {
      if (trip.state !== 'trip') devDrive()
      const st = FUEL_STATIONS[i]
      trip.warp((st.z - 200 - TRIP.gate.z) / TRIP.length)
      const p = stationRoute(st, -1.5, -20.6, { x: 0, z: 0 })
      trip.parkAt(p.x, p.z, st.hd)
    },
    get timeScale() {
      return timeScale
    },
    set timeScale(k) {
      const n = Number(k)
      timeScale = Number.isFinite(n) ? Math.max(0, n) : 1
    },
  }
}
