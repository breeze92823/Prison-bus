// The team card (team pads, team.js), in the Create Lobby panel's brown style. Two views:
//   offer   standing on a pad whose team is counting down: the host, mode, seats, who is in, the
//           countdown and JOIN (Enter). Stepping off the pad declines.
//   joined  in a team (the host too, once the lobby is created): who is in, the countdown and
//           LEAVE, which leaves the team and waits for the player to step off.
// Small and to the side, so the yard stays in view; pointer events, 44px+ targets.
import './teamcard.css'

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

// onJoin(), onLeave(); busy() = a full-screen panel is up (the card's Enter key waits).
export function createTeamCard({ onJoin, onLeave, busy, sfx }) {
  const root = document.createElement('div')
  root.className = 'tc'
  root.hidden = true
  document.body.appendChild(root)
  let view = null
  let key = ''

  root.addEventListener('pointerdown', (e) => e.stopPropagation())
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button')
    if (!b) return
    e.stopPropagation()
    sfx?.click?.()
    if (b.classList.contains('tc-join')) onJoin()
    else if (b.classList.contains('tc-leave')) onLeave()
  })
  window.addEventListener(
    'keydown',
    (e) => {
      if (view?.kind !== 'offer' || e.code !== 'Enter' || busy?.()) return
      e.stopImmediatePropagation()
      sfx?.click?.()
      onJoin()
    },
    { capture: true },
  )

  // v: null (hidden) or { kind: 'offer' | 'joined', host, mode: { name, desc, tag }, count, max,
  // friends, left (s), members: [{ name, me, host }] }.
  function show(v) {
    view = v
    const next = v ? JSON.stringify(v) : ''
    if (next === key) return
    key = next
    root.hidden = !v
    if (!v) return
    const offer = v.kind === 'offer'
    const seats = `${v.count}/${v.max}`
    const list = v.members
      .map((m) => `<li class="${m.me ? 'me' : ''}">${m.host ? '<i class="tc-crown" title="Host">★</i>' : '<i></i>'}<span>${esc(m.name)}</span>${m.me ? '<small>you</small>' : ''}</li>`)
      .join('')
    root.innerHTML = `
      <div class="tc-h">${offer ? 'JOIN TEAM' : 'YOUR TEAM'}</div>
      <div class="tc-box">
        <div class="tc-host">${esc(v.host || 'Player')}'s team</div>
        <div class="tc-mode m-${esc(v.modeId)}"><b>${esc(v.mode.name)}</b><span>${esc(v.mode.desc)}</span></div>
        <div class="tc-row"><span>Players</span><b>${seats}${v.friends ? ' · Friends only' : ''}</b></div>
        <ul class="tc-list">${list}</ul>
        <div class="tc-left">${v.left > 0 ? `Bus leaves in <b>${v.left}</b>` : 'Boarding…'}</div>
        ${offer ? '<button type="button" class="tc-btn tc-join">JOIN <kbd>Enter</kbd></button><div class="tc-hint">Step off the pad to skip</div>' : '<button type="button" class="tc-btn tc-leave">LEAVE TEAM</button><div class="tc-hint">Stepping off the pad leaves too</div>'}
      </div>`
  }
  return {
    show,
    get open() {
      return !!view
    },
  }
}
