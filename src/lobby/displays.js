import { Group, Mesh, MeshStandardMaterial, RepeatWrapping, TorusGeometry } from 'three'
import { BUS_SCALE } from '../config.js'
import { bake } from '../bake.js'
import { label, neon } from '../propkit.js'
import { mulberry32 } from '../textures.js'
import { BUS, makeBus } from './bus.js'
import { block, box, canvasTexture, cyl, hazardTexture, INSET, mat, roundRect, signPlane, signText, solidLocal } from './kit.js'

// Showpieces around the yard: the two weapon-bundle stages, the exclusive
// crane bus, the gold-bus reward pedestal, the leaderboards and the update
// billboard with its speakers. Each returns an update(t) for its idle motion
// and, where it can be used, an interactable { x, z, radius, id }.

function bakedGroup(g) {
  const b = bake(g, true)
  b.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true
  })
  return b
}

// --- Display figures (blocky mannequins) and their guns -----------------------------
function gunModel(theme) {
  const g = new Group()
  const body = mat(theme.gun, { roughness: 0.35, metalness: 0.55 })
  const accent = neon(theme.glow, 2.6)
  const dark = mat('#1b1d22', { roughness: 0.6 })
  box(g, 0.16, 0.2, 1.1, body, 0, 0, 0.2) // receiver
  box(g, 0.08, 0.08, 0.6, dark, 0, 0.03, 0.95) // barrel
  box(g, 0.12, 0.16, 0.38, body, 0, -0.02, -0.5) // stock
  box(g, 0.1, 0.28, 0.12, dark, 0, -0.22, 0.05) // grip
  box(g, 0.09, 0.26, 0.14, body, 0, -0.22, 0.35) // magazine
  box(g, 0.17 + INSET, 0.04, 0.8, accent, 0, 0.06, 0.25) // glowing strip, proud of the receiver
  box(g, 0.1, 0.1, 0.25, dark, 0, 0.15, 0.2) // sight
  return g
}

function figure(theme, pose, seed) {
  const rand = mulberry32(seed)
  const g = new Group()
  const skin = mat('#f2d06b', { roughness: 0.7 })
  const shirt = mat(theme.shirt, { roughness: 0.8 })
  const pants = mat(theme.pants, { roughness: 0.85 })
  const hair = mat(['#7a3b16', '#5a2e14', '#a5521f'][Math.floor(rand() * 3)], { roughness: 0.9 })
  const shades = mat('#2a1a3a', { roughness: 0.1, metalness: 0.6 })
  const emblem = mat(theme.emblem, { roughness: 0.6 })
  // Legs.
  for (const s of [-1, 1]) {
    const leg = new Group()
    leg.position.set(s * 0.25, 1.0, 0)
    leg.rotation.x = s * pose.legs
    box(leg, 0.46, 1.0, 0.46, pants, 0, -0.5, 0, { round: 0.05 })
    box(leg, 0.5, 0.14, 0.56, mat('#101114'), 0, -0.95, 0.04)
    g.add(leg)
  }
  box(g, 1.0, 1.0, 0.5, shirt, 0, 1.5, 0, { round: 0.06 })
  box(g, 0.5, 0.42, 0.05, emblem, 0, 1.6, 0.25 + INSET) // chest emblem
  // Head with hair and shades.
  const head = new Group()
  head.position.set(0, 2.32, 0)
  head.rotation.y = pose.head
  box(head, 0.62, 0.62, 0.62, skin, 0, 0, 0, { round: 0.14 })
  box(head, 0.7, 0.22, 0.7, hair, 0, 0.3, -0.02, { round: 0.06 })
  box(head, 0.72, 0.4, 0.2, hair, 0, 0.12, -0.28, { round: 0.06 })
  box(head, 0.56, 0.14, 0.06, shades, 0, 0.06, 0.31 + INSET)
  g.add(head)
  // Arms: right arm aims the gun, left arm supports it.
  const armR = new Group()
  armR.position.set(-0.68, 1.9, 0)
  armR.rotation.set(-pose.aim, pose.armYaw, 0)
  box(armR, 0.4, 1.0, 0.4, skin, 0, -0.45, 0, { round: 0.05 })
  box(armR, 0.44, 0.5, 0.44, shirt, 0, -0.18, 0, { round: 0.05 })
  const gun = gunModel(theme)
  gun.position.set(0.05, -0.95, 0.05)
  gun.rotation.x = pose.aim + (pose.gunTilt ?? 0) // cancels the arm's pitch: the barrel points ahead, level
  armR.add(gun)
  g.add(armR)
  const armL = new Group()
  armL.position.set(0.68, 1.9, 0)
  armL.rotation.set(-pose.aim * 0.8, -0.5, 0.15)
  box(armL, 0.4, 1.0, 0.4, skin, 0, -0.45, 0, { round: 0.05 })
  box(armL, 0.44, 0.5, 0.44, shirt, 0, -0.18, 0, { round: 0.05 })
  g.add(armL)
  return bakedGroup(g)
}

