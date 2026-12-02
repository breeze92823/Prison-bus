import {
  BoxGeometry,
  CanvasTexture,
  CylinderGeometry,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  SRGBColorSpace,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { solidBox } from '../propkit.js'
import { fontReady } from '../propkit.js'

// Building kit for the lobby. Rules that keep every model free of z-fighting:
//  - No two faces are ever coplanar: trims, stripes and panels are always a
//    few cm proud of the surface they sit on (INSET), never flush.
//  - Flat decals (road paint, signs on walls) use polygonOffset on top of a
//    small physical gap, so they win the depth test at any distance.
//  - Geometry and materials are shared through caches; props are baked
//    (bake.js) into one mesh per material afterwards.
export const INSET = 0.04 // m a detail stands proud of its surface

const mats = new Map()
// Cached MeshStandardMaterial by colour + options (shared = bake-friendly).
export function mat(color, opts = {}) {
  let key = String(color)
  for (const k of Object.keys(opts)) key += `|${k}=${opts[k]?.uuid ?? opts[k]}`
  let m = mats.get(key)
  if (!m) {
    m = new MeshStandardMaterial({ color, roughness: 0.75, metalness: 0, ...opts })
    mats.set(key, m)
  }
  return m
}

const boxes = new Map()
export function boxGeo(w, h, d) {
  const key = `${w}|${h}|${d}`
  let g = boxes.get(key)
  if (!g) boxes.set(key, (g = new BoxGeometry(w, h, d)))
  return g
}
const rboxes = new Map()
export function roundGeo(w, h, d, r = 0.08) {
  const key = `${w}|${h}|${d}|${r}`
  let g = rboxes.get(key)
  if (!g) rboxes.set(key, (g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2, h / 2, d / 2))))
  return g
}
const cyls = new Map()
export function cylGeo(rt, rb, h, seg = 12) {
  const key = `${rt}|${rb}|${h}|${seg}`
  let g = cyls.get(key)
  if (!g) cyls.set(key, (g = new CylinderGeometry(rt, rb, h, seg)))
  return g
}

// A box placed by its centre. Returns the mesh.
export function box(parent, w, h, d, material, x, y, z, { rx = 0, ry = 0, rz = 0, round = 0 } = {}) {
  const m = new Mesh(round ? roundGeo(w, h, d, round) : boxGeo(w, h, d), material)
  m.position.set(x, y, z)
  m.rotation.set(rx, ry, rz)
  m.castShadow = true
  m.receiveShadow = true
  parent.add(m)
  return m
}
// A box standing on y=0 by its footprint centre.
export const block = (parent, w, h, d, material, x, z, y0 = 0, o) => box(parent, w, h, d, material, x, y0 + h / 2, z, o)

export function cyl(parent, rt, rb, h, material, x, y, z, { rx = 0, ry = 0, rz = 0, seg = 12 } = {}) {
  const m = new Mesh(cylGeo(rt, rb, h, seg), material)
  m.position.set(x, y, z)
  m.rotation.set(rx, ry, rz)
  m.castShadow = true
  m.receiveShadow = true
  parent.add(m)
  return m
}

// Solid footprint (collider) for a box in world space, from a local box in a group at (gx, gz, yaw).
export function solidLocal(gx, gz, yaw, w, h, d, lx, lz, y0 = 0) {
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  return solidBox(w / 2, h / 2, d / 2, gx + lx * c + lz * s, y0 + h / 2, gz - lx * s + lz * c, yaw)
}

// --- Canvas textures ---------------------------------------------------------------
// Paints a canvas once now and once more after Fredoka has loaded.
export function canvasTexture(w, h, paint) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const tex = new CanvasTexture(c)
  tex.colorSpace = SRGBColorSpace
  tex.anisotropy = 4
  const draw = () => {
    const ctx = c.getContext('2d')
    ctx.clearRect(0, 0, w, h)
    paint(ctx, w, h)
    tex.needsUpdate = true
  }
  draw()
  fontReady.then(draw)
  tex.userData.redraw = draw
  return tex
}

export const FONT = (px, weight = 700) => `${weight} ${px}px Fredoka, "Arial Black", sans-serif`

// Outlined chunky text, the house sign style.
export function signText(ctx, text, x, y, px, { fill = '#ffffff', stroke = '#16181d', line = px * 0.16, align = 'center', weight = 700, maxWidth } = {}) {
  ctx.font = FONT(px, weight)
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  ctx.lineJoin = 'round'
  if (line > 0) {
    ctx.lineWidth = line
    ctx.strokeStyle = stroke
    ctx.strokeText(text, x, y, maxWidth)
  }
  ctx.fillStyle = fill
  ctx.fillText(text, x, y, maxWidth)
}

export function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

// A flat sign face: a plane carrying a canvas texture, pushed `INSET` in front of
// its backing and polygon-offset so it can never shimmer against it.
export function signPlane(parent, tex, w, h, x, y, z, ry = 0, { emissive = 0.25, transparent = false } = {}) {
  const m = new MeshStandardMaterial({
    map: tex,
    emissiveMap: tex,
    emissive: 0xffffff,
    emissiveIntensity: emissive,
    roughness: 0.6,
    transparent,
    alphaTest: transparent ? 0.02 : 0,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  })
  const p = new Mesh(new PlaneGeometry(w, h), m)
  p.position.set(x, y, z)
  p.rotation.y = ry
  p.receiveShadow = true
  parent.add(p)
  return p
}

// Hazard stripes texture (yellow/black diagonals).
let hazardTex = null
export function hazardTexture() {
  if (hazardTex) return hazardTex
  hazardTex = canvasTexture(256, 64, (ctx, w, h) => {
    ctx.fillStyle = '#f2c21b'
    ctx.fillRect(0, 0, w, h)
    ctx.fillStyle = '#17181c'
    for (let x = -h; x < w + h; x += 64) {
      ctx.beginPath()
      ctx.moveTo(x, h)
      ctx.lineTo(x + 32, h)
      ctx.lineTo(x + 32 + h, 0)
      ctx.lineTo(x + h, 0)
      ctx.fill()
    }
  })
  return hazardTex
}
export function hazardMat() {
  return mat('#ffffff', { map: hazardTexture(), roughness: 0.6 })
}

// Corrugated metal siding: vertical ribs (colour comes from the material tint).
let ribTex = null
export function ribTexture() {
  if (ribTex) return ribTex
  ribTex = canvasTexture(128, 16, (ctx, w, h) => {
    for (let x = 0; x < w; x++) {
      const k = 0.78 + 0.22 * Math.cos((x / w) * Math.PI * 2 * 8)
      const v = Math.round(255 * k)
      ctx.fillStyle = `rgb(${v},${v},${v})`
      ctx.fillRect(x, 0, 1, h)
    }
  })
  ribTex.wrapS = ribTex.wrapT = 1000 // RepeatWrapping
  return ribTex
}
