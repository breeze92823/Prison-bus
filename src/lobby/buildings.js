import { AdditiveBlending, ConeGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, RepeatWrapping, TorusGeometry } from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { bake } from '../bake.js'
import { neon, solidBox } from '../propkit.js'
import { mulberry32 } from '../textures.js'
import { block, box, canvasTexture, cyl, hazardMat, INSET, mat, ribTexture, roundRect, signPlane, signText, solidLocal } from './kit.js'

// The lobby buildings: armory, classes office, bus garage, guard towers and the
// prison wall with its gate. Each is modelled in a local frame (front = +Z),
// baked to one mesh per material, then placed with a yaw; colliders follow.

function place(scene, group, x, z, yaw) {
  const baked = bake(group, true)
  baked.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true
  })
  baked.position.set(x, 0, z)
  baked.rotation.y = yaw
  scene.add(baked)
  return baked
}

// --- Shared textures ------------------------------------------------------------------
function ribbed(color, repeatX) {
  const t = ribTexture().clone()
  t.wrapS = t.wrapT = RepeatWrapping
  t.repeat.set(repeatX, 1)
  t.needsUpdate = true
  return mat(color, { map: t, roughness: 0.55, metalness: 0.35 })
}

let brickCanvasTex = null
function brickMat(repeatX, repeatY) {
  if (!brickCanvasTex) {
    brickCanvasTex = canvasTexture(256, 256, (ctx, w, h) => {
      const rand = mulberry32(3)
      ctx.fillStyle = '#5b4a48'
      ctx.fillRect(0, 0, w, h)
      const bw = 64
      const bh = 24
      for (let r = 0; r < h / bh; r++) {
        for (let c = -1; c < w / bw + 1; c++) {
          const x = c * bw + (r % 2 ? bw / 2 : 0)
          const k = 0.85 + rand() * 0.3
          ctx.fillStyle = `rgb(${132 * k},${82 * k},${70 * k})`
          ctx.fillRect(x + 2, r * bh + 2, bw - 4, bh - 4)
        }
      }
    })
  }
  const t = brickCanvasTex.clone()
  t.wrapS = t.wrapT = RepeatWrapping
  t.repeat.set(repeatX, repeatY)
  t.needsUpdate = true
  return new MeshStandardMaterial({ map: t, roughness: 0.9 })
}

// A sign board: dark board, frame and canvas face. Returns nothing (all in `g`).
function signBoard(g, w, h, x, y, z, paint, { board = '#20242c', frame = '#c9ced6', tilt = 0, ry = 0 } = {}) {
  const holder = new Group()
  holder.position.set(x, y, z)
  holder.rotation.set(tilt, ry, 0)
  box(holder, w + 0.3, h + 0.3, 0.3, mat(frame, { metalness: 0.5, roughness: 0.4 }), 0, 0, 0)
  box(holder, w, h, 0.3 + INSET * 2, mat(board), 0, 0, 0)
  signPlane(holder, canvasTexture(Math.round(w * 64), Math.round(h * 64), paint), w - 0.1, h - 0.1, 0, 0, 0.15 + INSET * 2)
  g.add(holder)
}