// --- Weapon bundle stage ----------------------------------------------------------------
const THEMES = {
  inferno: {
    name: 'INFERNO BUNDLE',
    gun: '#d48a1c',
    glow: '#ff5a10',
    shirt: '#16181d',
    pants: '#2a3326',
    emblem: '#d9262b',
    frame: '#f2b01e',
    plate: '#2a1608',
    art(ctx, w, h) {
      // Dark rock with glowing lava cracks.
      const rand = mulberry32(44)
      ctx.fillStyle = '#2a1712'
      ctx.fillRect(0, 0, w, h)
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = `rgba(${60 + rand() * 40},${30 + rand() * 20},${20},0.6)`
        ctx.beginPath()
        ctx.arc(rand() * w, rand() * h, 20 + rand() * 50, 0, Math.PI * 2)
        ctx.fill()
      }
      ctx.lineCap = 'round'
      for (let k = 0; k < 22; k++) {
        let x = rand() * w
        let y = rand() * h
        let a = rand() * 6.28
        ctx.beginPath()
        ctx.moveTo(x, y)
        for (let s = 0; s < 8; s++) {
          a += (rand() - 0.5) * 1.4
          x += Math.cos(a) * 18
          y += Math.sin(a) * 18
          ctx.lineTo(x, y)
        }
        ctx.strokeStyle = 'rgba(255,120,20,0.9)'
        ctx.lineWidth = 5
        ctx.stroke()
        ctx.strokeStyle = 'rgba(255,230,120,0.9)'
        ctx.lineWidth = 1.5
        ctx.stroke()
      }
    },
  },
  volt: {
    name: 'VOLT BUNDLE',
    gun: '#eef3f8',
    glow: '#22d3ff',
    shirt: '#16181d',
    pants: '#24302a',
    emblem: '#d9262b',
    frame: '#e8eef5',
    plate: '#06202e',
    art(ctx, w, h) {
      ctx.fillStyle = '#e9eef4'
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = '#b9c4d0'
      ctx.lineWidth = 6
      for (let i = 0; i < 4; i++) {
        ctx.beginPath()
        ctx.moveTo(30 + i * 18, h - 30)
        ctx.lineTo(30 + i * 18, 60 + i * 18)
        ctx.lineTo(90 + i * 18, 30 + i * 6)
        ctx.lineTo(w - 30 - i * 18, 30 + i * 6)
        ctx.stroke()
      }
      ctx.fillStyle = '#0a1a28'
      roundRect(ctx, w * 0.18, h * 0.2, w * 0.64, h * 0.62, 30)
      ctx.fill()
      ctx.strokeStyle = '#22d3ff'
      ctx.lineWidth = 4
      for (let i = 0; i < 6; i++) {
        ctx.beginPath()
        ctx.moveTo(w * 0.22, h * (0.3 + i * 0.08))
        ctx.lineTo(w * 0.78, h * (0.3 + i * 0.08))
        ctx.globalAlpha = 0.25
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    },
  },
}

// Kept in step with economy.js CATALOG.shop (the billboards' price tags).
export const BUNDLE_PRICES = { inferno: { wins: 25 }, volt: { wins: 30 } }

