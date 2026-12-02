import { CanvasTexture, Group, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry, RepeatWrapping, SRGBColorSpace } from 'three'
import { SHOP_ITEMS, STATIONS, WORKSHOP } from '../config.js'
import { bake } from '../bake.js'
import { neon, yawQuat } from '../propkit.js'
import { block, box, canvasTexture, cyl, INSET, mat, signPlane, signText, roundRect } from '../lobby/kit.js'
import { RAPIER, world } from '../physics.js'
import { origin } from '../origin.js'
import { STATION_LAYOUT as LY, stationRoute } from './routepath.js'

// A roadside fuel station (routepath.js places it on the driver's right), modelled
// on the user's reference shots: a forecourt with a canopy over one pump island
// (two pumps, each with a $/gallon + SALE + GALLONS display and a green nozzle in
// its holster), a price pylon by the road, the shop (glass front, brand tower over
// the door) and an "Unlimited Fuel" pedestal by its door. Inside the shop: coolers
// of water and energy drinks, a snack shelf (chips, chocolate), a deli case
// (sandwiches), a jerry can rack, a counter and a table with stools.
// Built in the station's frame: local x = c (across the road, the lot at c < 0),
// local z = a (along the road); `frame` turns that onto the road's heading.
// Static parts are baked; the nozzles, displays, shop items and the pedestal's can
// stay separate for station.js, which finds them through `liveStations`.
// Colliders (Rapier, fixed, parentless so the floating origin moves them) are made
// here and removed in dispose().
const O = WORKSHOP.origin

// Every station that is built right now (its chunk is loaded): station.js reads these.
export const liveStations = new Set()

const ITEM_SCALE = 1.25 // shop goods a little larger than life, so they read from a step back

// --- Shop goods (each a small group; station.js scales the one you look at) ---
function goods(id) {
  const g = new Group()
  switch (id) {
    case 'water':
      cyl(g, 0.075, 0.085, 0.26, mat('#e8f2fa', { roughness: 0.2 }), 0, 0.13, 0, { seg: 10 })
      cyl(g, 0.088, 0.088, 0.09, mat('#1d56a8', { roughness: 0.5 }), 0, 0.13, 0, { seg: 10 })
      cyl(g, 0.035, 0.035, 0.05, mat('#1f6fd1', { roughness: 0.5 }), 0, 0.285, 0, { seg: 8 })
      break
    case 'soda':
      cyl(g, 0.06, 0.06, 0.2, mat('#ff8a1f', { roughness: 0.35, metalness: 0.4 }), 0, 0.1, 0, { seg: 10 })
      cyl(g, 0.062, 0.062, 0.08, mat('#1d2433', { roughness: 0.4 }), 0, 0.1, 0, { seg: 10 })
      break
    case 'chips':
      box(g, 0.28, 0.36, 0.09, mat('#f0b818', { roughness: 0.4 }), 0, 0.18, 0)
      box(g, 0.14, 0.12, 0.02, mat('#c8361c', { roughness: 0.5 }), 0, 0.18, 0.05)
      break
    case 'chocolate':
      box(g, 0.34, 0.05, 0.15, mat('#d8262c', { roughness: 0.45 }), 0.06, 0.025, 0)
      box(g, 0.14, 0.05, 0.14, mat('#5a3218', { roughness: 0.6 }), -0.17, 0.025, 0)
      break
    case 'sandwich':
      cyl(g, 0.17, 0.17, 0.09, mat('#e8c27a', { roughness: 0.8 }), 0, 0.05, 0, { seg: 3, rx: 0 })
      cyl(g, 0.171, 0.171, 0.02, mat('#5aa83a', { roughness: 0.7 }), 0, 0.05, 0, { seg: 3 })
      break
    case 'jerrycan':
      box(g, 0.2, 0.46, 0.36, mat('#d8262c', { roughness: 0.45 }), 0, 0.23, 0)
      box(g, 0.06, 0.06, 0.2, mat('#2b2f35', { roughness: 0.5 }), 0, 0.5, -0.04)
      cyl(g, 0.035, 0.035, 0.12, mat('#2b2f35', { roughness: 0.5 }), 0, 0.5, 0.14, { rx: 0.6 })
      break
  }
  g.scale.setScalar(ITEM_SCALE)
  return g
}

