// The road map (GAME_DESIGN.md section 2): M / the MAP button opens it on the road.
// Two views on canvases:
//   strip   the whole road, gate to prison: explored stretches lit, the rest in fog;
//           checkpoints, fuel stations (with their price), side roads (farm, quarry)
//           and the prison once discovered; the bus.
//   local   top-down, MAP.span m round you (the road ahead is up; the driver's left
//           is left): the highway, side roads and their lots, station forecourts, the
//           bus and you on foot; unexplored ground is fogged.
// Fog of war: route bands of MAP.cell m within MAP.reveal m of the bus / the player
// are explored as you go (per trip: reset() on a new one). Pure 2D canvas, redrawn
// every MAP.refresh s while open.
import { MAP, TRIP, WORKSHOP } from '../config.js'
import { origin } from '../origin.js'
import { player } from '../player.js'
import { SIDE_ROADS, STATION_LIST, centerX, roadEnd, stationRoute } from './routepath.js'
import { campState } from './campprops.js'

const G = TRIP.gate
const O = WORKSHOP.origin
const CELLS = Math.ceil((roadEnd - G.z) / MAP.cell) + 1
const NAMES = { farm: 'Old Farm', quarry: 'Quarry' }
const SIDE_W = 10 // m drawn for a side road
const ICON = { farm: '🏚', quarry: '⛏', station: '⛽', fuel: '⛽', diner: '🍔', garage: '🔧', police: '🚓', prison: '🏛', camp: '⛺', village: '🏘' }
const STOP_LABEL = { diner: 'Diner', garage: 'Mechanic', police: 'Police', camp: 'Bandit Camp', village: 'Bandit Village' }