function bundleStage(scene, key, x, z, yaw) {
  const t = THEMES[key]
  const g = new Group()
  const black = mat('#15171b', { roughness: 0.7 })
  const white = mat('#e7eaee', { roughness: 0.8 })
  const frame = mat(t.frame, { roughness: 0.4, metalness: 0.5 })
  // Stepped stage (each step a separate box, tops at different heights).
  block(g, 13, 0.25, 9, white, 0, 0)
  block(g, 12, 0.6, 8, black, 0, -0.2, 0.25)
  block(g, 11, 0.5, 6, mat('#2a2d33'), 0, -0.6, 0.85)
  // Backdrop: thick frame + art panel.
  block(g, 10, 9.5, 0.8, black, 0, -3.4, 1.35)
  box(g, 9.0, 8.2, 0.85 + INSET * 2, frame, 0, 1.35 + 4.95, -3.4)
  signPlane(g, canvasTexture(512, 460, t.art), 8.2, 7.4, 0, 6.3, -3.4 + 0.43 + INSET * 2, 0, { emissive: key === 'inferno' ? 0.8 : 0.35 })
  // Crate prop on the stage.
  block(g, 1.2, 1.0, 1.2, mat('#7a5a3a', { roughness: 0.9 }), 3.6, 1.2, 1.35, { ry: 0.3 })
  // Price plate on the front of the stage.
  const plate = canvasTexture(1024, 96, (ctx, w, h) => {
    ctx.fillStyle = t.plate
    roundRect(ctx, 0, 0, w, h, 24)
    ctx.fill()
    ctx.strokeStyle = t.glow
    ctx.lineWidth = 6
    roundRect(ctx, 3, 3, w - 6, h - 6, 22)
    ctx.stroke()
    signText(ctx, t.name, 40, h / 2 + 2, 52, { align: 'left', fill: '#ffffff', stroke: '#000', line: 6 })
    signText(ctx, key === 'inferno' ? '2 GUNS + HEAVY CLASS' : '2 GUNS + SCOUT CLASS', 520, h / 2 + 2, 26, { align: 'left', fill: '#dfe6ee', line: 0 })
    ctx.fillStyle = '#2eb84a'
    roundRect(ctx, w - 230, 12, 210, h - 24, 18)
    ctx.fill()
    signText(ctx, `🏆 ${BUNDLE_PRICES[key].wins} WINS`, w - 125, h / 2 + 2, 34, { fill: '#ffffff', stroke: '#145a22', line: 6 })
  })
  signPlane(g, plate, 10, 0.94, 0, 0.62, 4.0 + INSET * 2, 0, { emissive: 0.5 })
  const root = bakedGroup(g)
  root.position.set(x, 0, z)
  root.rotation.y = yaw
  scene.add(root)

  // Four figures: one standing on the crate, three across the stage.
  const figs = []
  const poses = [
    { x: 0.5, y: 1.35, z: -1.6, ry: 0.1, legs: 0.05, aim: 2.6, armYaw: 0.0, head: 0, gunTilt: -0.9 },
    { x: -3.3, y: 0.95, z: 0.6, ry: 0.35, legs: 0.15, aim: 1.2, armYaw: 0.2, head: 0.2 },
    { x: 1.6, y: 0.95, z: 1.2, ry: -0.15, legs: 0.08, aim: 1.5, armYaw: -0.1, head: -0.1 },
    { x: 3.6, y: 2.2, z: 1.35, ry: -0.4, legs: 0.0, aim: 1.0, armYaw: 0.1, head: -0.25, gunTilt: -0.5 },
  ]
  poses.forEach((p, i) => {
    const f = figure(t, p, i * 17 + key.length)
    const holder = new Group()
    holder.add(f)
    holder.position.set(p.x, p.y, p.z)
    holder.rotation.y = p.ry
    holder.scale.setScalar(1.25)
    root.add(holder)
    figs.push({ holder, phase: i * 1.7, baseY: p.y })
  })

  solidLocal(x, z, yaw, 13, 1.4, 9, 0, 0)
  solidLocal(x, z, yaw, 10, 10, 1.0, 0, -3.4)
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  return {
    root,
    // Point in front of the stage where the purchase prompt appears.
    interact: { id: `bundle:${key}`, x: x + 6.2 * s, z: z + 6.2 * c, radius: 5 },
    emberOrigin: { x: x - 1 * s, y: 1.8, z: z - 1 * c },
    update(time) {
      for (const f of figs) {
        // Weight shifts: a slow sway + breath, different per figure.
        f.holder.position.y = f.baseY + Math.sin(time * 1.6 + f.phase) * 0.025
        f.holder.children[0].rotation.z = Math.sin(time * 0.7 + f.phase) * 0.025
      }
    },
  }
}

