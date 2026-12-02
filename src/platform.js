// What the game does with Boxity while it runs (all through bloxity.js): ad breaks pause and mute,
// screens are reported for banners, rides are reported as rounds of play, portal emotes play on the
// avatar and reach the others, chat shows as bubbles over their heads, earned badges chime, and the
// death card (hud/death.js) sits inside Boxity's death screen.
import * as bloxity from './bloxity.js'
import { setAdMuted } from './audio.js'
import { releaseInput, requestLock } from './input.js'
import { createDeathScreen } from './hud/death.js'
import { net, sendEmote, verifyReward } from './net.js'

// hud(): the HUD (built after this); animator(): the local avatar's animator (rebuilt per look).
export function createPlatform({ sfx, hud, blackout, remotes, animator }) {
  const death = createDeathScreen({
    sfx,
    blackout,
    canOfferAd: () => net.connected && bloxity.adsAvailable(),
    async watchAd() {
      const r = await bloxity.showRewardedAd('skip-bill')
      // Only the server's check of the single-use token earns the reward.
      return r.status === 'completed' && !!r.rewardToken && (await verifyReward(r.rewardToken, 'skip-bill'))
    },
  })

  // --- Ad breaks (the portal can start one at any time) ---------------------------
  let paused = false
  bloxity.onAdBreak((on) => {
    paused = on
    setAdMuted(on)
    if (!on) return
    releaseInput()
    document.exitPointerLock?.()
  })
  window.addEventListener(
    'keydown',
    (e) => {
      if (paused && e.code !== 'Escape') e.stopImmediatePropagation()
    },
    { capture: true },
  )

  bloxity.onPointerLockChanged((locked) => {
    if (!locked) document.exitPointerLock?.()
    else if (!death.active && !paused) requestLock()
  })

  // --- Emotes (seen on your avatar in the lobby, and by the others) -------------------
  let emoting = ''
  let told = false
  bloxity.onEmote((id) => {
    const a = animator()
    if (!id || death.active) {
      a?.emote.stop()
      return
    }
    a?.emote.play(id)
    emoting = id
    sendEmote(id) // sent per pick, so picking it again restarts it for everyone
    if (!told) {
      told = true
      hud()?.toast('Emoting! Other players can see you. Move to stop.')
    }
  })

  bloxity.onChatMessage((message) => {
    if (!message?.isLocalPlayer) remotes.say(message)
  })
  bloxity.onBadgeEarned(() => sfx.buy())

  return {
    death,
    get paused() {
      return paused
    },
    // Per frame. riding: away from the lobby; panelOpen: a full-screen panel is up.
    update({ riding, panelOpen }) {
      bloxity.setGameplay(riding)
      // While dead, the death screen's own banners are up.
      if (!death.active) bloxity.setAdScreen(panelOpen ? 'panel' : riding ? 'gameplay' : 'lobby')
      if (emoting && animator()?.emote.id !== emoting) {
        emoting = '' // moved, finished, or the avatar was rebuilt
        sendEmote('')
      }
    },
  }
}