export function createMap({ trip, sfx, onOpen }) {
  const explored = new Uint8Array(CELLS)
  const cellOf = (z) => Math.max(0, Math.min(CELLS - 1, Math.floor((z - G.z) / MAP.cell)))
  const seen = (z) => explored[cellOf(z)] === 1

  // --- DOM ---
  const root = document.createElement('div')
  root.className = 'map'
  root.hidden = true
  root.innerHTML = `<div class="map-panel">
      <div class="map-head"><span>ROAD MAP</span><button class="map-close" type="button" aria-label="Close">✕</button></div>
      <canvas class="map-strip"></canvas>
      <canvas class="map-local"></canvas>
      <div class="map-legend"><span>⛽ Fuel</span><span>🍔 Diner</span><span>🔧 Mechanic</span><span>🚓 Police</span><span>🏚 Farm</span><span>⛏ Quarry</span><span class="lg-bus">Bus</span><span class="lg-you">You</span></div>
    </div>`
  document.body.appendChild(root)
  const strip = root.querySelector('.map-strip')
  const local = root.querySelector('.map-local')
  const stopEvents = (e) => e.stopPropagation()
  root.addEventListener('pointerdown', (e) => {
    e.stopPropagation()
    if (e.target === root) close()
  })
  root.querySelector('.map-close').addEventListener('click', (e) => {
    stopEvents(e)
    close()
  })
  let open = false
  let timer = 0
  // Esc closes the map (before it reaches the portal menu).
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && open) {
      e.stopImmediatePropagation()
      close()
    }
  }, { capture: true })

  function fit(c) {
    const r = c.getBoundingClientRect()
    const dpr = Math.min(2, window.devicePixelRatio || 1)
    const w = Math.max(1, Math.round(r.width * dpr))
    const h = Math.max(1, Math.round(r.height * dpr))
    if (c.width !== w || c.height !== h) {
      c.width = w
      c.height = h
    }
    return dpr
  }

  // The bus and the player in route space.
  const you = { x: 0, z: 0 }
  function where() {
    you.x = player.position.x + origin.x - O.x
    you.z = player.position.z + origin.z - O.z
  }
  const onFoot = () => !trip.pinned

  // --- The whole road, gate to prison ---
  function drawStrip() {
    const dpr = fit(strip)
    const ctx = strip.getContext('2d')
    const W = strip.width
    const H = strip.height
    ctx.clearRect(0, 0, W, H)
    const pad = 28 * dpr
    const y = H * 0.58
    const X = (z) => pad + ((z - G.z) / (roadEnd - G.z)) * (W - pad * 2)
    // Fog under the line, explored stretches lit.
    ctx.lineCap = 'round'
    ctx.lineWidth = 8 * dpr
    ctx.strokeStyle = '#3a3f4a'
    ctx.beginPath()
    ctx.moveTo(X(G.z), y)
    ctx.lineTo(X(roadEnd), y)
    ctx.stroke()
    ctx.strokeStyle = '#f2c230'
    let run = -1
    for (let i = 0; i <= CELLS; i++) {
      const on = i < CELLS && explored[i]
      if (on && run < 0) run = i
      if (!on && run >= 0) {
        ctx.beginPath()
        ctx.moveTo(X(G.z + run * MAP.cell), y)
        ctx.lineTo(X(Math.min(roadEnd, G.z + i * MAP.cell)), y)
        ctx.stroke()
        run = -1
      }
    }
    // Checkpoint ticks.
    ctx.fillStyle = 'rgba(255,255,255,0.55)'
    for (const f of TRIP.checkpoints) ctx.fillRect(X(G.z + f * TRIP.length) - dpr, y - 7 * dpr, 2 * dpr, 14 * dpr)
    // Places once discovered.
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `${16 * dpr}px system-ui, sans-serif`
    for (const st of STATION_LIST) if (seen(st.z)) ctx.fillText(ICON[st.kind], X(st.z), st.side < 0 ? y - 18 * dpr : y + 20 * dpr)
    for (const r of SIDE_ROADS) if (seen(r.z)) ctx.fillText(ICON[r.kind], X(r.z), y + 20 * dpr)
    ctx.fillText(ICON.prison, X(roadEnd), y - 18 * dpr)
    // Ends + the bus.
    ctx.font = `600 ${11 * dpr}px Fredoka, system-ui, sans-serif`
    ctx.fillStyle = '#cfd6e2'
    ctx.fillText('DEPOT', X(G.z), y + 20 * dpr)
    ctx.fillText('PRISON', X(roadEnd), y + 20 * dpr)
    const bx = X(Math.max(G.z, Math.min(roadEnd, trip.busZ)))
    ctx.fillStyle = '#ffd23a'
    ctx.strokeStyle = '#1b1d22'
    ctx.lineWidth = 3 * dpr
    ctx.beginPath()
    ctx.arc(bx, y, 7 * dpr, 0, Math.PI * 2)
    ctx.fill()
    ctx.stroke()
  }

  // --- Top-down round you ---
  const P = { x: 0, z: 0 }
  function drawLocal() {
    const dpr = fit(local)
    const ctx = local.getContext('2d')
    const W = local.width
    const H = local.height
    const s = Math.min(W, H) / MAP.span // px per m
    const cx = onFoot() ? you.x : trip.busX
    const cz = onFoot() ? you.z : trip.busZ
    // The road ahead (+z) is up; standing that way, +x is on the left.
    const sx = (x) => W / 2 - (x - cx) * s
    const sz = (z) => H / 2 - (z - cz) * s
    const z0 = cz - (H / 2) / s - 50
    const z1 = cz + (H / 2) / s + 50
    ctx.fillStyle = '#5d8a45'
    ctx.fillRect(0, 0, W, H)
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    // Side roads and their lots.
    for (const r of SIDE_ROADS) {
      if (r.box[3] < z0 || r.box[1] > z1) continue
      ctx.strokeStyle = '#a7855c'
      ctx.lineWidth = Math.max(2 * dpr, SIDE_W * s)
      ctx.beginPath()
      for (let i = 0; i < r.pts.length; i += 2) ctx[i ? 'lineTo' : 'moveTo'](sx(r.pts[i]), sz(r.pts[i + 1]))
      ctx.stroke()
      ctx.fillStyle = '#a7855c'
      ctx.beginPath()
      ctx.arc(sx(r.lot.x), sz(r.lot.z), Math.max(5 * dpr, 34 * s), 0, Math.PI * 2)
      ctx.fill()
    }
    // Station forecourts.
    for (const st of STATION_LIST) {
      if (st.z < z0 - 200 || st.z > z1 + 200) continue
      ctx.fillStyle = '#c9c7c0'
      ctx.beginPath()
      const Y = st.layout
      for (const [a, c] of [[-Y.half, -Y.edge], [Y.half, -Y.edge], [Y.half, -Y.back], [-Y.half, -Y.back]]) {
        stationRoute(st, a, c, P)
        ctx.lineTo(sx(P.x), sz(P.z))
      }
      ctx.fill()
    }
    // The highway.
    ctx.strokeStyle = '#3b3e44'
    ctx.lineWidth = Math.max(4 * dpr, TRIP.roadHalf * 2 * s)
    ctx.beginPath()
    let first = true
    for (let z = Math.max(G.z - 40, z0); z <= Math.min(roadEnd, z1); z += 10) {
      ctx[first ? 'moveTo' : 'lineTo'](sx(centerX(z)), sz(z))
      first = false
    }
    ctx.stroke()
    ctx.strokeStyle = '#e8c23a'
    ctx.lineWidth = Math.max(1, dpr)
    ctx.stroke()
    // Fog over the bands not explored yet.
    ctx.fillStyle = 'rgba(20,24,32,0.92)'
    const c0 = cellOf(z0)
    const c1 = cellOf(z1)
    for (let i = c0; i <= c1; i++) {
      if (explored[i]) continue
      const za = G.z + i * MAP.cell
      ctx.fillRect(0, sz(za + MAP.cell), W, MAP.cell * s + 1)
    }
    if (z0 < G.z) ctx.fillRect(0, sz(G.z), W, H - sz(G.z)) // behind the depot gate
    // Labels on what is explored.
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = `600 ${12 * dpr}px Fredoka, system-ui, sans-serif`
    const label = (text, x, y) => {
      ctx.lineWidth = 3 * dpr
      ctx.strokeStyle = 'rgba(0,0,0,0.75)'
      ctx.strokeText(text, x, y)
      ctx.fillStyle = '#fff'
      ctx.fillText(text, x, y)
    }
    for (const r of SIDE_ROADS) if (r.box[3] > z0 && r.box[1] < z1 && seen(r.z)) label(`${ICON[r.kind]} ${NAMES[r.kind]}`, sx(r.lot.x), sz(r.lot.z))
    for (const st of STATION_LIST) {
      if (st.z < z0 || st.z > z1 || !seen(st.z)) continue
      stationRoute(st, 0, -st.layout.back / 2, P)
      label(st.kind === 'fuel' ? `${ICON.fuel} $${st.price.toFixed(2)}/gal` : `${ICON[st.kind]} ${STOP_LABEL[st.kind]}${st.camp !== undefined && campState.get(st.camp)?.cleared ? ' ✓' : ''}`, sx(P.x), sz(P.z))
    }
    if (roadEnd > z0 && roadEnd < z1) label(`${ICON.prison} State Prison`, sx(centerX(roadEnd)), sz(roadEnd) - 14 * dpr)
    // The bus (a box along its heading) and you (a dot) on foot.
    const h = trip.heading
    ctx.save()
    ctx.translate(sx(trip.busX), sz(trip.busZ))
    ctx.rotate(-h) // the map mirrors x (left is +x), so the turn reverses
    ctx.fillStyle = '#ffd23a'
    ctx.strokeStyle = '#1b1d22'
    ctx.lineWidth = 2 * dpr
    const bw = Math.max(7 * dpr, 7 * s)
    const bl = Math.max(16 * dpr, 24 * s)
    ctx.fillRect(-bw / 2, -bl / 2, bw, bl)
    ctx.strokeRect(-bw / 2, -bl / 2, bw, bl)
    ctx.fillStyle = '#1b1d22'
    ctx.fillRect(-bw / 2, -bl / 2, bw, bl * 0.18) // the nose (up = forward)
    ctx.restore()
    if (onFoot()) {
      ctx.fillStyle = '#3aa0ff'
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 2 * dpr
      ctx.beginPath()
      ctx.arc(sx(you.x), sz(you.z), 6 * dpr, 0, Math.PI * 2)
      ctx.fill()
      ctx.stroke()
    }
    // Scale bar.
    ctx.fillStyle = 'rgba(0,0,0,0.5)'
    ctx.fillRect(10 * dpr, H - 24 * dpr, 200 * s + 8 * dpr, 16 * dpr)
    ctx.fillStyle = '#fff'
    ctx.fillRect(14 * dpr, H - 18 * dpr, 200 * s, 3 * dpr)
    ctx.font = `600 ${10 * dpr}px Fredoka, system-ui, sans-serif`
    ctx.textAlign = 'left'
    ctx.fillText('200 m', 16 * dpr + 200 * s, H - 16 * dpr)
  }

  function close() {
    if (!open) return
    open = false
    root.hidden = true
    sfx?.close()
  }
  function draw() {
    where()
    drawStrip()
    drawLocal()
  }

  return {
    get open() {
      return open
    },
    toggle() {
      if (open) return close()
      open = true
      root.hidden = false
      sfx?.open()
      onOpen?.()
      draw()
    },
    close,
    reset() {
      explored.fill(0)
      close()
    },
    // Per frame on the road: explore round the bus and the player; redraw while open.
    update(dt, active) {
      if (!active) return
      where()
      for (const z of [trip.busZ, you.z]) {
        const a = cellOf(z - MAP.reveal)
        const b = cellOf(z + MAP.reveal)
        for (let i = a; i <= b; i++) explored[i] = 1
      }
      if (open && (timer -= dt) <= 0) {
        timer = MAP.refresh
        drawStrip()
        drawLocal()
      }
    },
    // Dev: explore the whole road.
    revealAll() {
      explored.fill(1)
    },
  }
}