// --- Exclusive crane bus ---------------------------------------------------------------------
// The whole crane exhibit is built at 1x and scaled by CRANE_K; the bus inside it is
// sized so it ends up BUS_SCALE in the world.
const CRANE_K = 2.3
function exclusiveCrane(scene, x, z, yaw) {
  const g = new Group()
  const dark = mat('#1d1f25', { roughness: 0.7 })
  const navy = mat('#151c33', { roughness: 0.6 })
  const hazTex = hazardTexture().clone()
  hazTex.wrapS = hazTex.wrapT = RepeatWrapping
  hazTex.repeat.set(10, 1)
  hazTex.needsUpdate = true
  const haz = new MeshStandardMaterial({ map: hazTex, roughness: 0.6 })
  // Round pedestal: hazard ring, dark drum, top.
  cyl(g, 7.4, 7.6, 1.2, haz, 0, 0.6, 0, { seg: 40 })
  cyl(g, 7.0, 7.0, 0.6, dark, 0, 1.5, 0, { seg: 40 })
  cyl(g, 6.4, 6.4, 0.3, mat('#2b2e35'), 0, 1.95, 0, { seg: 40 })
  // EXCLUSIVE sign block on the front of the drum.
  box(g, 9, 2.0, 1.2, navy, 0, 2.2, 6.4)
  signPlane(
    g,
    canvasTexture(768, 160, (ctx, w, h) => {
      ctx.fillStyle = '#151c33'
      ctx.fillRect(0, 0, w, h)
      ctx.strokeStyle = '#f2c21b'
      ctx.lineWidth = 10
      ctx.strokeRect(10, 10, w - 20, h - 20)
      signText(ctx, 'EXCLUSIVE', w / 2, h / 2 + 4, 104, { fill: '#f2c21b', stroke: '#0b0f1d', line: 8 })
    }),
    8.6,
    1.8,
    0,
    2.2,
    7.0 + INSET,
    0,
    { emissive: 0.5 },
  )
  const base = bakedGroup(g)
  base.position.set(x, 0, z)
  base.rotation.y = yaw
  scene.add(base)

  // The crane: turret + boom + stick + gripper, holding the armoured bus up high.
  const yellow = mat('#f0b21c', { roughness: 0.45, metalness: 0.3 })
  const steel = mat('#3a3d44', { roughness: 0.5, metalness: 0.7 })
  const turret = new Group()
  turret.position.set(0, 2.1, -1.5)
  const tg = new Group()
  box(tg, 4.2, 1.4, 4.2, yellow, 0, 0.7, 0, { round: 0.12 })
  box(tg, 2.0, 1.6, 1.8, mat('#2a3038'), -1.0, 2.1, 1.0, { round: 0.1 }) // cab
  box(tg, 1.8, 1.0, 0.06, mat('#9fd4f0', { roughness: 0.05 }), -1.0, 2.3, 1.9 + INSET)
  turret.add(bakedGroup(tg))
  const boom = new Group() // pivots at the turret top
  boom.position.set(0.8, 1.3, 0)
  boom.rotation.x = -1.0
  const bg = new Group()
  box(bg, 0.9, 0.9, 7.5, yellow, 0, 0, 3.6, { round: 0.1 })
  for (const s of [-1, 1]) cyl(bg, 0.16, 0.16, 5, steel, s * 0.6, -0.5, 2.8, { rx: Math.PI / 2 }) // hydraulic rams
  boom.add(bakedGroup(bg))
  turret.add(boom)
  const stick = new Group()
  stick.position.set(0, 0, 7.3)
  stick.rotation.x = 0.95
  const sg = new Group()
  box(sg, 0.75, 0.75, 4.5, yellow, 0, 0, 2.1, { round: 0.1 })
  box(sg, 1.6, 0.5, 0.5, steel, 0, 0, 4.4)
  for (const s of [-1, 1]) box(sg, 0.25, 0.25, 1.6, steel, s * 0.7, 0, 5.1)
  stick.add(bakedGroup(sg))
  boom.add(stick)
  const bus = makeBus('red', { armored: true, still: true })
  bus.root.scale.setScalar(BUS_SCALE / CRANE_K)
  // Gripped at its middle: the body hangs below and across the gripper.
  bus.root.position.set(0, -4.0, 4.9)
  bus.root.rotation.set(0.05, Math.PI / 2, 0.35)
  stick.add(bus.root)
  base.add(turret)

  base.scale.setScalar(CRANE_K)
  solidLocal(x, z, yaw, 14 * CRANE_K, 2.3 * CRANE_K, 14 * CRANE_K, 0, 0)
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  return {
    sparkleOrigin: { x: x + s * 2 * CRANE_K, y: 9 * CRANE_K, z: z + c * 2 * CRANE_K },
    interact: { id: 'exclusive', x: x + 8.25 * CRANE_K * s, z: z + 8.25 * CRANE_K * c, radius: 5 },
    update(time) {
      // Slow hydraulic sway: turret yaw, boom lift and the bus dangling a little behind.
      turret.rotation.y = Math.sin(time * 0.25) * 0.18
      boom.rotation.x = -1.0 + Math.sin(time * 0.4) * 0.05
      stick.rotation.x = 0.95 + Math.sin(time * 0.4 + 0.8) * 0.04
      bus.root.rotation.z = 0.35 + Math.sin(time * 0.9) * 0.03
    },
  }
}

