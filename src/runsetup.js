// The run picked in the Create Lobby panel (hud/lobbysetup.js; LOBBY_SETUP in config.js):
// chapter, game mode, max players, friends only. `setup` is the live choice; the road that
// was built at load is `builtFor` (config.js RUN + NG_LEVEL), so a choice that needs another
// road (a different chapter, Quick Mode's half road) reloads the page on departure.
import { FINALE, LOBBY_SETUP, NG_LEVEL, RUN } from './config.js'
import { claimed, onReload, owns } from './economy.js'

const S = LOBBY_SETUP

export const setup = { chapter: NG_LEVEL + 1, mode: RUN.mode, maxPlayers: RUN.maxPlayers, friendsOnly: RUN.friendsOnly }
const builtFor = { chapter: NG_LEVEL + 1, road: S.modes[RUN.mode].road }

export const runMode = () => S.modes[setup.mode] ?? S.modes.normal
// x prisoners' and bandits' health and hits (combat.js, hazards.js, camps.js).
export const enemyScale = () => runMode().enemies
export const needsReload = () => setup.chapter !== builtFor.chapter || runMode().road !== builtFor.road

export function saveSetup() {
  RUN.chapter = setup.chapter
  RUN.want = setup.mode
  try {
    localStorage.setItem(S.storageKey, JSON.stringify(setup))
  } catch {
    // This session only.
  }
}

// Chapters 1 .. FINALE.ng.max + 1; Chapter N needs Route N unlocked ('route-N' in claimed).
export const chapterCount = () => FINALE.ng.max + 1
export const chapterUnlocked = (n) => n === 1 || claimed(`route-${n}`)
export function chapterInfo(n) {
  const c = S.chapters[n - 1] ?? S.moreChapters
  return { name: c.name ?? `CHAPTER ${n}`, desc: c.desc, sky: c.sky, land: c.land }
}

// Hardcore: after one won round (any arrival at the prison; older saves: a later route).
export const roundWon = () => claimed('round-won') || claimed('route-2')
export function modeUnlocked(id) {
  if (id === 'hardcore') return roundWon()
  const m = S.modes[id]
  return !m?.buy || owns(m.buy)
}

// The server's save arrived (or the account changed): bring back the stored chapter and mode
// as far as that save has them unlocked; no stored chapter = the latest one.
onReload(() => {
  let latest = 1
  while (latest < chapterCount() && chapterUnlocked(latest + 1)) latest++
  setup.chapter = Math.min(RUN.chapter || latest, latest)
  setup.mode = modeUnlocked(RUN.want) ? RUN.want : 'normal'
})

// New Game+ moves the saved chapter on with it.
export function setChapter(n) {
  setup.chapter = n
  saveSetup()
}
