// The lobby HUD (DOM over the canvas): top tabs (Weapons / Classes / Vehicles),
// Shop + Starter Pack on the left, Pass + respawn + sound on the right, Cash
// and Wins, the 1-9 hotbar, an interaction prompt, toasts and the item panels.
// Everything is pointer-event driven (works the same with mouse and touch),
// sized with clamp()/vmin, and kept out of the Boxity toolbar + chat rectangles.
import './hud.css'
import { CATALOG, buy, canAfford, claimed, economy, equip, itemCount, onEconomy, owns, ownsTool, priceText, shortfall } from '../economy.js'
import { BAG_ORDER, HUNGER, TOOL_ORDER } from '../config.js'
import { ICONS } from './icons.js'

function el(tag, className, html = '') {
  const e = document.createElement(tag)
  if (className) e.className = className
  if (html) e.innerHTML = html
  return e
}
// A button that fires on pointerup inside it (a drag that leaves does not fire), never steals pointer lock.
function btn(className, html, fn, sfx) {
  const b = el('button', `hud-btn ${className}`, html)
  b.type = 'button'
  b.addEventListener('pointerdown', (e) => e.stopPropagation())
  b.addEventListener('click', (e) => {
    e.stopPropagation()
    sfx?.click()
    fn(b, e)
  })
  return b
}
const money = (n) => `$${Math.max(0, n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export function createHud({ sfx, onRespawn, onToggleSound, isMuted, onHotbar, onPrompt, onPanel, onMap }) {
  const root = el('div', 'hud')
  document.body.appendChild(root)

  // --- Top tabs ---
  const tabs = el('div', 'hud-tabs')
  const tabDefs = [
    ['weapons', 'WEAPONS', ICONS.gun],
    ['classes', 'CLASSES', ICONS.people],
    ['vehicles', 'VEHICLES', ICONS.car],
  ]
  for (const [id, text, icon] of tabDefs) tabs.append(btn('hud-tab', `<span>${text}</span>${icon}`, () => openPanel(id), sfx))
  root.append(tabs)

  // --- Left column: Shop + Starter Pack ---
  const left = el('div', 'hud-left')
  const shopBtn = btn('hud-shop shine', '<span>SHOP</span>', () => openPanel('shop'), sfx)
  const starter = CATALOG.shop.find((i) => i.id === 'starter')
  const starterBtn = btn(
    'hud-starter',
    `<div class="starter-title">STARTER<br>PACK</div><div class="starter-art">${ICONS.pack}</div><div class="starter-price"><s>${priceText(starter.was)}</s><b>${priceText(starter.price)}</b></div>`,
    () => openPanel('shop', 'starter'),
    sfx,
  )
  left.append(shopBtn, starterBtn)
  root.append(left)

  // --- Currency: Wins top right; Cash bottom right under the hunger bar ---
  const wallet = el('div', 'hud-wallet')
  const winsEl = el('div', 'hud-coin wins', `${ICONS.trophy}<span></span>`)
  // The game clock (clock.js), on the road only: sun or moon + hh:mm.
  const clockEl = el('div', 'hud-coin hud-clock', '<i></i><span></span>')
  // Prisoners aboard / seats (prisoners.js), on the road only.
  const cargoEl = el('div', 'hud-coin hud-cargo', '<i>⛓</i><span></span>')
  wallet.append(winsEl, clockEl, cargoEl)
  root.append(wallet)
  let clockShown = ''

  // --- Right: Pass, respawn, sound ---
  const right = el('div', 'hud-right')
  const passBtn = btn('hud-pass shine', `${ICONS.ticket}<span>PASS</span>`, () => openPanel('pass'), sfx)
  const respawnBtn = btn('hud-square', ICONS.refresh, () => onRespawn(), sfx)
  respawnBtn.title = 'Respawn (R)'
  const soundBtn = btn('hud-square small', isMuted() ? ICONS.mute : ICONS.sound, (b) => {
    onToggleSound()
    b.innerHTML = isMuted() ? ICONS.mute : ICONS.sound
  })
  soundBtn.title = 'Sound'
  // Road map (on the road only: body.in-workshop shows it).
  const mapBtn = btn('hud-square small hud-map', ICONS.map, () => onMap?.())
  mapBtn.title = 'Map (M)'
  right.append(mapBtn, soundBtn, passBtn, respawnBtn)

  // --- Bottom right: the buttons above, then HUNGER + its bar, then Cash ---
  const corner = el('div', 'hud-corner')
  const status = el('div', 'hud-status')
  const hungerEl = el('div', 'hud-hunger', '<div class="hunger-label">HUNGER</div><div class="hunger-track"><div class="hunger-fill"></div></div>')
  const hungerFill = hungerEl.querySelector('.hunger-fill')
  // Health (combat.js), on the road only, above hunger.
  const healthEl = el('div', 'hud-hunger hud-health', '<div class="hunger-label">HEALTH</div><div class="hunger-track"><div class="hunger-fill"></div></div>')
  const healthFill = healthEl.querySelector('.hunger-fill')
  let healthShown = -1
  const cashEl = el('div', 'hud-cash')
  status.append(healthEl, hungerEl, cashEl)
  corner.append(right, status)
  root.append(corner)
  let hungerShown = -1
  let hungerState = ''

  // --- Hotbar ---
  const hotbar = el('div', 'hud-hotbar')
  const slots = []
  for (let i = 0; i < 9; i++) {
    const s = btn('hud-slot', `<i>${i + 1}</i><div class="slot-art"></div><b></b>`, () => selectSlot(i))
    hotbar.append(s)
    slots.push(s)
  }
  root.append(hotbar)
  let selected = 0
  let slotItems = []
  // Weapons first, then the bag's stacks (food) with their counts. A stack that
  // runs out drops off the bar; the selection follows the item it was on.
  function refreshHotbar() {
    const was = slotItems[selected]
    slotItems = [
      ...CATALOG.weapons.filter((w) => owns(w.id)).map((w) => w.id),
      ...TOOL_ORDER.filter((id) => ownsTool(id)),
      ...BAG_ORDER.filter((id) => itemCount(id) > 0),
    ].slice(0, slots.length)
    if (selected >= 0 && was && slotItems[selected] !== was) {
      selected = slotItems.indexOf(was)
      if (selected < 0) onHotbar(null) // that stack is gone: empty hand
    }
    slots.forEach((s, i) => {
      const id = slotItems[i]
      const n = id && BAG_ORDER.includes(id) ? itemCount(id) : 0
      s.querySelector('.slot-art').innerHTML = id ? ICONS[id] : ''
      s.querySelector('b').textContent = n > 0 ? `x${n}` : ''
      s.classList.toggle('filled', !!id)
      s.classList.toggle('active', i === selected && !!id)
    })
  }
  function selectSlot(i) {
    const id = slotItems[i]
    if (!id) return
    selected = selected === i ? -1 : i // tap again to holster
    sfx.click()
    refreshHotbar()
    onHotbar(selected >= 0 ? slotItems[selected] : null)
  }

  // --- Prompt (nearby interactable) ---
  const prompt = btn('hud-prompt', '', () => onPrompt(), sfx)
  prompt.hidden = true
  root.append(prompt)
  // Hold prompts (workshop repairs): pressing the button counts as holding E.
  let promptDown = false
  prompt.addEventListener('pointerdown', () => (promptDown = true))
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) prompt.addEventListener(ev, () => (promptDown = false))

  // --- Toasts ---
  const toasts = el('div', 'hud-toasts')
  root.append(toasts)
  function toast(text, kind = '') {
    const t = el('div', `hud-toast ${kind}`, text)
    toasts.append(t)
    while (toasts.children.length > 3) toasts.firstChild.remove()
    setTimeout(() => t.classList.add('out'), 2600)
    setTimeout(() => t.remove(), 3100)
  }

  // --- FPS / quality readout (setting show_fps) ---
  const fpsEl = el('div', 'hud-fps')
  fpsEl.hidden = true
  root.append(fpsEl)

  // --- Panels ---
  const overlay = el('div', 'hud-overlay')
  overlay.hidden = true
  const panel = el('div', 'hud-panel')
  const head = el('div', 'panel-head')
  const title = el('div', 'panel-title')
  const closeBtn = btn('panel-close', ICONS.close, () => closePanel())
  head.append(title, closeBtn)
  const body = el('div', 'panel-body')
  panel.append(head, body)
  overlay.append(panel)
  overlay.addEventListener('pointerdown', (e) => {
    e.stopPropagation()
    if (e.target === overlay) closePanel()
  })
  root.append(overlay)
  let openId = null

  const SLOT = { weapons: 'weapon', classes: 'class', vehicles: 'vehicle' }
  function card(item, section) {
    const c = el('div', 'item-card')
    if (item.color) c.style.setProperty('--art', item.color)
    const has = owns(item.id) && !item.repeatable
    const slot = SLOT[section]
    const equipped = slot && economy.equipped[slot] === item.id
    c.innerHTML = `<div class="item-art">${ICONS[item.icon] ?? ''}</div><div class="item-name">${item.name}</div><div class="item-desc">${item.desc}</div>`
    let action
    if (has && slot) {
      action = btn(`item-buy ${equipped ? 'equipped' : 'equip'}`, equipped ? 'EQUIPPED' : 'EQUIP', () => {
        equip(slot, item.id)
        render()
      }, sfx)
      action.disabled = equipped
    } else if (has) {
      action = btn('item-buy owned', 'OWNED', () => {})
      action.disabled = true
    } else if (item.reward) {
      action = btn('item-buy reward', 'FIND IT IN THE YARD', () => {})
      action.disabled = true
    } else {
      const afford = canAfford(item.price)
      const was = item.was ? `<s>${priceText(item.was)}</s>` : ''
      action = btn(`item-buy ${afford ? '' : 'poor'} ${item.price?.wins != null ? 'wins' : ''}`, `${was}${priceText(item.price)}`, () => purchase(item), null)
    }
    c.append(action)
    return c
  }
  function purchase(item) {
    const r = buy(item)
    if (r.ok) {
      sfx.buy()
      toast(r.message, 'good')
    } else {
      sfx.error()
      toast(r.message, 'bad')
    }
    render()
  }
  let focusId = null
  function render() {
    body.innerHTML = ''
    body.className = `panel-body ${openId}`
    if (openId === 'pass') {
      const p = CATALOG.pass
      title.innerHTML = `${ICONS.ticket}<span>SEASON PASS</span>`
      const has = owns('pass')
      const wrap = el('div', 'pass-view')
      // What the pass does (perks.js passBonus): on every delivery at the prison.
      const tiers = [['+20%', 'Prison payouts'], ['+2', 'Wins per delivery']].map(([b, t]) => `<div class="tier ${has ? 'open' : ''}"><b>${b}</b>${t}</div>`).join('')
      wrap.innerHTML = `<p>${p.desc}</p><div class="tiers">${tiers}</div>`
      const b = has
        ? btn('item-buy owned big', 'PASS ACTIVE', () => {})
        : btn(`item-buy big wins ${canAfford(p.price) ? '' : 'poor'}`, `UNLOCK · ${priceText(p.price)}`, () => {
            const r = buy(p)
            if (r.ok) sfx.buy()
            else sfx.error()
            toast(r.message, r.ok ? 'good' : 'bad')
            render()
          })
      if (has) b.disabled = true
      wrap.append(b)
      const note = el('div', 'panel-note', has ? '' : canAfford(p.price) ? '' : `${shortfall(p.price)} · Wins come from finishing matches.`)
      wrap.append(note)
      body.append(wrap)
      return
    }
    const names = { weapons: 'WEAPONS', classes: 'CLASSES', vehicles: 'BUS SKINS', shop: 'SHOP' }
    const icons = { weapons: ICONS.gun, classes: ICONS.people, vehicles: ICONS.car, shop: ICONS.cash }
    title.innerHTML = `${icons[openId]}<span>${names[openId]}</span>`
    const grid = el('div', 'item-grid')
    for (const item of CATALOG[openId]) {
      const c = card(item, openId)
      if (item.id === focusId) c.classList.add('focus')
      grid.append(c)
    }
    body.append(grid)
    body.querySelector('.focus')?.scrollIntoView({ block: 'nearest' })
  }
  function openPanel(id, focus = null) {
    openId = id
    focusId = focus
    overlay.hidden = false
    overlay.classList.remove('closing')
    render()
    sfx.open()
    onPanel(true)
    if (document.pointerLockElement) document.exitPointerLock?.()
  }
  function closePanel() {
    if (!openId) return
    openId = null
    sfx.close()
    overlay.classList.add('closing')
    setTimeout(() => {
      if (!openId) overlay.hidden = true
    }, 160)
    onPanel(false)
  }
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && openId) {
      e.stopImmediatePropagation()
      closePanel()
    }
  }, { capture: true })

  onEconomy((s) => {
    cashEl.textContent = money(s.cash)
    winsEl.querySelector('span').textContent = String(s.wins)
    starterBtn.hidden = owns('starter')
    passBtn.classList.toggle('active', owns('pass'))
    refreshHotbar()
    if (openId) render()
  })

  // Keep clear of the Boxity toolbar and chat (CSS px rectangles). Three layouts
  // for the tabs: top centre (wide screens), right of the toolbar (landscape
  // phones), or below the chat feed (portrait phones). Vars live on :root so
  // the touch controls (touch.css) can follow the same layout.
  let reserved = []
  function layout() {
    let toolbarRight = 0
    let toolbarBottom = 0
    let chatBottom = 0
    let chatRight = 0
    for (const a of reserved) {
      if (a.id === 'toolbar') {
        toolbarRight = a.left + a.width
        toolbarBottom = a.top + a.height
      } else {
        chatBottom = Math.max(chatBottom, a.top + a.height)
        chatRight = Math.max(chatRight, a.left + a.width)
      }
    }
    chatBottom = Math.max(chatBottom, toolbarBottom)
    const css = document.documentElement.style
    css.setProperty('--rsv-toolbar-right', `${toolbarRight}px`)
    css.setProperty('--rsv-toolbar-bottom', `${toolbarBottom}px`)
    css.setProperty('--rsv-left-bottom', `${chatBottom}px`)
    css.setProperty('--rsv-chat-right', `${chatRight}px`)
    const w = window.innerWidth
    const body = document.body.classList
    body.remove('tabs-low', 'tabs-right', 'tabs-compact')
    const ww = wallet.offsetWidth
    // Try: centred, right of the toolbar, then the same two with compact tabs, else below the chat.
    for (const compact of [false, true]) {
      body.toggle('tabs-compact', compact)
      const tw = tabs.offsetWidth
      const centredLeft = (w - tw) / 2
      if (centredLeft >= toolbarRight + 8 && centredLeft + tw <= w - ww - 16) return
      if (toolbarRight + 8 + tw <= w - ww - 16) {
        body.add('tabs-right')
        return
      }
    }
    body.add('tabs-low')
  }
  function setReserved(areas) {
    reserved = areas
    layout()
    requestAnimationFrame(layout) // once fonts/sizes have settled
  }
  if (document.fonts?.ready) document.fonts.ready.then(layout)

  return {
    toast,
    setReserved,
    isOpen: () => !!openId,
    openPanel,
    closePanel,
    selectSlot,
    // Puts the hotbar on item `id` (a tool just picked up); no-op if it is not on the bar.
    selectItem(id) {
      refreshHotbar()
      const i = slotItems.indexOf(id)
      if (i < 0) return
      if (selected !== i) selectSlot(i)
    },
    // `hold` (0..1 or null): a hold-to-act prompt shows its progress as a fill.
    setPrompt(text, hold = null) {
      if (!text) {
        prompt.hidden = true
        promptDown = false
        return
      }
      if (prompt.dataset.text !== text) {
        prompt.dataset.text = text
        prompt.innerHTML = text
      }
      prompt.classList.toggle('hold', hold !== null)
      const k = hold === null ? '0' : hold.toFixed(3)
      if (prompt.dataset.hold !== k) {
        prompt.dataset.hold = k
        prompt.style.setProperty('--hold', k)
      }
      prompt.hidden = false
    },
    promptPressed: () => promptDown && !prompt.hidden,
    setHealth(frac) {
      const k = Math.round(Math.min(1, Math.max(0, frac)) * 200) / 200
      if (k === healthShown) return
      healthShown = k
      healthFill.style.transform = `scaleX(${k})`
      healthEl.classList.toggle('low', k < 0.3)
    },
    setPrisoners(n, cap) {
      cargoEl.querySelector('span').textContent = `${n}/${cap}`
      cargoEl.classList.toggle('full', n >= cap)
    },
    // weather: an icon (weather.js; '' when clear) shown instead of the sun / moon.
    setClock(text, night, weather = '') {
      const key = text + night + weather
      if (key === clockShown) return
      clockShown = key
      clockEl.querySelector('span').textContent = text
      clockEl.querySelector('i').textContent = weather || (night ? '☾' : '☀')
      clockEl.classList.toggle('night', night)
    },
    // 0..1 of the hunger bar; the DOM is only touched when it visibly changes.
    setHunger(frac) {
      const k = Math.round(Math.min(1, Math.max(0, frac)) * 400) / 400
      if (k !== hungerShown) {
        hungerShown = k
        hungerFill.style.transform = `scaleX(${k})`
      }
      const v = frac * HUNGER.max
      const st = v < HUNGER.starving ? 'starving' : v < HUNGER.low ? 'low' : ''
      if (st !== hungerState) {
        hungerState = st
        hungerEl.classList.toggle('low', !!st)
        hungerEl.classList.toggle('starving', st === 'starving')
      }
    },
    setFps(show, text) {
      fpsEl.hidden = !show
      if (show) fpsEl.textContent = text
    },
    claimed,
  }
}
