// A shop / service menu (the diner, the mechanic garage): a panel of sections, each a
// list of rows with an icon, a name, a line of detail and a Cash button. Everything
// costs Cash (never premium currency). open(build) takes a function returning
// { title, icon, sections: [{ title, rows: [{ icon, name, desc, price, label?, act?,
// disabled?, note? }] }], footer? }; it is called again after every purchase so prices
// and states stay current. Pointer events only (mouse and touch alike); Esc, ✕ or a
// tap outside closes it.
import './menu.css'
import { economy, onEconomy } from '../economy.js'

const money = (n) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

export function createMenu({ sfx }) {
  const root = document.createElement('div')
  root.className = 'menu'
  root.hidden = true
  root.innerHTML = `<div class="menu-panel">
    <div class="menu-head"><span class="menu-icon"></span><span class="menu-title"></span><span class="menu-cash"></span><button class="menu-close" type="button" aria-label="Close">✕</button></div>
    <div class="menu-body"></div>
    <div class="menu-foot"></div>
  </div>`
  document.body.appendChild(root)
  const q = (s) => root.querySelector(s)
  const body = q('.menu-body')
  let build = null
  root.addEventListener('pointerdown', (e) => {
    e.stopPropagation()
    if (e.target === root) close()
  })
  q('.menu-close').addEventListener('click', (e) => {
    e.stopPropagation()
    close()
  })
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && build) {
      e.stopImmediatePropagation()
      close()
    }
  }, { capture: true })
  onEconomy(() => {
    q('.menu-cash').textContent = money(economy.cash)
  })

  function render() {
    const m = build()
    q('.menu-title').textContent = m.title
    q('.menu-icon').textContent = m.icon ?? ''
    q('.menu-cash').textContent = money(economy.cash)
    q('.menu-foot').textContent = m.footer ?? ''
    body.innerHTML = ''
    for (const sec of m.sections) {
      const h = document.createElement('div')
      h.className = 'menu-sec'
      h.textContent = sec.title
      body.append(h)
      for (const r of sec.rows) {
        const row = document.createElement('div')
        row.className = 'menu-row'
        row.innerHTML = `<span class="mr-icon">${r.icon ?? ''}</span><span class="mr-text"><b></b><i></i></span>`
        row.querySelector('b').textContent = r.name
        row.querySelector('i').textContent = r.note ?? r.desc ?? ''
        if (r.note) row.querySelector('i').classList.add('note')
        const b = document.createElement('button')
        b.type = 'button'
        b.className = 'mr-buy'
        const short = r.price > economy.cash + 1e-9
        b.textContent = r.label ?? (r.price ? money(r.price) : 'FREE')
        b.disabled = !!r.disabled || !r.act
        b.classList.toggle('poor', short && !b.disabled)
        b.addEventListener('pointerdown', (e) => e.stopPropagation())
        b.addEventListener('click', (e) => {
          e.stopPropagation()
          if (b.disabled) return
          if (short) {
            sfx?.error()
            row.classList.remove('shake')
            void row.offsetWidth
            row.classList.add('shake')
            return
          }
          r.act()
          if (build) render() // the row may have closed the menu
        })
        row.append(b)
        body.append(row)
      }
    }
  }
  function close() {
    if (!build) return
    build = null
    root.hidden = true
    sfx?.close()
  }

  return {
    get isOpen() {
      return !!build
    },
    open(fn) {
      build = fn
      root.hidden = false
      document.exitPointerLock?.()
      sfx?.open()
      render()
    },
    refresh() {
      if (build) render()
    },
    close,
  }
}