// The pump's nozzle (also used in the player's hand by station.js).
export function nozzleModel() {
  const g = new Group()
  const green = mat('#2f6b2a', { roughness: 0.45 })
  const black = mat('#15171b', { roughness: 0.6 })
  box(g, 0.1, 0.16, 0.26, green, 0, 0, 0) // handle body
  box(g, 0.05, 0.05, 0.2, black, 0, -0.1, -0.02) // lever guard
  cyl(g, 0.025, 0.03, 0.3, black, 0, 0.02, 0.26, { rx: Math.PI / 2 - 0.25, seg: 8 }) // spout
  return g
}

// Pump display: "$x.xx / GALLON", SALE, GALLONS (green LED on black).
function pumpDisplay(price) {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 168
  const ctx = c.getContext('2d')
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  let last = ''
  function draw(sale, gallons) {
    const key = `${sale.toFixed(2)}|${gallons.toFixed(2)}`
    if (key === last) return
    last = key
    ctx.fillStyle = '#05080a'
    ctx.fillRect(0, 0, 256, 168)
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'left'
    ctx.fillStyle = '#ffd23a'
    ctx.font = 'bold 30px monospace'
    ctx.fillText(`$${price.toFixed(2)}/GAL`, 14, 30)
    ctx.fillStyle = '#7dff9a'
    ctx.font = 'bold 34px monospace'
    ctx.fillText('SALE', 14, 84)
    ctx.fillText('GAL', 14, 136)
    ctx.textAlign = 'right'
    ctx.fillText(`$${sale.toFixed(2)}`, 244, 84)
    ctx.fillText(gallons.toFixed(2), 244, 136)
    tex.needsUpdate = true
  }
  draw(0, 0)
  return { tex, draw }
}

function label(text, bg = '#1f5e35', fg = '#ffffff', w = 256, h = 72) {
  return canvasTexture(w, h, (ctx) => {
    ctx.fillStyle = bg
    ctx.fillRect(0, 0, w, h)
    signText(ctx, text, w / 2, h / 2 + 2, h * 0.5, { fill: fg, line: 0, weight: 600 })
  })
}

// A fuel drop, the brand's mark.
function drop(ctx, x, y, r, fill) {
  ctx.fillStyle = fill
  ctx.beginPath()
  ctx.moveTo(x, y - r * 1.5)
  ctx.bezierCurveTo(x + r * 0.6, y - r * 0.6, x + r, y - r * 0.1, x + r, y + r * 0.3)
  ctx.arc(x, y + r * 0.3, r, 0, Math.PI)
  ctx.bezierCurveTo(x - r, y - r * 0.1, x - r * 0.6, y - r * 0.6, x, y - r * 1.5)
  ctx.fill()
}

