// The Create Lobby panel (from the user's reference shot), opened by stepping on a bus pad
// (lobby/pads.js 'setup' state). Two boxes: Create Lobby (max players -/+, friends only, the
// bus skin with CHANGE = the lobby shop's BUS SKINS panel, OKAY) and Game Mode (Normal,
// Hardcore, Quick Mode with its Cash / Wins prices until bought). There is one chapter, so
// there is no chapter picker. EXIT (or Esc) steps off the pad; OKAY (or Enter) starts the
// pad's countdown. Choices live in runsetup.js `setup`. Pointer events only, tap targets
// >= 44px; the boxes stack and scroll on narrow screens.
import './lobbysetup.css'
import { CATALOG, buy, canAfford, economy, onEconomy, owns, priceText, shortfall } from '../economy.js'
import { LOBBY_SETUP, LOBBY_PERKS } from '../config.js'
import { modeUnlocked, setup } from '../runsetup.js'

const S = LOBBY_SETUP

// A side-on bus `len` long with its wheels on y.
function drawBus(ctx, x, y, len, color) {
  const hgt = len * 0.32
  const r = hgt * 0.16
  ctx.fillStyle = '#111'
  ctx.fillRect(x + len * 0.02, y - hgt * 0.12, len * 0.96, hgt * 0.1)
  ctx.fillStyle = color
  ctx.beginPath()
  ctx.roundRect(x, y - hgt, len * 0.86, hgt * 0.9, 4)
  ctx.fill()
  ctx.beginPath()
  ctx.roundRect(x + len * 0.8, y - hgt * 0.55, len * 0.2, hgt * 0.45, 3)
  ctx.fill()
  ctx.fillStyle = 'rgba(0,0,0,0.25)'
  ctx.fillRect(x, y - hgt * 0.38, len * 0.86, hgt * 0.06)
  ctx.fillStyle = '#1d2a33'
  const n = 6
  for (let i = 0; i < n; i++) ctx.fillRect(x + len * 0.04 + i * len * 0.125, y - hgt * 0.86, len * 0.1, hgt * 0.3)
  // Window bars (it is a prison bus).
  ctx.fillStyle = 'rgba(200,200,200,0.7)'
  for (let i = 0; i < n; i++) ctx.fillRect(x + len * 0.04 + i * len * 0.125, y - hgt * 0.72, len * 0.1, 1.5)
  ctx.fillStyle = '#16181b'
  for (const wx of [0.18, 0.78]) {
    ctx.beginPath()
    ctx.arc(x + len * wx, y - r * 0.4, r, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#8a8f96'
    ctx.beginPath()
    ctx.arc(x + len * wx, y - r * 0.4, r * 0.45, 0, Math.PI * 2)
    ctx.fill()
    ctx.fillStyle = '#16181b'
  }
}

function priceLabel(p) {
  return p.cash != null ? `$${p.cash.toLocaleString('en-US')}` : `🏆 ${p.wins.toLocaleString('en-US')}`
}

export function createLobbySetup({ sfx, hud, onOkay, onExit }) {
  const root = document.createElement('div')
  root.className = 'ls'
  root.hidden = true
  root.innerHTML = `
    <div class="ls-cols">
      <section class="ls-col ls-mid"><h2 class="ls-h">Create Lobby</h2><div class="ls-box">
        <div class="ls-row"><span class="ls-label">Max players</span>
          <button type="button" class="ls-sq ls-minus" aria-label="Fewer players">−</button>
          <b class="ls-num"></b>
          <button type="button" class="ls-sq ls-plus" aria-label="More players">+</button></div>
        <div class="ls-row"><span class="ls-label">Friends only</span><button type="button" class="ls-toggle"></button></div>
        <div class="ls-row ls-bus"><span class="ls-label">Bus<small class="ls-busname"></small></span>
          <canvas class="ls-buspic" width="200" height="90"></canvas>
          <button type="button" class="ls-change">CHANGE</button></div>
        <button type="button" class="ls-okay">OKAY</button>
      </div></section>
      <section class="ls-col"><h2 class="ls-h">Game Mode</h2><div class="ls-box ls-modes"></div></section>
    </div>
    <div class="ls-foot"><div class="ls-hint">Set up your lobby</div><button type="button" class="ls-exit">EXIT</button></div>`
  document.body.appendChild(root)
  const q = (s) => root.querySelector(s)
  let isOpen = false

  const tap = (el, fn) => {
    el.addEventListener('pointerdown', (e) => e.stopPropagation())
    el.addEventListener('click', (e) => {
      e.stopPropagation()
      fn(e)
    })
  }
  const deny = (el) => {
    sfx?.error?.()
    el.classList.remove('shake')
    void el.offsetWidth
    el.classList.add('shake')
  }

  // --- Lobby settings ---
  const P = S.players
  tap(q('.ls-minus'), () => {
    if (setup.maxPlayers <= P.min) return deny(q('.ls-num'))
    setup.maxPlayers--
    sfx?.click?.()
    render()
  })
  tap(q('.ls-plus'), () => {
    if (setup.maxPlayers >= P.max) return deny(q('.ls-num'))
    setup.maxPlayers++
    sfx?.click?.()
    render()
  })
  tap(q('.ls-toggle'), () => {
    setup.friendsOnly = !setup.friendsOnly
    sfx?.click?.()
    render()
  })
  tap(q('.ls-change'), () => {
    sfx?.click?.()
    hud.openPanel('vehicles', economy.equipped.vehicle)
  })
  function renderBus() {
    const id = owns(economy.equipped.vehicle) ? economy.equipped.vehicle : 'bus-yellow'
    const item = CATALOG.vehicles.find((v) => v.id === id) ?? CATALOG.vehicles[0]
    q('.ls-busname').textContent = item.name
    const c = q('.ls-buspic')
    const ctx = c.getContext('2d')
    ctx.clearRect(0, 0, c.width, c.height)
    drawBus(ctx, 12, 80, 176, item.color)
    if (LOBBY_PERKS.skins[id]?.armored) {
      // Spikes along the bumper.
      ctx.fillStyle = '#c8ccd2'
      for (let i = 0; i < 9; i++) {
        ctx.beginPath()
        ctx.moveTo(20 + i * 17, 64)
        ctx.lineTo(26 + i * 17, 56)
        ctx.lineTo(32 + i * 17, 64)
        ctx.fill()
      }
    }
  }

  // --- Game modes ---
  function renderModes() {
    const box = q('.ls-modes')
    box.innerHTML = ''
    for (const id of S.modeOrder) {
      const m = S.modes[id]
      const open = modeUnlocked(id)
      const card = document.createElement('div')
      card.className = `ls-mode m-${id}`
      card.setAttribute('role', 'button')
      card.tabIndex = 0
      card.classList.toggle('on', setup.mode === id)
      card.innerHTML = '<b></b><i></i>'
      card.querySelector('b').textContent = m.name
      card.querySelector('i').textContent = m.desc
      if (id === 'hardcore' && !open) {
        card.classList.add('locked')
        const lock = document.createElement('div')
        lock.className = 'ls-lock'
        lock.textContent = '🔒 WIN A ROUND TO UNLOCK'
        card.append(lock)
      }
      if (m.buy && !open) {
        // For sale: Cash or Wins (never premium currency).
        const row = document.createElement('div')
        row.className = 'ls-prices'
        for (const price of m.prices) {
          const b = document.createElement('button')
          b.type = 'button'
          b.className = price.cash != null ? 'ls-price cash' : 'ls-price wins'
          b.textContent = priceLabel(price)
          b.title = canAfford(price) ? `Buy ${m.name} for ${priceText(price)}` : shortfall(price)
          tap(b, () => {
            const r = buy({ id: m.buy, name: m.name, price })
            if (!r.ok) {
              deny(b)
              hud.toast(r.message, 'bad')
              return
            }
            sfx?.buy?.()
            hud.toast(`${m.name} unlocked!`, 'good')
            setup.mode = id
            render()
          })
          row.append(b)
        }
        card.append(row)
      }
      tap(card, () => {
        if (!open) return deny(card)
        setup.mode = id
        sfx?.click?.()
        render()
      })
      box.append(card)
    }
  }

  function render() {
    q('.ls-num').textContent = String(setup.maxPlayers)
    q('.ls-minus').disabled = setup.maxPlayers <= P.min
    q('.ls-plus').disabled = setup.maxPlayers >= P.max
    const t = q('.ls-toggle')
    t.textContent = setup.friendsOnly ? 'ON' : 'OFF'
    t.classList.toggle('on', setup.friendsOnly)
    renderBus()
    renderModes()
  }
  onEconomy(() => {
    if (isOpen) render()
  })

  function okay() {
    if (!modeUnlocked(setup.mode)) return
    sfx?.click?.()
    close()
    onOkay()
  }
  function exit() {
    sfx?.click?.()
    close()
    onExit()
  }
  tap(q('.ls-okay'), okay)
  tap(q('.ls-exit'), exit)
  root.addEventListener('pointerdown', (e) => e.stopPropagation())
  window.addEventListener(
    'keydown',
    (e) => {
      if (!isOpen || hud.isOpen()) return // the bus-skin panel on top handles its own keys
      if (e.code === 'Escape') {
        e.stopImmediatePropagation()
        exit()
      } else if (e.code === 'Enter') {
        e.stopImmediatePropagation()
        okay()
      }
    },
    { capture: true },
  )

  function open() {
    // A locked choice saved earlier (another account's save, say) falls back.
    if (!modeUnlocked(setup.mode)) setup.mode = 'normal'
    isOpen = true
    root.hidden = false
    document.exitPointerLock?.()
    render()
  }
  function close() {
    isOpen = false
    root.hidden = true
  }
  return {
    open,
    close,
    get isOpen() {
      return isOpen
    },
  }
}