// --- Armory -------------------------------------------------------------------------
function armory(scene, x, z, yaw) {
  const g = new Group()
  const W = 22
  const D = 10
  const H = 6
  const navy = ribbed('#24427e', W / 2)
  const navyDark = mat('#172a52', { roughness: 0.6 })
  const concrete = mat('#9a9ea4', { roughness: 0.95 })
  const white = mat('#e8ecf0', { roughness: 0.5 })
  const dark = mat('#14161b', { roughness: 0.8 })

  block(g, W + 0.8, 0.3, D + 0.8, concrete, 0, 0) // plinth
  block(g, W, H, D, navy, 0, 0, 0.3)
  box(g, W + 1.2, 0.35, D + 1.6, navyDark, 0, H + 0.48, 0.3) // roof overhang
  box(g, W + 0.06, 0.25, D + 0.06, white, 0, 0.6, 0) // base trim band (proud on all sides)
  // Service windows: dark recess, counter, back panel with weapons on hooks.
  for (const wx of [-5.5, 5.5]) {
    box(g, 6, 2.8, 0.2, dark, wx, 3.3, D / 2 + 0.02)
    box(g, 6.4, 0.25, 1.0, white, wx, 1.8, D / 2 + 0.4) // counter
    box(g, 6.2, 0.2, 0.3, white, wx, 4.8, D / 2 + 0.1) // header
  }
  const wallTex = canvasTexture(384, 176, (ctx, w, h) => {
    ctx.fillStyle = '#e9edf1'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#c3c9d1'
    for (let i = 1; i < 6; i++) ctx.strokeRect(i * 64 - 0.5, 0, 0, h)
    // Rifle silhouettes on hooks.
    const gun = (gx, gy, s, color) => {
      ctx.fillStyle = color
      ctx.fillRect(gx, gy, 120 * s, 12 * s)
      ctx.fillRect(gx + 18 * s, gy + 10 * s, 14 * s, 22 * s)
      ctx.fillRect(gx + 70 * s, gy + 10 * s, 10 * s, 18 * s)
      ctx.fillRect(gx - 26 * s, gy + 2 * s, 30 * s, 16 * s)
    }
    gun(60, 30, 1, '#3b2f28')
    gun(220, 30, 1, '#2b2f36')
    gun(60, 100, 0.9, '#4a5a2a')
    gun(220, 100, 0.9, '#c98a1a')
  })
  signPlane(g, wallTex, 5.6, 2.5, -5.5, 3.3, D / 2 + 0.13, 0, { emissive: 0.35 })
  const crates = canvasTexture(384, 176, (ctx, w, h) => {
    ctx.fillStyle = '#0d1420'
    ctx.fillRect(0, 0, w, h)
    roundRect(ctx, 16, 16, w - 32, h - 32, 18)
    ctx.fillStyle = '#e8f2ff'
    ctx.fill()
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = ['#2bd46b', '#2b8bff', '#ff4fd8', '#ffb02b'][i]
      ctx.fillRect(40 + i * 80, 52, 56, 20)
      ctx.fillRect(50 + i * 80, 72, 10, 16)
    }
    signText(ctx, 'SKIN CRATES', w / 2, h - 44, 34, { fill: '#0d1420', line: 0 })
  })
  signPlane(g, crates, 5.6, 2.5, 5.5, 3.3, D / 2 + 0.13, 0, { emissive: 0.5 })

  // Roof sign: shield logo + ARMORY in a stencil-like serif.
  signBoard(g, 12, 2.4, -3, H + 2.0, D / 2 - 0.6, (ctx, w, h) => {
    ctx.fillStyle = '#1c2a4a'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#dfe5ee'
    ctx.lineWidth = 8
    ctx.beginPath()
    const sx = 90
    ctx.moveTo(sx - 50, 30)
    ctx.lineTo(sx + 50, 30)
    ctx.lineTo(sx + 50, 90)
    ctx.quadraticCurveTo(sx + 40, 130, sx, 145)
    ctx.quadraticCurveTo(sx - 40, 130, sx - 50, 90)
    ctx.closePath()
    ctx.stroke()
    signText(ctx, 'ARMORY', w / 2 + 50, h / 2 + 4, 108, { fill: '#e6ecf4', stroke: '#0e1424', line: 10 })
  }, { tilt: -0.08 })
  // Posts holding the roof sign.
  for (const px of [-8, 2]) box(g, 0.2, 1.6, 0.2, mat('#5a606a', { metalness: 0.6 }), px, H + 0.9, D / 2 - 0.8)

  // Crates and ammo boxes beside the door.
  const crateTex = canvasTexture(128, 128, (ctx, w, h) => {
    ctx.fillStyle = '#8a6a3e'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#5a4022'
    ctx.lineWidth = 10
    ctx.strokeRect(5, 5, w - 10, h - 10)
    ctx.beginPath()
    ctx.moveTo(10, 10)
    ctx.lineTo(w - 10, h - 10)
    ctx.stroke()
  })
  const crate = mat('#ffffff', { map: crateTex, roughness: 0.85 })
  const ammo = mat('#3f5a2c', { roughness: 0.7 })
  block(g, 1.4, 1.4, 1.4, crate, W / 2 + 1.2, D / 2 - 1)
  block(g, 1.4, 1.4, 1.4, crate, W / 2 + 1.3, D / 2 - 2.5, 0, { ry: 0.2 })
  block(g, 1.2, 1.2, 1.2, crate, W / 2 + 1.25, D / 2 - 1.8, 1.4, { ry: -0.15 })
  block(g, 1.8, 0.7, 1.0, ammo, W / 2 + 1.4, D / 2 + 1.2)
  block(g, 1.6, 0.6, 0.9, ammo, W / 2 + 1.4, D / 2 + 1.2, 0.7, { ry: 0.1 })

  place(scene, g, x, z, yaw)
  solidLocal(x, z, yaw, W + 0.8, H + 1, D + 0.8, 0, 0)
  solidLocal(x, z, yaw, 1.6, 2.8, 4.5, W / 2 + 1.3, D / 2 - 1.2)
  solidLocal(x, z, yaw, 6.6, 1.9, 1.2, -5.5, D / 2 + 0.45)
  solidLocal(x, z, yaw, 6.6, 1.9, 1.2, 5.5, D / 2 + 0.45)
}