// --- Gold bus reward pedestal -------------------------------------------------------------------
// Built at 1x and scaled by GOLD_K so the turntable carries a BUS_SCALE bus.
const GOLD_K = 2.7
function goldPedestal(scene, x, z, yaw) {
  const g = new Group()
  block(g, 13, 0.3, 7, mat('#e6e8eb', { roughness: 0.9 }), 0, 0)
  block(g, 12, 0.5, 6, mat('#3a2f2a', { roughness: 0.8 }), 0, 0, 0.3)
  block(g, 11, 0.4, 5, mat('#2a221e', { roughness: 0.8 }), 0, 0, 0.8)
  const base = bakedGroup(g)
  base.position.set(x, 0, z)
  base.rotation.y = yaw
  scene.add(base)
  const turntable = new Group()
  turntable.position.set(0, 1.2, 0)
  const bus = makeBus('gold', { still: true })
  bus.root.scale.setScalar(BUS_SCALE / GOLD_K)
  bus.root.position.z = 0.3
  turntable.add(bus.root)
  base.add(turntable)
  const lines = [
    ['FOLLOW THE GAME', '#ffd23a', 1.3],
    ['GOLD BUS SKIN', '#ffffff', 2.0],
    ['+800 CASH', '#7dff8a', 1.8],
  ]
  lines.forEach(([text, color, hgt], i) => {
    const l = label(text, hgt, { color, outline: '#1b1e29' })
    l.position.set(0, 10.2 - i * 1.9, 0)
    base.add(l)
  })
  base.scale.setScalar(GOLD_K)
  solidLocal(x, z, yaw, 13 * GOLD_K, 1.2 * GOLD_K, 7 * GOLD_K, 0, 0)
  const c = Math.cos(yaw)
  const s = Math.sin(yaw)
  return {
    sparkleOrigin: { x, y: 8, z },
    interact: { id: 'gold', x: x + 5.5 * GOLD_K * s, z: z + 5.5 * GOLD_K * c, radius: 5 },
    update(time) {
      turntable.rotation.y = time * 0.35
      turntable.position.y = 1.25 + Math.sin(time * 1.2) * 0.12
    },
  }
}

