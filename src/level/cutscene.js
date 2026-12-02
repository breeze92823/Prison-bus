import './level.css'
import { CUTSCENE, WORKSHOP } from '../config.js'
import { inputState } from '../input.js'
import { player, resetPlayer, script } from '../player.js'

// The intro cutscene in the workshop: the player's own avatar jogs a scripted path
// (player.js `script`, so it still collides like normal) while the camera cuts
// between the shots in CUTSCENE, with letterbox bars, typed dialogue in a name
// box, E / click / tap to hurry a line and a SKIP button (Enter on a keyboard).
// Shots and lines are keyed to path events (see CUTSCENE in config.js).
//   deps: { sfx, name() -> speaker name, onEnd() }
function el(tag, className, html = '') {
  const e = document.createElement(tag)
  e.className = className
  if (html) e.innerHTML = html
  return e
}

export function createCutscene({ sfx, name, onEnd }) {
  const O = WORKSHOP.origin
  const C = CUTSCENE

  // --- DOM ---
  const root = el('div', 'cs')
  root.style.setProperty('--bar', `${C.letterbox * 100}vh`)
  const top = el('div', 'cs-bar cs-top')
  const bottom = el('div', 'cs-bar cs-bottom')
  const box = el('div', 'cs-box')
  const who = el('div', 'cs-name')
  const text = el('div', 'cs-text')
  const hint = el('div', 'cs-hint', '<kbd>E</kbd> / Tap · Next')
  box.append(who, text, hint)
  const skipBtn = el('button', 'cs-skip', 'SKIP')
  skipBtn.type = 'button'
  const fade = el('div', 'cs-fade')
  root.append(top, bottom, box, skipBtn, fade)
  document.body.appendChild(root)
  root.addEventListener('pointerdown', (e) => {
    if (e.target === skipBtn) return
    e.stopPropagation()
    if (state.active) next()
  })
  skipBtn.addEventListener('pointerdown', (e) => e.stopPropagation())
  skipBtn.addEventListener('click', (e) => {
    e.stopPropagation()
    sfx.click()
    skip()
  })

  // --- State (reused objects only: nothing allocated per frame) ---
  const state = { active: false, ending: false, time: 0, idx: 0, phase: 'move', waitT: 0, shot: 0, shotT: 0, stuckT: 0, bestD: Infinity }
  const line = { text: '', chars: 0, read: 0, on: false }
  const pending = [] // { at, text }
  const cam = { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0, snap: true }
  const want = { x: 0, y: 0, z: 0, lx: 0, ly: 0, lz: 0 }

  const wx = (x) => O.x + x
  const wz = (z) => O.z + z

  function fire(event) {
    if (C.shots[state.shot]?.until === event && state.shot < C.shots.length - 1) {
      state.shot++
      state.shotT = 0
      cam.snap = true
    }
    for (const l of C.lines) if (l.at === event) pending.push({ at: state.time + (l.delay ?? 0), text: l.text })
  }

  function showLine(t) {
    line.text = t
    line.chars = 0
    line.read = 0
    line.on = true
    who.textContent = name()
    text.textContent = ''
    box.classList.add('on')
  }
  function closeLine() {
    line.on = false
    box.classList.remove('on')
  }

  // E / click / tap: finish typing the line, or close it.
  function next() {
    if (!line.on) return
    if (line.chars < line.text.length) {
      line.chars = line.text.length
      text.textContent = line.text
    } else closeLine()
  }

  function start() {
    Object.assign(state, { active: true, ending: false, time: 0, idx: 0, phase: 'move', waitT: 0, shot: 0, shotT: 0, stuckT: 0, bestD: Infinity })
    pending.length = 0
    closeLine()
    const s = WORKSHOP.start
    resetPlayer({ x: wx(s.x), y: 0.05, z: wz(s.z) }, s.facing)
    script.on = true
    script.face = null
    cam.snap = true
    document.body.classList.add('cutscene')
    root.classList.add('on')
    fade.style.transition = 'none'
    fade.style.opacity = '1'
    requestAnimationFrame(() => {
      fade.style.transition = `opacity ${C.fade}s ease`
      fade.style.opacity = '0'
    })
    sfx.whoosh()
    // The actor starts on waypoint 0.
    fire('p0')
    fire('l0')
    state.idx = 1
  }

  // Fade to black, hand control back, fade in. `place` puts the player somewhere first.
  function finish(place) {
    if (state.ending) return
    state.ending = true
    closeLine()
    pending.length = 0
    fade.style.transition = `opacity ${C.fade}s ease`
    fade.style.opacity = '1'
    setTimeout(() => {
      script.on = false
      script.wishX = script.wishZ = 0
      if (place) resetPlayer({ x: wx(place.x), y: 0.05, z: wz(place.z) }, place.facing)
      state.active = false
      document.body.classList.remove('cutscene')
      root.classList.remove('on')
      onEnd()
      fade.style.opacity = '0'
    }, C.fade * 1000 + 60)
  }
  function skip() {
    if (state.active) finish(WORKSHOP.free)
  }

  function moveActor(dt) {
    const p = player.position
    if (state.phase === 'move') {
      const t = C.path[state.idx]
      const dx = wx(t.x) - p.x
      const dz = wz(t.z) - p.z
      const d = Math.hypot(dx, dz)
      // Stuck against something for a while: put the actor on the waypoint.
      if (d < state.bestD - 0.05) {
        state.bestD = d
        state.stuckT = 0
      } else if ((state.stuckT += dt) > 1.2) {
        resetPlayer({ x: wx(t.x), y: p.y, z: wz(t.z) }, player.facing)
        state.stuckT = 0
      }
      if (d < 0.35) {
        script.wishX = script.wishZ = 0
        state.phase = 'wait'
        state.waitT = t.wait ?? 0
        script.face = t.face ?? null
        fire(`p${state.idx}`)
      } else {
        script.wishX = dx / d
        script.wishZ = dz / d
        script.speed = Math.min(C.runSpeed, 1.5 + d * 4)
        script.face = null
      }
    } else {
      script.wishX = script.wishZ = 0
      state.waitT -= dt
      if (state.waitT <= 0 && !line.on && pending.length === 0) {
        if (state.idx >= C.path.length - 1) {
          fire('end')
          finish(null)
          return
        }
        fire(`l${state.idx}`)
        state.idx++
        state.phase = 'move'
        state.bestD = Infinity
        state.stuckT = 0
      }
    }
  }

  function updateLine(dt) {
    for (let i = pending.length - 1; i >= 0; i--) {
      if (state.time >= pending[i].at && !line.on) {
        showLine(pending[i].text)
        pending.splice(i, 1)
      }
    }
    if (!line.on) return
    if (line.chars < line.text.length) {
      const before = Math.floor(line.chars)
      line.chars = Math.min(line.text.length, line.chars + C.typeRate * dt)
      const n = Math.floor(line.chars)
      if (n !== before) {
        text.textContent = line.text.slice(0, n)
        if (line.text[n - 1] !== ' ') sfx.blip()
      }
    } else if ((line.read += dt) > C.readTime + line.text.length * 0.02) closeLine()
  }

  function updateCamera(camera, dt) {
    const shot = C.shots[state.shot]
    state.shotT += dt
    const p = player.renderPosition
    if (shot.cam === 'follow') {
      const fx = Math.sin(player.facing)
      const fz = Math.cos(player.facing)
      const [ox, oy, oz] = shot.offset
      want.x = p.x - fz * ox + fx * oz
      want.y = p.y + oy
      want.z = p.z + fx * ox + fz * oz
      want.lx = p.x + fx * 4
      want.ly = p.y + shot.lookHeight
      want.lz = p.z + fz * 4
    } else {
      want.x = wx(shot.pos[0])
      want.y = shot.pos[1]
      want.z = wz(shot.pos[2])
      if (shot.look === 'actor') {
        want.lx = p.x
        want.ly = p.y + shot.lookHeight
        want.lz = p.z
      } else {
        want.lx = wx(shot.look[0])
        want.ly = shot.look[1]
        want.lz = wz(shot.look[2])
      }
      if (shot.push) {
        // Slow dolly toward the subject.
        const k = Math.min(0.5, shot.push * state.shotT)
        want.x += (want.lx - want.x) * k
        want.y += (want.ly - want.y) * k
        want.z += (want.lz - want.z) * k
      }
    }
    if (cam.snap) {
      Object.assign(cam, want)
      cam.snap = false
      if (camera.fov !== shot.fov) {
        camera.fov = shot.fov
        camera.updateProjectionMatrix()
      }
    } else {
      const kp = shot.cam === 'follow' ? 1 - Math.exp(-5 * dt) : 1
      const kl = 1 - Math.exp(-6 * dt)
      cam.x += (want.x - cam.x) * kp
      cam.y += (want.y - cam.y) * kp
      cam.z += (want.z - cam.z) * kp
      cam.lx += (want.lx - cam.lx) * kl
      cam.ly += (want.ly - cam.ly) * kl
      cam.lz += (want.lz - cam.lz) * kl
    }
    camera.position.set(cam.x, cam.y, cam.z)
    camera.lookAt(cam.lx, cam.ly, cam.lz)
  }

  return {
    get active() {
      return state.active
    },
    start,
    next,
    skip,
    // Per frame while active: drives the actor, the dialogue and the camera.
    update(dt, camera) {
      inputState.look.dx = inputState.look.dy = 0
      inputState.zoom = 0
      state.time += dt
      if (!state.ending) {
        moveActor(dt)
        updateLine(dt)
      }
      updateCamera(camera, dt)
    },
  }
}
