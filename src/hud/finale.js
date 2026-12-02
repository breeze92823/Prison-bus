// The results card at the prison (level/finale.js scores the trip): stars, what earned
// them, the payout lines, and the way back to the yard. Works with mouse, keys (Enter /
// Space) and touch (44px+ button).
import './finale.css'

export function createFinaleCard({ sfx }) {
  const root = document.createElement('div')
  root.className = 'finale'
  root.hidden = true
  document.body.appendChild(root)
  let done = null

  const money = (n) => '$' + n.toLocaleString('en-US')

  function close(choice) {
    if (root.hidden) return
    root.hidden = true
    document.body.classList.remove('finale-open')
    const fn = done
    done = null
    fn?.(choice)
  }
  window.addEventListener('keydown', (e) => {
    if (root.hidden) return
    if (e.code === 'Enter' || e.code === 'Space') close('yard')
    e.stopPropagation()
  }, { capture: true })

  return {
    get open() {
      return !root.hidden
    },
    // r: finale.js score(); onChoice('yard') once the player leaves the card.
    show(r, { onChoice }) {
      done = onChoice
      root.innerHTML = `
        <div class="fin-panel" role="dialog" aria-label="Delivery results">
          <div class="fin-title">DELIVERED!</div>
          <div class="fin-sub">State Prison</div>
          <div class="fin-stars">${[1, 2, 3, 4, 5].map((i) => `<span class="fin-star${i <= r.stars ? ' on' : ''}" style="--i:${i}">★</span>`).join('')}</div>
          <ul class="fin-checks">${r.checks.map((c) => `<li class="${c.ok ? 'ok' : 'miss'}"><i>${c.ok ? '✔' : '✖'}</i>${c.text}</li>`).join('')}</ul>
          <div class="fin-extra">${r.extras.camps} camp${r.extras.camps === 1 ? '' : 's'} cleared · ${r.extras.fought} roadblock${r.extras.fought === 1 ? '' : 's'} fought · ${money(r.extras.tolls)} in tolls${r.extras.lost ? ` · ${r.extras.lost} prisoner${r.extras.lost === 1 ? '' : 's'} lost` : ''}</div>
          <div class="fin-pay">
            ${r.lines.map((l) => `<div class="fin-line"><span>${l.text}</span><b>+${money(l.cash)}</b></div>`).join('')}
            <div class="fin-line fin-total"><span>Payout</span><b>+${money(r.cash)} · +${r.wins} Wins</b></div>
          </div>
          <div class="fin-btns">
            <button class="fin-btn fin-yard" type="button">BACK TO THE YARD <kbd>Enter</kbd></button>
          </div>
          <div class="fin-note">Your upgrades, cash and items stay. Ride again any time!</div>
        </div>`
      root.querySelector('.fin-yard').addEventListener('click', () => close('yard'))
      root.hidden = false
      document.body.classList.add('finale-open')
      document.exitPointerLock?.()
      sfx.buy()
    },
  }
}