export function station(f) {
  const st = f.data
  const g = new Group() // baked: static parts, station frame
  const live = new Group() // separate: nozzles, displays, goods, the pedestal's can
  const interior = new Group() // shop goods (station.js shows them only up close)
  const textures = []
  const colliders = []
  const qy = yawQuat(st.hd)
  const rp = { x: 0, z: 0 }
  // A solid box in the station frame: centre (c, a), footprint wc x wa, from y0 up h.
  function solid(c, a, wc, wa, h, y0 = 0) {
    stationRoute(st, a, c, rp)
    const desc = RAPIER.ColliderDesc.cuboid(wc / 2, h / 2, wa / 2)
      .setTranslation(O.x + rp.x - origin.x, st.y + y0 + h / 2, O.z + rp.z - origin.z)
      .setRotation(qy)
      .setFriction(0.8)
    colliders.push(world.createCollider(desc))
  }
  // A drawn + solid block (bottom at y0).
  const wall = (c, a, wc, wa, h, m, y0 = 0) => {
    block(g, wc, h, wa, m, c, a, y0)
    solid(c, a, wc, wa, h, y0)
  }

  const white = mat('#eef0ec', { roughness: 0.8 })
  const green = mat('#1f5e35', { roughness: 0.6 })
  const yellow = mat('#f2b51c', { roughness: 0.5 })
  const dark = mat('#2a2d33', { roughness: 0.7 })
  const concrete = mat('#b9b8b2', { roughness: 0.95 })
  const glass = mat('#9fcbe0', { roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.32 })
  const steel = mat('#8f969e', { roughness: 0.4, metalness: 0.6 })
  const wood = mat('#8a6a4a', { roughness: 0.8 })
  const light = neon('#ffffff', 2.2)

  // --- Forecourt: a level concrete apron from the shoulder to the back of the lot ---
  const apronW = LY.back - LY.edge + 0.6
  block(g, apronW, 0.06, LY.half * 2, concrete, -(LY.edge + LY.back) / 2 + 0.3, 0, -0.03)
  // Lane lines toward the island and a stop bar.
  for (const c of [-14.6, -23.9]) block(g, 0.18, 0.012, 34, white, c, 0, 0.03)

  // --- Pump island, canopy, pumps ---
  const I = LY.island
  wall(I.c, 0, I.w, I.half * 2, 0.25, white)
  // Yellow curb faces along both long edges, yellow bollards at the ends and by the pumps.
  for (const s of [-1, 1]) block(g, 0.03, 0.2, I.half * 2, yellow, I.c + s * (I.w / 2 + 0.015), 0, 0.03)
  for (const a of [-I.half + 0.5, I.half - 0.5, ...LY.pumps.map((p) => p - 1.3), ...LY.pumps.map((p) => p + 1.3)]) {
    cyl(g, 0.16, 0.16, 1.1, yellow, I.c + 0.9, 0.8, a, { seg: 10 })
  }
  const C = LY.canopy
  for (const a of LY.pillars) {
    wall(I.c, a, 0.9, 0.9, C.h, white, 0.25)
    block(g, 1.0, 1.3, 1.0, green, I.c, a, 0.25)
  }
  block(g, C.w, 0.7, C.half * 2, white, C.c, 0, C.h)
  block(g, C.w + 0.3, 0.55, C.half * 2 + 0.3, green, C.c, 0, C.h + 0.7)
  block(g, C.w + 0.34, 0.2, C.half * 2 + 0.34, yellow, C.c, 0, C.h + 0.6)
  for (const a of [-12, -4, 4, 12]) block(g, 5, 0.05, 1.4, light, C.c, a, C.h - 0.05)

  const pumps = []
  for (const [k, pa] of LY.pumps.entries()) {
    const pc = I.c
    wall(pc, pa, 1.2, 1.2, 2.5, white, 0.25)
    block(g, 1.24, 0.7, 1.24, green, pc, pa, 0.25)
    block(g, 1.24, 0.3, 1.24, green, pc, pa, 2.75)
    // Pump number on top.
    const numTex = label(String(st.index * 2 + k + 1), '#ffffff', '#1f5e35', 96, 96)
    textures.push(numTex)
    block(g, 0.5, 0.55, 0.5, white, pc, pa, 3.05)
    signPlane(g, numTex, 0.42, 0.42, pc + 0.25 + INSET, 3.33, pa, Math.PI / 2, { emissive: 0.3 })
    // Display on the face toward the bus lane (+c).
    const disp = pumpDisplay(st.price)
    textures.push(disp.tex)
    const screen = new Mesh(new PlaneGeometry(0.9, 0.6), new MeshBasicMaterial({ map: disp.tex }))
    screen.position.set(pc + 0.6 + INSET, 2.15, pa)
    screen.rotation.y = Math.PI / 2
    live.add(screen)
    box(g, 0.02, 0.68, 0.98, dark, pc + 0.6, 2.15, pa)
    // Holster + nozzle below it, a hose looping down to the island.
    box(g, 0.14, 0.24, 0.34, dark, pc + 0.67, 1.35, pa)
    const nozzle = nozzleModel()
    nozzle.position.set(pc + 0.8, 1.42, pa)
    nozzle.rotation.set(-0.5, Math.PI / 2, 0)
    live.add(nozzle)
    box(g, 0.09, 1.0, 0.09, dark, pc + 0.68, 0.85, pa + 0.32)
    // Anchors (world points for station.js): where you stand to take the nozzle, and the hose's root.
    const anchor = new Object3D()
    anchor.position.set(pc + 1.6, 1.2, pa)
    const hose = new Object3D()
    hose.position.set(pc + 0.66, 1.3, pa + 0.32)
    live.add(anchor, hose)
    pumps.push({ anchor, hose, nozzle, screen, draw: disp.draw, price: st.price, sale: 0, gallons: 0 })
  }

  // --- Price pylon by the road ---
  const P = LY.pylon
  wall(P.c, P.a, 0.6, 0.6, 7.4, steel)
  const pylonTex = canvasTexture(256, 352, (ctx, w, h) => {
    ctx.fillStyle = '#1f5e35'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#f2b51c'
    ctx.fillRect(0, 128, w, 10)
    drop(ctx, w / 2, 58, 24, '#f2b51c')
    signText(ctx, 'LAST STOP', w / 2, 108, 30, { fill: '#ffffff', line: 0 })
    ctx.fillStyle = '#05080a'
    ctx.fillRect(16, 156, w - 32, 120)
    signText(ctx, `$${st.price.toFixed(2)}`, w / 2, 214, 66, { fill: '#ffd23a', line: 0 })
    signText(ctx, 'PER GALLON', w / 2, 312, 30, { fill: '#ffffff', line: 0, weight: 600 })
  })
  textures.push(pylonTex)
  block(g, 0.5, 4.4, 3.2, dark, P.c, P.a, 7.4)
  for (const s of [-1, 1]) signPlane(g, pylonTex, 3.0, 4.12, P.c, 9.6, P.a + s * (0.25 + INSET), s < 0 ? Math.PI : 0, { emissive: 0.35 })

  // --- Shop building ---
  const S = LY.shop
  const T = 0.3
  const depth = S.front - S.back
  const cMid = (S.front + S.back) / 2
  // Floor slab (a step up), tiled.
  const tiles = canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#f3ead6'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#b9b6ac'
    ctx.lineWidth = 3
    ctx.strokeRect(0, 0, w, h)
  })
  tiles.wrapS = tiles.wrapT = RepeatWrapping
  tiles.repeat.set(6, 8)
  textures.push(tiles)
  wall(cMid, 0, depth, S.half * 2, 0.15, mat('#ffffff', { map: tiles, roughness: 0.6 }))
  // Back and side walls.
  wall(S.back + T / 2, 0, T, S.half * 2, S.h, white, 0.15)
  for (const s of [-1, 1]) wall(cMid, s * (S.half - T / 2), depth, T, S.h, white, 0.15)
  // Front: low wall, glass, header, split round the door.
  const side = (S.half * 2 - S.door) / 2
  for (const s of [-1, 1]) {
    const a = s * (S.door / 2 + side / 2)
    wall(S.front - T / 2, a, T, side, 1.0, white, 0.15)
    block(g, 0.08, 3.2, side, glass, S.front - T / 2, a, 1.15)
    solid(S.front - T / 2, a, T, side, 3.2, 1.15)
    for (const k of [-0.5, 0, 0.5]) block(g, 0.2, 3.2, 0.14, dark, S.front - T / 2, a + k * (side - 0.2), 1.15)
  }
  wall(S.front - T / 2, 0, T, S.half * 2, S.h - 4.35, white, 4.35)
  block(g, 0.34, 0.16, S.half * 2, dark, S.front - T / 2, 0, 4.2) // door / window head
  for (const s of [-1, 1]) block(g, 0.34, 4.2, 0.18, dark, S.front - T / 2, s * S.door / 2, 0.15) // door frame
  block(g, 0.02, 0.012, S.door + 0.6, yellow, S.front + 0.6, 0, 0.03) // step edge
  block(g, 2.4, 0.02, S.door, mat('#e3a514', { roughness: 0.9 }), S.front - 1.4, 0, 0.15) // door mat
  // Roof, fascia, the brand tower over the door.
  block(g, depth + 0.6, 0.4, S.half * 2 + 0.6, white, cMid, 0, S.h + 0.15)
  block(g, 0.4, 0.6, S.half * 2 + 0.6, green, S.front + 0.1, 0, S.h + 0.25)
  block(g, 0.44, 0.18, S.half * 2 + 0.64, yellow, S.front + 0.1, 0, S.h + 0.1)
  block(g, 4, 3.0, 7, white, S.front - 2, 0, S.h + 0.15)
  block(g, 4.2, 0.5, 7.2, green, S.front - 2, 0, S.h + 3.1)
  block(g, 0.3, 3.5, 0.5, green, S.front, -3.6, S.h + 0.1)
  block(g, 0.3, 3.5, 0.5, green, S.front, 3.6, S.h + 0.1)
  const brandTex = canvasTexture(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#1f5e35'
    ctx.lineWidth = 14
    ctx.strokeRect(7, 7, w - 14, h - 14)
    drop(ctx, 96, 128, 44, '#f2b51c')
    ctx.fillStyle = '#ffffff'
    ctx.beginPath()
    ctx.arc(84, 120, 10, 0, Math.PI * 2)
    ctx.fill()
    signText(ctx, 'LAST STOP', 318, 96, 62, { fill: '#1f5e35', stroke: '#ffffff', line: 0 })
    signText(ctx, 'FUEL', 318, 170, 72, { fill: '#f2b51c', stroke: '#1f5e35', line: 10 })
  })
  textures.push(brandTex)
  signPlane(g, brandTex, 5.4, 2.7, S.front + INSET, S.h + 1.65, 0, Math.PI / 2, { emissive: 0.25 })
  // Lamps either side of the brand.
  for (const s of [-1, 1]) block(g, 0.5, 0.25, 0.9, light, S.front + 0.35, s * 5, S.h - 0.6)
  // Inside: ceiling light panels.
  for (const c of [S.front - 3, S.back + 4]) for (const a of [-5, 0, 5]) block(g, 1.4, 0.05, 2.6, light, c, a, S.h + 0.08)

  // --- Inside: coolers, snack shelf, deli case, jerry cans, counter, table ---
  const floor = 0.15
  const items = []
  const shelfMat = mat('#d6d6d0', { roughness: 0.6 })
  const greenTrim = mat('#2f8f47', { roughness: 0.6 })
  const cFront = S.back + T + 1.3 // coolers' front face
  // A cooler against the back wall at a, its label, 2 shelves of 4.
  const cooler = (a, id, text) => {
    const c = S.back + T + 0.65
    const body = mat('#f4f4f0', { roughness: 0.4 })
    solid(c, a, 1.3, 4, 2.7, floor)
    // Open-fronted case: back panel, two sides, top, a green plinth; glass across the front.
    block(g, 0.1, 2.2, 4, mat('#9aa0a6', { roughness: 0.5 }), c - 0.6, a, floor + 0.5)
    for (const s of [-1, 1]) block(g, 1.3, 2.7, 0.12, body, c, a + s * 1.94, floor)
    block(g, 1.34, 0.5, 4.04, greenTrim, c, a, floor)
    block(g, 1.34, 0.3, 4.04, greenTrim, c, a, floor + 2.7)
    block(g, 0.04, 2.1, 3.76, glass, c + 0.63, a, floor + 0.55)
    block(g, 0.9, 0.05, 3.4, light, c + 0.1, a, floor + 2.6)
    const lt = label(text)
    textures.push(lt)
    block(g, 0.12, 0.5, 1.6, green, c, a, floor + 3.0)
    signPlane(g, lt, 1.5, 0.42, c + 0.06 + INSET, floor + 3.25, a, Math.PI / 2, { emissive: 0.3 })
    for (const y of [0.95, 1.75]) {
      block(g, 1.0, 0.04, 3.6, shelfMat, c + 0.2, a, floor + y - 0.04)
      for (let k = 0; k < 4; k++) items.push(placeItem(id, cFront - 0.35, a - 1.35 + k * 0.9, floor + y))
    }
  }
  function placeItem(id, c, a, y) {
    const it = goods(id)
    it.position.set(c, y, a)
    it.rotation.y = Math.PI / 2 // labels toward the shop floor (+c)
    interior.add(it)
    return { id, group: it, price: SHOP_ITEMS[id].price, name: SHOP_ITEMS[id].name }
  }
  cooler(-6.4, 'water', 'WATER')
  cooler(-2.2, 'soda', 'ENERGY')
  // Deli case (sandwiches) on the back wall.
  {
    const c = S.back + T + 0.6
    const a = 2.6
    wall(c, a, 1.2, 4, 1.0, greenTrim, floor)
    block(g, 1.0, 0.04, 3.8, shelfMat, c + 0.05, a, floor + 1.0)
    block(g, 0.06, 0.6, 3.8, glass, c + 0.55, a, floor + 1.02)
    const lt = label('DELI')
    textures.push(lt)
    block(g, 0.1, 0.5, 1.6, green, S.back + T + 0.05, a, floor + 2.4)
    signPlane(g, lt, 1.5, 0.42, S.back + T + 0.1 + INSET, floor + 2.65, a, Math.PI / 2, { emissive: 0.3 })
    for (let k = 0; k < 4; k++) items.push(placeItem('sandwich', c + 0.05, a - 1.35 + k * 0.9, floor + 1.04))
  }
  // Snack shelf in the middle of the floor, facing the door: chips on top, chocolate below.
  {
    const c = S.back + 5.4
    const a = -2.2
    wall(c, a, 0.9, 6, 2.0, shelfMat, floor)
    block(g, 0.94, 0.35, 6.04, greenTrim, c, a, floor)
    const lt = label('SNACKS')
    textures.push(lt)
    signPlane(g, lt, 1.6, 0.45, c + 0.45 + INSET, floor + 2.35, a, Math.PI / 2, { emissive: 0.3 })
    block(g, 0.08, 0.6, 1.8, green, c, a, floor + 2.05)
    for (const [y, id] of [[1.42, 'chips'], [0.78, 'chocolate']]) {
      block(g, 0.5, 0.04, 6, shelfMat, c + 0.65, a, floor + y - 0.04)
      for (let k = 0; k < 5; k++) items.push(placeItem(id, c + 0.7, a - 2.4 + k * 1.2, floor + y))
    }
  }
  // Jerry cans on a low platform by the right-hand wall.
  {
    const a = S.half - T - 0.8
    const jc = S.back + 5.6
    wall(jc, a, 4.2, 1.4, 0.5, dark, floor)
    const lt = label('JERRY CANS', '#c8262c')
    textures.push(lt)
    signPlane(g, lt, 2.4, 0.6, jc, floor + 2.2, S.half - T - INSET, Math.PI, { emissive: 0.3 })
    for (let k = 0; k < 3; k++) {
      const it = placeItem('jerrycan', jc - 1.4 + k * 1.4, a, floor + 0.5)
      it.group.rotation.y = Math.PI // handles toward the shop floor (-a)
      items.push(it)
    }
  }
  // Counter with a till near the door, a table and two stools on the other side.
  const cc = S.front - 2.3
  wall(cc, 5.2, 1.2, 3.6, 1.1, greenTrim, floor)
  block(g, 1.4, 0.08, 3.8, wood, cc, 5.2, floor + 1.1)
  block(g, 0.6, 0.35, 0.5, dark, cc - 0.2, 6.2, floor + 1.18)
  wall(cc, -6.4, 1.0, 3.0, 1.05, wood, floor)
  for (const a of [-7.1, -5.7]) cyl(g, 0.3, 0.3, 0.7, mat('#2f6b2a', { roughness: 0.6 }), cc + 1.05, floor + 0.35, a, { seg: 12 })
  const poster = canvasTexture(256, 160, (ctx, w, h) => {
    ctx.fillStyle = '#e8892a'
    roundRect(ctx, 6, 6, w - 12, h - 12, 12)
    ctx.fill()
    signText(ctx, 'Fuel up.', w / 2, 46, 30, { fill: '#3a1d06', line: 0, weight: 600 })
    signText(ctx, 'Snack up.', w / 2, 82, 30, { fill: '#3a1d06', line: 0, weight: 600 })
    signText(ctx, 'Drive on.', w / 2, 118, 30, { fill: '#3a1d06', line: 0, weight: 600 })
  })
  textures.push(poster)
  signPlane(g, poster, 2.4, 1.5, S.back + 6.5, floor + 2.4, -S.half + T + INSET, 0, { emissive: 0.2 })

  // --- "Unlimited Fuel" pedestal by the door (Cash, never premium currency) ---
  const PD = LY.pedestal
  cyl(g, 1.5, 1.7, 0.35, dark, PD.c, 0.175, PD.a, { seg: 20 })
  solid(PD.c, PD.a, 3.0, 3.0, 0.9)
  for (const [r, y] of [[1.55, 0.36], [1.15, 0.62], [0.75, 0.88]]) cyl(g, r, r, 0.07, neon('#ffd23a', 2.4), PD.c, y, PD.a, { seg: 20 })
  cyl(g, 0.9, 1.1, 0.5, mat('#c9a227', { roughness: 0.35, metalness: 0.6 }), PD.c, 0.6, PD.a, { seg: 16 })
  const can = goods('jerrycan')
  can.scale.setScalar(3.2)
  can.position.set(PD.c, 0.9, PD.a)
  const gold = mat('#f2c230', { roughness: 0.25, metalness: 0.8 })
  can.traverse((o) => {
    if (o.isMesh) o.material = gold
  })
  live.add(can)
  const unlimitedTex = canvasTexture(512, 224, (ctx, w) => {
    signText(ctx, 'UNLIMITED FUEL', w / 2, 52, 62, { fill: '#ffd23a', stroke: '#2a1a00', line: 10 })
    signText(ctx, 'FOR THIS TRIP ONLY', w / 2, 112, 32, { fill: '#ffffff', stroke: '#16181d', line: 6 })
    ctx.fillStyle = '#2eb84a'
    roundRect(ctx, w / 2 - 92, 142, 184, 64, 14)
    ctx.fill()
    signText(ctx, `$${STATIONS.unlimited}`, w / 2, 176, 44, { fill: '#ffffff', stroke: '#14622a', line: 6 })
  })
  textures.push(unlimitedTex)
  signPlane(g, unlimitedTex, 4.4, 1.92, S.front + 0.02 + INSET, 3.1, 5.4, Math.PI / 2, { emissive: 0.4, transparent: true })
  const pedestal = new Object3D()
  pedestal.position.set(PD.c + 2.2, 1.2, PD.a)
  live.add(pedestal)
  const shopMid = new Object3D()
  shopMid.position.set(cMid, 1.5, 0)
  live.add(shopMid)

  // --- Assemble ---
  const baked = bake(g, true)
  baked.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true
  })
  const frame = new Group()
  frame.position.x = st.x
  frame.rotation.y = st.hd
  frame.add(baked, live, interior)
  const object = new Group()
  object.add(frame)
  const entry = { st, pumps, items, interior, pedestal, can, shopMid }
  liveStations.add(entry)
  return {
    object,
    depth: LY.half + 10,
    dispose() {
      liveStations.delete(entry)
      for (const c of colliders) world.removeCollider(c, false)
      colliders.length = 0
      baked.traverse((o) => {
        if (!o.isMesh) return
        o.geometry.dispose()
        if (textures.includes(o.material.map)) o.material.dispose()
      })
      for (const p of pumps) {
        p.screen.geometry.dispose()
        p.screen.material.dispose()
      }
      for (const t of textures) t.dispose()
    },
  }
}