// --- Leaderboards --------------------------------------------------------------------------
function leaderboard(scene, x, z, yaw, title, getRows) {
  const g = new Group()
  const wood = mat('#6b4528', { roughness: 0.8 })
  block(g, 0.3, 6, 0.3, wood, -2.7, 0)
  block(g, 0.3, 6, 0.3, wood, 2.7, 0)
  box(g, 5.8, 6.2, 0.35, wood, 0, 3.6, 0)
  const baked = bakedGroup(g)
  baked.position.set(x, 0, z)
  baked.rotation.y = yaw
  scene.add(baked)
  let rows = getRows()
  const tex = canvasTexture(320, 360, (ctx, w, h) => {
    ctx.fillStyle = '#f0e6cf'
    ctx.fillRect(0, 0, w, h)
    signText(ctx, title, w / 2, 30, 34, { fill: '#2c2016', stroke: '#f0e6cf', line: 0 })
    ctx.font = '600 15px Fredoka, sans-serif'
    for (let i = 0; i < 10; i++) {
      const y = 70 + i * 28
      ctx.fillStyle = i % 2 ? 'rgba(0,0,0,0.04)' : 'rgba(0,0,0,0.09)'
      ctx.fillRect(10, y - 12, w - 20, 26)
      const r = rows[i]
      ctx.fillStyle = ['#c79a12', '#8d96a3', '#a8622a'][i] ?? '#3a3a3a'
      ctx.textAlign = 'left'
      ctx.fillText(`#${r?.rank ?? i + 1}`, 18, y + 2) // rank: your own row, below the top list
      ctx.fillStyle = '#2c2016'
      ctx.fillText(r ? r.name : '—', 64, y + 2, 170)
      ctx.textAlign = 'right'
      ctx.fillText(r ? String(r.value) : '', w - 18, y + 2)
    }
  })
  const face = signPlane(new Group(), tex, 5.2, 5.8, 0, 0, 0, 0, { emissive: 0.15 })
  face.position.set(x + Math.sin(yaw) * (0.18 + INSET), 3.6, z + Math.cos(yaw) * (0.18 + INSET))
  face.rotation.y = yaw
  scene.add(face)
  solidLocal(x, z, yaw, 6, 6.8, 0.5, 0, 0)
  return {
    refresh() {
      rows = getRows()
      tex.userData.redraw()
    },
    tex,
  }
}