// --- Classes office ---------------------------------------------------------------------
function classesOffice(scene, x, z, yaw) {
  const g = new Group()
  const W = 15
  const D = 9
  const H = 5.4
  const wall = mat('#b7bcc4', { roughness: 0.85 })
  const navy = mat('#1d3a86', { roughness: 0.6 })
  const darkNavy = mat('#13245a', { roughness: 0.6 })
  const dark = mat('#16181d', { roughness: 0.8 })
  const concrete = mat('#cfd3d8', { roughness: 0.95 })
  const glass = mat('#7fb5d6', { roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.55 })

  block(g, W + 2, 0.18, D + 3.5, concrete, 0, 0.9) // front pad / sidewalk
  block(g, W, H, D, wall, 0, 0, 0.18)
  box(g, W + 0.06, 1.4, D + 0.06, navy, 0, 0.9, 0) // navy lower band, proud all round
  box(g, W + 0.5, 1.5, D + 0.5, navy, 0, H + 0.2, 0) // fascia
  box(g, W + 0.8, 0.25, D + 0.8, darkNavy, 0, H + 1.05, 0) // roof cap

  // Fascia sign: star badge + CLASSES (yellow).
  signPlane(
    g,
    canvasTexture(960, 96, (ctx, w, h) => {
      ctx.fillStyle = '#1d3a86'
      ctx.fillRect(0, 0, w, h)
      // Star badge.
      const cx = 170
      const cy = h / 2
      ctx.fillStyle = '#f2c21b'
      ctx.beginPath()
      ctx.moveTo(cx - 34, cy - 38)
      ctx.lineTo(cx + 34, cy - 38)
      ctx.lineTo(cx + 34, cy + 6)
      ctx.quadraticCurveTo(cx + 26, cy + 32, cx, cy + 44)
      ctx.quadraticCurveTo(cx - 26, cy + 32, cx - 34, cy + 6)
      ctx.closePath()
      ctx.fill()
      ctx.fillStyle = '#1d3a86'
      ctx.beginPath()
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5
        const r = i % 2 ? 10 : 24
        ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r)
      }
      ctx.fill()
      signText(ctx, 'CLASSES', w / 2 + 60, h / 2 + 3, 84, { fill: '#f2c21b', stroke: '#0c1840', line: 10 })
    }),
    W,
    1.5,
    0,
    H + 0.2,
    D / 2 + 0.25 + INSET,
  )
  // Doorway with canopy.
  box(g, 2.6, 3.4, 0.2, dark, -3, 1.88, D / 2 + 0.02)
  box(g, 2.0, 3.0, 0.1, mat('#cfe6f2', { roughness: 0.3 }), -3, 1.68, D / 2 + 0.06) // inside glimpse
  box(g, 3.6, 0.3, 1.6, dark, -3, 3.85, D / 2 + 0.8)
  // Big window.
  box(g, 5.4, 2.6, 0.2, dark, 3.2, 2.6, D / 2 + 0.02)
  box(g, 5.0, 2.2, 0.08, glass, 3.2, 2.6, D / 2 + 0.14)
  box(g, 5.6, 0.15, 0.5, concrete, 3.2, 1.2, D / 2 + 0.25) // sill
  // Notice board.
  box(g, 2.2, 1.6, 0.12, mat('#6e4a2c'), 6.4, 2.8, D / 2 + 0.08)
  signPlane(
    g,
    canvasTexture(128, 96, (ctx, w, h) => {
      ctx.fillStyle = '#8b6440'
      ctx.fillRect(0, 0, w, h)
      for (const [px, py] of [[12, 10], [52, 22], [88, 8], [30, 52]]) {
        ctx.fillStyle = '#f4f1e8'
        ctx.fillRect(px, py, 30, 36)
        ctx.fillStyle = '#9a1f1f'
        ctx.fillRect(px + 6, py + 6, 18, 10)
        ctx.fillStyle = '#555'
        for (let l = 0; l < 3; l++) ctx.fillRect(px + 4, py + 20 + l * 5, 22, 2)
      }
    }),
    2.0,
    1.4,
    6.4,
    2.8,
    D / 2 + 0.15,
  )
  // Bench + planter.
  box(g, 3.2, 0.15, 0.8, navy, 3.2, 0.75, D / 2 + 1.4)
  box(g, 3.2, 0.7, 0.12, navy, 3.2, 1.15, D / 2 + 1.05)
  for (const bx of [1.8, 4.6]) block(g, 0.12, 0.68, 0.7, dark, bx, D / 2 + 1.4, 0.18 - 0.1)
  block(g, 1.0, 0.9, 1.0, mat('#e7e9ec'), -5.6, D / 2 + 1.3, 0.18)
  const leaf = mat('#2f7a3a', { roughness: 0.8 })
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2
    box(g, 0.14, 1.5, 0.5, leaf, -5.6 + Math.cos(a) * 0.2, 1.8, D / 2 + 1.3 + Math.sin(a) * 0.2, { rx: Math.sin(a) * 0.45, rz: -Math.cos(a) * 0.45, ry: a })
  }

  place(scene, g, x, z, yaw)
  solidLocal(x, z, yaw, W + 0.8, H + 1.2, D + 0.8, 0, 0)
  solidLocal(x, z, yaw, 3.3, 1.4, 1.0, 3.2, D / 2 + 1.3)
  solidLocal(x, z, yaw, 1.1, 2.2, 1.1, -5.6, D / 2 + 1.3)
}

