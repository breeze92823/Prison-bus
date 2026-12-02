// The Create Lobby panel (from the user's reference shot), opened by stepping on a bus pad
// (lobby/pads.js 'setup' state). Three boxes: Chapter (cards, locked ones say what unlocks
// them), Create Lobby (max players -/+, friends only, the bus skin with CHANGE = the lobby
// shop's BUS SKINS panel, OKAY) and Game Mode (Normal, Hardcore, Quick Mode with its Cash /
// Wins prices until bought). EXIT (or Esc) steps off the pad; OKAY (or Enter) starts the
// pad's countdown. Choices live in runsetup.js `setup`. Pointer events only, tap targets
// >= 44px; the three boxes stack and scroll on narrow screens.
import './lobbysetup.css'
import { CATALOG, buy, canAfford, economy, onEconomy, owns, priceText, shortfall } from '../economy.js'
import { LOBBY_SETUP, LOBBY_PERKS } from '../config.js'
import { chapterCount, chapterInfo, chapterUnlocked, modeUnlocked, setup } from '../runsetup.js'

const S = LOBBY_SETUP

// A little scene for a chapter card: sky, hills, a depot shed and a bus on the road.
function paintChapter(canvas, info, n) {
  const ctx = canvas.getContext('2d')
  const w = (canvas.width = 320)
  const h = (canvas.height = 180)
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.7)
  sky.addColorStop(0, info.sky[0])
  sky.addColorStop(1, info.sky[1])
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h)
  // Hills, seeded by chapter.
  ctx.fillStyle = info.land
  ctx.beginPath()
  ctx.moveTo(0, h)
  for (let x = 0; x <= w; x += 8) ctx.lineTo(x, h * 0.62 - Math.sin(x * 0.02 + n) * 12 - Math.sin(x * 0.051 + n * 2) * 7)
  ctx.lineTo(w, h)
  ctx.fill()
  // Road.
  ctx.fillStyle = '#3a3c40'
  ctx.beginPath()
  ctx.moveTo(w * 0.2, h)
  ctx.lineTo(w * 0.62, h * 0.66)
  ctx.lineTo(w * 0.7, h * 0.66)
  ctx.lineTo(w * 0.62, h)
  ctx.fill()
  // Depot shed with a roll-up door.
  ctx.fillStyle = '#7d8a8e'
  ctx.fillRect(w * 0.08, h * 0.32, w * 0.36, h * 0.36)
  ctx.fillStyle = '#5c676b'
  ctx.beginPath()
  ctx.moveTo(w * 0.06, h * 0.33)
  ctx.lineTo(w * 0.26, h * 0.2)
  ctx.lineTo(w * 0.46, h * 0.33)
  ctx.fill()
  ctx.fillStyle = '#2b3034'
  ctx.fillRect(w * 0.16, h * 0.44, w * 0.18, h * 0.24)
  ctx.fillStyle = 'rgba(255,255,255,0.12)'
  for (let y = h * 0.46; y < h * 0.68; y += 6) ctx.fillRect(w * 0.16, y, w * 0.18, 2)
  // The bus.
  drawBus(ctx, w * 0.5, h * 0.62, w * 0.36, '#e2b21c')
  // Pine trees at the side.
  ctx.fillStyle = 'rgba(30,60,35,0.9)'
  for (const [x, s] of [[0.88, 1], [0.95, 0.8], [0.8, 0.7]]) {
    ctx.beginPath()
    ctx.moveTo(w * x, h * (0.6 - 0.28 * s))
    ctx.lineTo(w * x - 14 * s, h * 0.62)
    ctx.lineTo(w * x + 14 * s, h * 0.62)
    ctx.fill()
  }
}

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
      <section class="ls-col"><h2 class="ls-h">Chapter</h2><div class="ls-box ls-chapters"></div></section>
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

  // --- Chapters ---
  function renderChapters() {
    const box = q('.ls-chapters')
    box.innerHTML = ''
    // Every unlocked chapter, then the next locked one.
    for (let n = 1; n <= chapterCount(); n++) {
      const open = chapterUnlocked(n)
      const info = chapterInfo(n)
      const card = document.createElement('button')
      card.type = 'button'
      card.className = 'ls-chapter'
      card.classList.toggle('on', setup.chapter === n)
      card.classList.toggle('locked', !open)
      const pic = document.createElement('canvas')
      paintChapter(pic, info, n)
      card.append(pic)
      const t = document.createElement('div')
      t.className = 'ls-ctext'
      t.innerHTML = '<b></b><i></i>'
      t.querySelector('b').textContent = info.name
      t.querySelector('i').textContent = info.desc
      card.append(t)
      if (!open) {
        const lock = document.createElement('div')
        lock.className = 'ls-lock'
        lock.textContent = `🔒 FINISH CHAPTER ${n - 1} TO UNLOCK`
        card.append(lock)
      }
      tap(card, () => {
        if (!open) return deny(card)
        setup.chapter = n
        sfx?.click?.()
        render()
      })
      box.append(card)
      if (!open) break
    }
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
    renderChapters()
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
    if (!modeUnlocked(setup.mode) || !chapterUnlocked(setup.chapter)) return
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
    if (!chapterUnlocked(setup.chapter)) setup.chapter = 1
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