// --- Update billboard + speakers ------------------------------------------------------------------------
function billboard(scene, x, z, yaw) {
  const g = new Group()
  const dark = mat('#1d1f24', { roughness: 0.7 })
  block(g, 8.5, 0.35, 3.2, mat('#ff9a1a', { roughness: 0.6 }), 0, 0)
  block(g, 8.0, 0.4, 2.8, dark, 0, 0, 0.35)
  for (const s of [-1, 1]) box(g, 0.3, 3.8, 0.3, dark, s * 3, 2.6, -0.6, { rx: 0.25 })
  const board = new Group()
  board.position.set(0, 4.2, -0.2)
  board.rotation.x = -0.18
  box(board, 9, 4.6, 0.3, mat('#ff9a1a', { roughness: 0.5 }), 0, 0, 0)
  signPlane(
    board,
    canvasTexture(640, 320, (ctx, w, h) => {
      // Dark checker background.
      for (let y = 0; y < h; y += 20) for (let xx = 0; xx < w; xx += 20) {
        ctx.fillStyle = ((xx + y) / 20) % 2 ? '#2a1a1e' : '#341f24'
        ctx.fillRect(xx, y, 20, 20)
      }
      ctx.save()
      ctx.translate(w / 2, h / 2)
      ctx.rotate(-0.06)
      signText(ctx, 'NEW UPDATE', -90, -110, 30, { fill: '#ffffff', line: 0 })
      signText(ctx, 'CHAPTER 2', 0, -60, 82, { fill: '#ffffff', stroke: '#0d0d10', line: 8 })
      signText(ctx, 'LOCKDOWN', -40, -8, 36, { fill: '#ff8a2a', line: 0 })
      signText(ctx, 'OUT NOW!', 0, 56, 96, { fill: '#ffffff', stroke: '#0d0d10', line: 8 })
      signText(ctx, 'PLAY IT NOW AT A PAD', 0, 118, 28, { fill: '#ffd36a', line: 0 })
      ctx.restore()
    }),
    8.6,
    4.2,
    0,
    0,
    0.15 + INSET,
    0,
    { emissive: 0.45 },
  )
  g.add(board)
  const baked = bakedGroup(g)
  baked.position.set(x, 0, z)
  baked.rotation.y = yaw
  scene.add(baked)
  solidLocal(x, z, yaw, 8.5, 6.5, 3.2, 0, 0)

  // Two speakers with pulsing neon rings (they thump to an implied beat).
  const pulses = []
  const ringGeo = new TorusGeometry(1.0, 0.06, 8, 32)
  for (const s of [-1, 1]) {
    const sp = new Group()
    const sx = x + Math.cos(yaw) * s * 6.5
    const sz = z - Math.sin(yaw) * s * 6.5
    sp.position.set(sx, 0, sz)
    sp.rotation.y = yaw
    const spk = new Group()
    block(spk, 1.6, 2.4, 1.2, mat('#1b1c20', { roughness: 0.6 }), 0, 0)
    cyl(spk, 0.55, 0.55, 0.08, mat('#3a3c42'), 0, 0.8, 0.62, { rx: Math.PI / 2, seg: 20 })
    cyl(spk, 0.3, 0.3, 0.08, mat('#3a3c42'), 0, 1.9, 0.62, { rx: Math.PI / 2, seg: 16 })
    sp.add(bakedGroup(spk))
    const ring = new Mesh(ringGeo, neon('#ff3ad7', 3))
    ring.position.set(0, 1.2, 0.0)
    ring.rotation.y = 0
    ring.scale.setScalar(1.2)
    sp.add(ring)
    scene.add(sp)
    pulses.push(ring)
    solidLocal(sx, sz, yaw, 1.6, 2.4, 1.2, 0, 0)
  }
  return {
    update(time) {
      const beat = (time * 2) % 1 // 120 bpm
      const k = 1 + Math.exp(-beat * 6) * 0.25
      for (const r of pulses) r.scale.set(1.2 * k, 1.2 * k, 1)
    },
  }
}

export function buildDisplays(scene, { leaderboardRows }) {
  const inferno = bundleStage(scene, 'inferno', 26, -14, -0.6)
  const volt = bundleStage(scene, 'volt', -26, 22, 2.2)
  const crane = exclusiveCrane(scene, -30, 47, 2.6)
  const gold = goldPedestal(scene, 16, 42, -2.6)
  const boards = [
    leaderboard(scene, 37, 40, -Math.PI / 2 - 0.3, 'MOST WINS', () => leaderboardRows('wins')),
    leaderboard(scene, 37, 50, -Math.PI / 2 - 0.5, 'MOST ESCAPES', () => leaderboardRows('escapes')),
  ]
  const bill = billboard(scene, -34, -28, 0.5)
  // A rusty bus parked half into the garage bay.
  const parked = makeBus('rust', { still: true })
  parked.root.scale.setScalar(BUS_SCALE)
  parked.root.position.set(44, 0, -2)
  parked.root.rotation.y = Math.PI / 2
  scene.add(parked.root)
  solidLocal(44, -2, Math.PI / 2, BUS.W * BUS_SCALE, BUS.roof * BUS_SCALE, (BUS.hood.z1 - BUS.z0 + 0.6) * BUS_SCALE, 0, ((BUS.hood.z1 + BUS.z0) / 2) * BUS_SCALE)
  const parts = [inferno, volt, crane, gold, bill]
  return {
    interactables: [inferno.interact, volt.interact, crane.interact, gold.interact],
    emitters: { inferno: inferno.emberOrigin, volt: volt.emberOrigin, crane: crane.sparkleOrigin, gold: gold.sparkleOrigin },
    boards,
    update(time) {
      for (const p of parts) p.update(time)
    },
  }
}