// --- Bus garage -----------------------------------------------------------------------
// k scales the whole building (1 = sized for a real-size bus).
function busGarage(scene, x, z, yaw, k = 1) {
  const g = new Group()
  const W = 22
  const D = 13
  const H = 8
  const bayW = 12
  const bayH = 6
  const sideW = (W - bayW) / 2
  const metal = ribbed('#9aa3a8', 10)
  const green = ribbed('#8fb3a2', 6)
  const trim = mat('#6f777f', { roughness: 0.5, metalness: 0.5 })
  const floor = mat('#4a4d52', { roughness: 0.9 })
  const dark = mat('#2a2d33', { roughness: 0.8 })

  block(g, W, H, 0.4, metal, 0, -D / 2 + 0.2) // back wall
  for (const s of [-1, 1]) block(g, 0.4, H, D, metal, s * (W / 2 - 0.2), 0) // side walls
  for (const s of [-1, 1]) block(g, sideW, H, 0.4, green, s * (bayW / 2 + sideW / 2), D / 2 - 0.2) // front wall either side of the bay
  box(g, bayW, H - bayH, 0.4, green, 0, bayH + (H - bayH) / 2, D / 2 - 0.2) // over the bay
  box(g, W + 1, 0.35, D + 1, trim, 0, H + 0.17, 0) // roof
  box(g, W - 0.9, 0.03, D - 0.9, floor, 0, 0.015, 0) // inner floor (a thin slab above the asphalt)
  // Bay frame posts with hazard wraps.
  for (const s of [-1, 1]) {
    box(g, 0.6, bayH, 0.6, trim, s * (bayW / 2 - 0.3), bayH / 2, D / 2 + 0.1)
    box(g, 0.7, 1.8, 0.7, hazardMat(), s * (bayW / 2 - 0.3), 0.9, D / 2 + 0.1)
  }
  box(g, bayW, 0.5, 0.7, trim, 0, bayH + 0.25, D / 2 + 0.1)
  // Interior: lift ramp, tool chest, workbench + monitor, tyre stack, ceiling lights.
  for (const s of [-1, 1]) box(g, 0.8, 0.4, 7, mat('#c9a227', { metalness: 0.5, roughness: 0.4 }), s * 1.4, 0.2, -0.5)
  block(g, 1.6, 1.3, 0.7, mat('#c8282c', { roughness: 0.4, metalness: 0.4 }), -bayW / 2 + 1.6, -D / 2 + 1.0)
  for (let i = 0; i < 4; i++) box(g, 1.5, 0.04, 0.05, mat('#e5e5e5', { metalness: 0.8 }), -bayW / 2 + 1.6, 0.3 + i * 0.28, -D / 2 + 1.37)
  block(g, 3.6, 1.0, 1.0, mat('#7a8a9a', { metalness: 0.4 }), 2.5, -D / 2 + 1.0)
  box(g, 0.9, 0.6, 0.08, dark, 2.5, 1.5, -D / 2 + 0.9)
  const tyre = mat('#17181b', { roughness: 0.95 })
  for (let i = 0; i < 4; i++) cyl(g, 0.55, 0.55, 0.38, tyre, bayW / 2 + 2.2, 0.2 + i * 0.4, -D / 2 + 2.5, { seg: 16 })
  const lamp = neon('#fff3cf', 2.2)
  for (const lx of [-3, 3]) box(g, 3, 0.1, 0.3, lamp, lx, H - 0.5, 0)

  // Sign: bus icon + BUS GARAGE + subtitle, with spot lamps on top.
  signBoard(
    g,
    13,
    2.6,
    -1,
    H + 1.8,
    D / 2 - 0.2,
    (ctx, w, h) => {
      ctx.fillStyle = '#23262d'
      ctx.fillRect(0, 0, w, h)
      // Bus outline icon.
      ctx.strokeStyle = '#ffffff'
      ctx.lineWidth = 9
      roundRect(ctx, 34, 40, 150, 76, 16)
      ctx.stroke()
      ctx.fillStyle = '#ffffff'
      for (let i = 0; i < 3; i++) ctx.fillRect(52 + i * 42, 54, 30, 24)
      ctx.beginPath()
      ctx.arc(70, 122, 14, 0, Math.PI * 2)
      ctx.arc(150, 122, 14, 0, Math.PI * 2)
      ctx.fill()
      signText(ctx, 'BUS GARAGE', w / 2 + 70, 66, 92, { fill: '#ffffff', stroke: '#0c0d10', line: 10 })
      ctx.fillStyle = '#d2551c'
      ctx.fillRect(230, 120, w - 270, 10)
      signText(ctx, 'SKIN & CUSTOMIZATION', w / 2 + 70, 126, 30, { fill: '#e8e8e8', stroke: '#23262d', line: 8 })
    },
    { board: '#23262d' },
  )
  for (const lx of [-6, 4]) {
    box(g, 0.6, 0.25, 0.4, neon('#fff1a8', 2.5), lx, H + 3.4, D / 2 + 0.1)
  }
  // "BUS SKINS" screen with colour swatches beside the bay.
  signPlane(
    g,
    canvasTexture(256, 160, (ctx, w, h) => {
      ctx.fillStyle = '#16181d'
      ctx.fillRect(0, 0, w, h)
      signText(ctx, 'BUS SKINS', w / 2, 34, 36, { line: 0 })
      ;['#2457c5', '#c9232a', '#f2ac18', '#f2f4f7'].forEach((c, i) => {
        ctx.fillStyle = c
        ctx.fillRect(28 + i * 52, 80, 42, 50)
      })
    }),
    2.6,
    1.6,
    0,
    bayH + 1.2,
    D / 2 + 0.06,
    0,
    { emissive: 0.6 },
  )

  const outer = new Group()
  g.scale.setScalar(k)
  outer.add(g)
  place(scene, outer, x, z, yaw)
  const C = (w, h, d, lx, lz) => solidLocal(x, z, yaw, w * k, h * k, d * k, lx * k, lz * k)
  C(W, H, 0.4, 0, -D / 2 + 0.2)
  for (const s of [-1, 1]) {
    C(0.4, H, D, s * (W / 2 - 0.2), 0)
    C(sideW, H, 0.6, s * (bayW / 2 + sideW / 2), D / 2 - 0.1)
  }
  C(1.7, 1.3, 0.8, -bayW / 2 + 1.6, -D / 2 + 1.0)
  C(3.7, 1.0, 1.1, 2.5, -D / 2 + 1.0)
  C(1.2, 1.8, 1.2, bayW / 2 + 2.2, -D / 2 + 2.5)
}

