// The Criminal Report (GAME_DESIGN.md section 4): a paper transport record for one
// prisoner — name, mugshot, crime history (year, crime, sentence), the officers'
// behaviour notes, the pay offer under the card, the restraints to put on him
// (RESTRAINTS, bought here in Cash: the better ones calm him), ACCEPT / DECLINE, and
// the footer "Department of Corrections – Transport Copy". No danger level anywhere:
// reading it is the skill. E accepts, Q declines (while it is open); ✕ / Esc puts it away.
import './report.css'
import { drawMugshot } from '../level/prisoners.js'
import { RESTRAINTS } from '../config.js'
import { economy } from '../economy.js'

export function createReport({ sfx }) {
  const root = document.createElement('div')
  root.className = 'report'
  root.hidden = true
  root.innerHTML = `<div class="rep-wrap">
    <div class="rep-card">
      <div class="rep-head"><span>DEPARTMENT OF CORRECTIONS</span><b>CRIMINAL REPORT</b><button class="rep-close" type="button" aria-label="Close">✕</button></div>
      <div class="rep-top">
        <canvas class="rep-mug" width="200" height="250"></canvas>
        <div class="rep-id">
          <div><i>Name</i><b class="rep-name"></b></div>
          <div><i>Age</i><b class="rep-age"></b></div>
          <div><i>Inmate no.</i><b class="rep-num"></b></div>
          <div><i>Transfer to</i><b>State Prison</b></div>
        </div>
      </div>
      <div class="rep-sec">CRIME HISTORY</div>
      <table class="rep-hist"><thead><tr><th>Year</th><th>Crime</th><th>Sentence</th></tr></thead><tbody></tbody></table>
      <div class="rep-sec">BEHAVIOUR NOTES</div>
      <ul class="rep-notes"></ul>
      <div class="rep-foot">Department of Corrections – Transport Copy</div>
    </div>
    <div class="rep-offer"></div>
    <div class="rep-restraints"></div>
    <div class="rep-btns">
      <button class="rep-btn rep-accept" type="button">ACCEPT <kbd>E</kbd></button>
      <button class="rep-btn rep-decline" type="button">DECLINE <kbd>Q</kbd></button>
    </div>
    <div class="rep-count"></div>
  </div>`
  document.body.appendChild(root)
  const q = (s) => root.querySelector(s)
  const mug = q('.rep-mug')
  let cur = null
  let restraint = 'cuffs' // chosen on the card (RESTRAINTS)
  const rbox = q('.rep-restraints')
  function drawRestraints() {
    rbox.innerHTML = ''
    for (const r of RESTRAINTS) {
      const b = document.createElement('button')
      b.type = 'button'
      b.className = 'rep-rst' + (r.id === restraint ? ' on' : '')
      b.innerHTML = '<b></b><i></i>'
      b.querySelector('b').textContent = r.name
      b.querySelector('i').textContent = r.price ? `$${r.price}` : 'FREE'
      b.disabled = r.price > economy.cash
      b.addEventListener('pointerdown', (e) => e.stopPropagation())
      b.addEventListener('click', (e) => {
        e.stopPropagation()
        restraint = r.id
        sfx?.click()
        drawRestraints()
      })
      rbox.append(b)
    }
  }

  const stop = (e) => e.stopPropagation()
  root.addEventListener('pointerdown', stop)
  const accept = () => {
    if (!cur || q('.rep-accept').disabled) return
    sfx?.buy()
    cur.onAccept(restraint)
  }
  const decline = () => {
    if (!cur) return
    cur.onDecline()
  }
  function close(user = false) {
    if (!cur) return
    const c = cur
    cur = null
    root.hidden = true
    if (user) c.onClose?.()
  }
  q('.rep-accept').addEventListener('click', (e) => {
    stop(e)
    accept()
  })
  q('.rep-decline').addEventListener('click', (e) => {
    stop(e)
    decline()
  })
  q('.rep-close').addEventListener('click', (e) => {
    stop(e)
    close(true)
  })
  // While open it owns E / Q / Esc (capture: before the game's own keys).
  window.addEventListener('keydown', (e) => {
    if (!cur || e.repeat) return
    if (e.code === 'KeyE') accept()
    else if (e.code === 'KeyQ') decline()
    else if (e.code === 'Escape') close(true)
    else return
    e.stopImmediatePropagation()
    e.preventDefault()
  }, { capture: true })

  return {
    get isOpen() {
      return !!cur
    },
    // { prisoner, index, total, seated, capacity, onAccept(restraintId), onDecline, onClose }
    open(o) {
      cur = o
      const p = o.prisoner
      q('.rep-name').textContent = p.name
      q('.rep-age').textContent = String(p.age)
      q('.rep-num').textContent = p.number
      drawMugshot(mug, p)
      const tb = q('.rep-hist tbody')
      tb.innerHTML = ''
      for (const h of p.history) {
        const tr = document.createElement('tr')
        for (const v of [h.year, h.crime, h.sentence]) {
          const td = document.createElement('td')
          td.textContent = String(v)
          tr.append(td)
        }
        tb.append(tr)
      }
      const ul = q('.rep-notes')
      ul.innerHTML = ''
      for (const n of p.notes) {
        const li = document.createElement('li')
        li.textContent = n
        ul.append(li)
      }
      restraint = 'cuffs'
      drawRestraints()
      q('.rep-offer').innerHTML = `Pay offer: <b>$${p.perMile.toFixed(2)}</b> / mile + <b>$${p.delivery}</b> on delivery`
      const full = o.seated >= o.capacity
      q('.rep-accept').disabled = full
      q('.rep-count').textContent = `Report ${o.index + 1} of ${o.total} · Bus ${o.seated}/${o.capacity} prisoners${full ? ' · FULL' : ''}`
      root.hidden = false
      root.scrollTop = 0
      document.exitPointerLock?.()
      sfx?.open()
    },
    close: () => close(false),
  }
}
