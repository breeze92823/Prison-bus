// The death card (fainting from hunger, knocked out by a prisoner), inside Boxity's death screen:
// the portal shows its ads round the edges and runs a countdown, and the game's own Respawn button
// only works once that reaches 0 (at once outside Boxity). When rewarded ads are on and the game
// server can check them, watching one waives the hospital bill.
import './death.css'
import { openDeathScreen } from '../bloxity.js'
import { releaseInput } from '../input.js'

// canOfferAd(): rewarded ads are on and can be verified. watchAd() resolves true once the server
// accepted the reward.
export function createDeathScreen({ sfx, blackout, canOfferAd, watchAd }) {
  const root = document.createElement('div')
  root.className = 'death'
  root.hidden = true
  root.innerHTML = `
    <div class="death-card" role="dialog" aria-modal="true">
      <div class="death-title"></div>
      <p class="death-text"></p>
      <div class="death-bill"></div>
      <button type="button" class="death-ad"></button>
      <button type="button" class="death-go"></button>
      <p class="death-note"></p>
    </div>`
  document.body.appendChild(root)
  const q = (c) => root.querySelector(c)
  const title = q('.death-title')
  const text = q('.death-text')
  const billEl = q('.death-bill')
  const adBtn = q('.death-ad')
  const goBtn = q('.death-go')
  const note = q('.death-note')
  root.addEventListener('pointerdown', (e) => e.stopPropagation())

  let current = null // { request, screen, waived, watching, leaving, left }

  const money = (n) => `$${n.toLocaleString('en-US')}`
  function render() {
    if (!current) return
    const { request, waived, watching, left } = current
    billEl.textContent = !request.bill ? '' : waived ? 'Hospital bill waived' : `Hospital bill: ${money(request.bill)}`
    billEl.classList.toggle('waived', waived)
    adBtn.hidden = waived || !request.bill || !canOfferAd()
    adBtn.disabled = watching
    adBtn.textContent = watching ? 'Loading ad…' : '▶ Watch an ad: skip the bill'
    goBtn.disabled = watching || left > 0
    goBtn.textContent = left > 0 ? `Respawn in ${left}` : 'RESPAWN'
  }

  function respawn() {
    const c = current
    if (!c || c.watching || c.leaving || !c.screen.respawn()) return
    c.leaving = true
    sfx.click()
    blackout(() => {
      if (current !== c) return // cancelled meanwhile
      current = null
      root.hidden = true
      c.request.respawn(c.waived)
    }, c.request.ms ?? 700)
  }
  goBtn.addEventListener('click', respawn)

  adBtn.addEventListener('click', async () => {
    const c = current
    if (!c || c.watching || c.waived) return
    c.watching = true
    note.textContent = ''
    render()
    const ok = await watchAd()
    if (current !== c) return
    c.watching = false
    c.waived = ok
    note.textContent = ok ? '' : 'No reward this time. Try again later.'
    render()
  })

  // The game's keys do nothing while dead; Escape still opens Boxity's menu.
  window.addEventListener(
    'keydown',
    (e) => {
      if (!current || e.code === 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat && (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyE' || e.code === 'KeyR')) respawn()
    },
    { capture: true },
  )

  return {
    get active() {
      return !!current
    },
    // request: { title, text, bill, ms, respawn(waived) }. Ignored while already dead.
    open(request) {
      if (current) return
      const c = (current = { request, screen: openDeathScreen(), waived: false, watching: false, leaving: false, left: 0 })
      title.textContent = request.title
      text.textContent = request.text
      note.textContent = ''
      root.hidden = false
      releaseInput()
      document.exitPointerLock?.()
      c.screen.onCountdown((n) => {
        if (current !== c) return
        c.left = n
        render()
      })
      render()
    },
    // Respawn without the countdown: Boxity's Reset Character, or the ride ending while dead.
    cancel() {
      const c = current
      if (!c) return
      current = null
      root.hidden = true
      c.screen.hide()
      c.request.respawn(c.waived)
    },
  }
}