// --- Guard tower --------------------------------------------------------------------
// Returns { lamp: Group } whose rotation.y sweeps the searchlight, and its light cone.
const coneMat = new MeshBasicMaterial({ color: '#fff3c0', transparent: true, opacity: 0.08, blending: AdditiveBlending, depthWrite: false, side: DoubleSide, fog: true })
function guardTower(scene, x, z, h = 11) {
  const g = new Group()
  const concrete = mat('#c9c5bd', { roughness: 0.95 })
  const frame = mat('#3d4148', { roughness: 0.6, metalness: 0.5 })
  const roof = mat('#9b2f2a', { roughness: 0.7 })
  const glass = mat('#6fc3e8', { roughness: 0.05, metalness: 0.2, transparent: true, opacity: 0.5 })
  block(g, 2.4, h, 2.4, concrete, 0, 0)
  box(g, 2.5, 0.2, 2.5, frame, 0, h * 0.33, 0)
  box(g, 2.5, 0.2, 2.5, frame, 0, h * 0.66, 0)
  // Ladder up one face.
  for (const lx of [-0.35, 0.35]) box(g, 0.08, h, 0.08, frame, lx, h / 2, 1.3)
  for (let y = 0.5; y < h; y += 0.45) box(g, 0.7, 0.05, 0.05, frame, 0, y, 1.3)
  // Cabin: floor, balcony rail, glass, roof.
  box(g, 4.6, 0.35, 4.6, frame, 0, h + 0.17, 0)
  box(g, 3.4, 0.2, 3.4, concrete, 0, h + 0.45, 0)
  for (const s of [-1, 1]) {
    box(g, 4.4, 0.08, 0.08, frame, 0, h + 1.2, s * 2.2)
    box(g, 0.08, 0.08, 4.4, frame, s * 2.2, h + 1.2, 0)
  }
  for (const [cx, cz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) box(g, 0.15, 2.6, 0.15, frame, cx, h + 1.65, cz)
  box(g, 3.1, 1.6, 3.1, glass, 0, h + 1.9, 0)
  box(g, 3.4, 0.9, 3.4, concrete, 0, h + 0.85, 0)
  const cap = new Mesh(new ConeGeometry(3.2, 1.4, 4), roof)
  cap.rotation.y = Math.PI / 4
  cap.position.y = h + 3.7
  g.add(cap)
  box(g, 3.5, 0.15, 3.5, frame, 0, h + 3.0, 0)
  const baked = place(scene, g, x, z, 0)

  // Searchlight (not baked: it turns). A light housing + a faint additive beam cone.
  const lamp = new Group()
  lamp.position.set(x, h + 4.6, z)
  cyl(lamp, 0.12, 0.12, 0.6, frame, 0, -0.3, 0)
  const head = new Group()
  cyl(head, 0.35, 0.45, 0.7, frame, 0, 0, 0, { rx: Math.PI / 2 })
  cyl(head, 0.33, 0.33, 0.05, neon('#fff6d0', 3), 0, 0, 0.36, { rx: Math.PI / 2 })
  head.rotation.x = 0.35
  lamp.add(head)
  const beamGeo = new ConeGeometry(4.5, 26, 20, 1, true)
  beamGeo.translate(0, -13, 0)
  beamGeo.rotateX(-Math.PI / 2)
  const beam = new Mesh(beamGeo, coneMat)
  beam.renderOrder = 5
  head.add(beam)
  scene.add(lamp)
  solidBox(1.2, h / 2, 1.2, x, h / 2, z)
  return { lamp, beam, baked }
}

// --- Prison wall, gate, booth, barriers ------------------------------------------------------
function prison(scene, z) {
  const g = new Group()
  const wallH = 7
  const gateHalf = 9
  const concrete = mat('#bdb8ae', { roughness: 0.95 })
  const steel = mat('#4a4f57', { roughness: 0.5, metalness: 0.6 })
  const frameMat = mat('#d9d3bf', { roughness: 0.7 })
  const pilasterMat = brickMat(0.5, 2)
  const wallMat = brickMat((66 - gateHalf + 6) / 4, 2)
  for (const s of [-1, 1]) {
    const len = 66 - gateHalf + 6
    const cx = s * (gateHalf + len / 2)
    box(g, len, wallH, 1.4, wallMat, cx, wallH / 2, z)
    box(g, len + 0.3, 0.4, 1.8, concrete, cx, wallH + 0.2, z) // coping
    for (let i = 0; i < len / 8; i++) block(g, 1.6, wallH + 0.6, 1.9, pilasterMat, s * (gateHalf + 4 + i * 8), z) // pilasters
  }
  // Gate opening: recessed steel doors with bars, frame, sign.
  box(g, gateHalf * 2, wallH - 1, 0.5, steel, 0, (wallH - 1) / 2, z + 1.4)
  for (let i = -8; i <= 8; i++) box(g, 0.12, wallH - 1.2, 0.12, mat('#2b2f35', { metalness: 0.7 }), i, (wallH - 1) / 2, z + 1.1)
  // The gate frame: two thick posts and a beam with braces, cream coloured.
  for (const s of [-1, 1]) {
    block(g, 1.2, wallH + 1, 2.4, frameMat, s * (gateHalf - 0.2), z - 0.6)
    box(g, 0.3, 4, 0.3, frameMat, s * (gateHalf - 2), wallH - 1.6, z - 1.4, { rz: s * 0.55 })
  }
  box(g, gateHalf * 2 + 1.2, 1.0, 2.4, frameMat, 0, wallH + 0.5, z - 0.6)
  signBoard(g, 8, 2.6, 0, wallH + 2.6, z - 1.0, (ctx, w, h) => {
    ctx.fillStyle = '#f1efe6'
    ctx.fillRect(0, 0, w, h)
    signText(ctx, 'IRONHOLD', w / 2, h * 0.32, 66, { fill: '#2b2d33', line: 0 })
    signText(ctx, 'PENITENTIARY', w / 2, h * 0.72, 52, { fill: '#2b2d33', line: 0 })
  }, { board: '#f1efe6', frame: '#5d6066', ry: Math.PI }) // faces the yard (-Z)
  for (const s of [-1, 1]) box(g, 0.18, 1.4, 0.18, steel, s * 3, wallH + 1.3, z - 1.0)

  // Guard booth in the middle of the approach.
  const bz = z - 8
  block(g, 3.6, 0.3, 4.6, concrete, 0, bz)
  block(g, 3.0, 2.6, 4.0, mat('#e5e7ea'), 0, bz, 0.3)
  box(g, 3.06, 1.2, 3.6, mat('#7fc3e6', { roughness: 0.05, transparent: true, opacity: 0.6 }), 0, 2.0, bz)
  box(g, 3.5, 0.3, 4.5, mat('#2c3038'), 0, 3.05, bz)
  // Barrier arms (red/white) either side of the booth, and their posts.
  const stripes = canvasTexture(256, 16, (ctx, w, h) => {
    for (let i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? '#ffffff' : '#d9262b'
      ctx.fillRect((i * w) / 8, 0, w / 8, h)
    }
  })
  const armMat = mat('#ffffff', { map: stripes, roughness: 0.5 })
  for (const s of [-1, 1]) {
    block(g, 0.7, 1.3, 0.7, mat('#2c3038'), s * 2.4, bz - 0.5)
    box(g, 7.5, 0.14, 0.14, armMat, s * (2.4 + 3.75), 1.1, bz - 0.5)
  }
  // Jersey barriers, razor-wire coils, cones.
  const jersey = mat('#d6d2c8', { roughness: 0.95 })
  for (const [jx, jz, r] of [[-14, z - 6, 0.2], [-19, z - 7, -0.1], [14, z - 6, -0.2], [20, z - 7, 0.15]]) {
    block(g, 3.4, 0.4, 0.9, jersey, jx, jz, 0, { ry: r })
    block(g, 3.4, 0.6, 0.45, jersey, jx, jz, 0.4, { ry: r })
  }
  const coneMatO = mat('#ff6a1a', { roughness: 0.5 })
  const coneWhite = mat('#f4f4f4')
  const coneGeo = new ConeGeometry(0.3, 0.9, 12)
  const bandGeo = new CylinderGeometry(0.19, 0.23, 0.16, 12)
  for (const [cx, cz] of [[-5, z - 12], [-2, z - 13], [2, z - 13], [5, z - 12], [-10, z - 10], [10, z - 10], [-24, z - 9], [24, z - 9]]) {
    const c = new Mesh(coneGeo, coneMatO)
    c.position.set(cx, 0.55, cz)
    g.add(c)
    const band = new Mesh(bandGeo, coneWhite)
    band.position.set(cx, 0.6, cz)
    g.add(band)
    box(g, 0.7, 0.1, 0.7, coneMatO, cx, 0.05, cz)
  }
  place(scene, g, 0, 0, 0)

  // Razor coils along the top of the wall (instanced torus chain merged into one mesh).
  const coils = []
  const ring = new TorusGeometry(0.45, 0.03, 4, 14)
  for (let i = -64; i <= 64; i += 0.5) {
    if (Math.abs(i) < gateHalf + 1) continue
    const c = ring.clone()
    c.rotateY(Math.PI / 2 + 0.25)
    c.translate(i, wallH + 0.85, z)
    coils.push(c)
  }
  const razor = new Mesh(mergeGeometries(coils), mat('#a4aab2', { metalness: 0.8, roughness: 0.35 }))
  scene.add(razor)

  // The prison block behind the wall (seen over it).
  const blockG = new Group()
  const bW = 90
  block(blockG, bW, 18, 30, brickMat(bW / 5, 4), 0, z + 22)
  box(blockG, bW + 1, 0.6, 31, concrete, 0, 18.3, z + 22)
  for (let r = 0; r < 3; r++) {
    for (let c = -10; c <= 10; c++) {
      box(blockG, 1.2, 1.8, 0.1, mat('#20252c'), c * 4.2, 9 + r * 3.2, z + 7 - INSET)
      for (let b = -1; b <= 1; b++) box(blockG, 0.06, 1.8, 0.06, mat('#8a8f97', { metalness: 0.6 }), c * 4.2 + b * 0.35, 9 + r * 3.2, z + 6.92 - INSET)
    }
  }
  place(scene, blockG, 0, 0, 0)

  // Colliders: wall halves, the shut gate, booth, barrier posts, jersey barriers.
  for (const s of [-1, 1]) solidBox((66 - gateHalf + 6) / 2, wallH / 2 + 1, 1, s * (gateHalf + (66 - gateHalf + 6) / 2), wallH / 2, z)
  solidBox(gateHalf + 1, wallH / 2, 1.6, 0, wallH / 2, z)
  solidBox(1.8, 1.6, 2.3, 0, 1.6, bz)
  for (const s of [-1, 1]) solidBox(0.4, 0.7, 0.4, s * 2.4, 0.7, bz - 0.5)
  for (const [jx, jz, r] of [[-14, z - 6, 0.2], [-19, z - 7, -0.1], [14, z - 6, -0.2], [20, z - 7, 0.15]]) solidBox(1.7, 0.5, 0.45, jx, 0.5, jz, r)
  return { razor }
}

export function buildBuildings(scene) {
  armory(scene, -50, -4, Math.PI / 2)
  busGarage(scene, 51, -2, -Math.PI / 2, 2.3)
  classesOffice(scene, 50, 30, -Math.PI / 2)
  const towers = [
    guardTower(scene, -16, 62),
    guardTower(scene, 16, 62),
    guardTower(scene, -60, -114, 12),
    guardTower(scene, 60, -114, 12),
    guardTower(scene, 58, 46),
  ]
  const { razor } = prison(scene, 70)
  return { towers, razor }
}

