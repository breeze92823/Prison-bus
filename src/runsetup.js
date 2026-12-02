// The run picked in the Create Lobby panel (hud/lobbysetup.js; LOBBY_SETUP in config.js):
// game mode, max players, friends only. `setup` is the live choice; the road that was built
// at load is `builtFor` (config.js RUN), so a choice that needs another road (Quick Mode's
// half road) reloads the page on departure. The game has one chapter: the road to the State
// Prison.
import { LOBBY_SETUP, RUN } from './config.js'
import { claimed, onReload, owns } from './economy.js'

const S = LOBBY_SETUP

export const setup = { mode: RUN.mode, maxPlayers: RUN.maxPlayers, friendsOnly: RUN.friendsOnly }
const builtFor = { road: S.modes[RUN.road].road }

// A team ride's mode is the host's pick (team.js `depart`): it overrides this player's own choice
// until they are back in the lobby (setRideMode(null)).
let rideMode = RUN.ride || null
export const setRideMode = (id) => (rideMode = id && S.modes[id] ? id : null)
export const runModeId = () => rideMode ?? setup.mode
export const runMode = () => S.modes[runModeId()] ?? S.modes.normal
// x prisoners' and bandits' health and hits (combat.js, hazards.js, camps.js).
export const enemyScale = () => runMode().enemies
export const needsReload = () => runMode().road !== builtFor.road

export function saveSetup() {
  RUN.want = setup.mode
  try {
    localStorage.setItem(S.storageKey, JSON.stringify(setup))
  } catch {
    // This session only.
  }
}

// Hardcore: after one won round (any arrival at the prison; older saves that unlocked the
// removed Route 2 had won one too).
export const roundWon = () => claimed('round-won') || claimed('route-2')
export function modeUnlocked(id) {
  if (id === 'hardcore') return roundWon()
  const m = S.modes[id]
  return !m?.buy || owns(m.buy)
}

// The server's save arrived (or the account changed): bring back the stored mode if that
// save has it unlocked.
onReload(() => {
  setup.mode = modeUnlocked(RUN.want) ? RUN.want : 'normal'
})
