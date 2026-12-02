import { CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three'
import { BUS_SCALE } from '../config.js'
import { bake } from '../bake.js'
import { neon } from '../propkit.js'
import { RAPIER, addFixed, world } from '../physics.js'
import { BUS, makeBus } from './bus.js'
import { block, box, canvasTexture, mat, roundRect, signPlane, signText } from './kit.js'
import { createEmitter } from './particles.js'

// The bus queue: a row of pads to the north. Each pad has a parked bus behind
// it, facing the teleport gate (a glowing field across the north of the yard),
// an overhead gantry sign and a floating status board.
//
// What each pad is doing comes from the team pads (team.js, which follows the game server's
// pads.ts, or runs the player's own pad locally offline): open, setup (the host has the Create
// Lobby panel up), count (the team is open to join; the board counts down) and departed. Here it
// is only drawn: the board, and when a pad departs the bus sounds its horn, drives into the
// teleport field and vanishes in a flash, and a fresh bus materialises once the pad is open again.
export const PAD_X = [-32, -16, 0, 16, 32]
export const PAD_Z = -44
const BUS_Z = -61 // bus centre (it faces -Z; its tail stops short of the pad)
const FIELD_Z = -100 // the teleport field
const FIELD_H = 6 // taller than the bus
export const PAD_HALF = 3

function gantrySign() {
  return canvasTexture(512, 112, (ctx, w, h) => {
    ctx.fillStyle = '#18191d'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#e2b21c'
    ctx.lineWidth = 8
    ctx.strokeRect(6, 6, w - 12, h - 12)
    // Chevrons « » in yellow.
    ctx.strokeStyle = '#e2b21c'
    ctx.lineWidth = 12
    ctx.lineJoin = 'miter'
    for (const [x, dir] of [[40, -1], [64, -1], [w - 40, 1], [w - 64, 1]]) {
      ctx.beginPath()
      ctx.moveTo(x - dir * 12, 30)
      ctx.lineTo(x + dir * 12, h / 2)
      ctx.lineTo(x - dir * 12, h - 30)
      ctx.stroke()
    }
    // Three bus icons.
    ctx.fillStyle = '#ffffff'
    for (let i = 0; i < 3; i++) {
      const bx = 140 + i * 82
      roundRect(ctx, bx, 26, 64, 56, 12)
      ctx.fill()
      ctx.fillStyle = '#18191d'
      ctx.fillRect(bx + 8, 34, 48, 20)
      ctx.fillRect(bx + 10, 64, 10, 8)
      ctx.fillRect(bx + 44, 64, 10, 8)
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(bx + 8, 80, 12, 10)
      ctx.fillRect(bx + 44, 80, 12, 10)
    }
  })
}

// Status board above a pad: what the pad is doing, how many are in its team, a countdown.
// info: { max, count, friends, host }.
function statusTexture() {
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 200
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  const short = (name) => (name.length > 14 ? `${name.slice(0, 13)}…` : name)
  t.userData.draw = (state, n, info = { max: 4, count: 0, friends: false, host: '' }) => {
    const seats = `${info.count}/${info.max}${info.friends ? ' · Friends only' : ''}`
    const ctx = c.getContext('2d')
    ctx.clearRect(0, 0, c.width, c.height)
    if (state === 'open') {
      signText(ctx, 'OPEN', 256, 64, 86, { fill: '#ffffff', stroke: '#101218', line: 12 })
      signText(ctx, 'Step on to create a lobby', 256, 140, 34, { fill: '#e8eef6', stroke: '#101218', line: 8 })
    } else if (state === 'count') {
      signText(ctx, `Starting in ${n}`, 256, 56, 64, { fill: '#ffe066', stroke: '#101218', line: 12 })
      signText(ctx, `${short(info.host || 'Player')}'s team`, 256, 126, 40, { fill: '#ffffff', stroke: '#101218', line: 9 })
      signText(ctx, `${seats} · step on to join`, 256, 180, 28, { fill: '#9fe7ff', stroke: '#101218', line: 6 })
    } else if (state === 'setup') {
      signText(ctx, 'SETTING UP', 256, 70, 72, { fill: '#ffe066', stroke: '#101218', line: 12 })
      signText(ctx, `${short(info.host || 'Player')} is choosing…`, 256, 140, 34, { fill: '#e8eef6', stroke: '#101218', line: 8 })
    } else {
      signText(ctx, 'DEPARTED', 256, 90, 72, { fill: '#ffb04a', stroke: '#101218', line: 12 })
      signText(ctx, 'Next bus arriving…', 256, 160, 34, { fill: '#e8eef6', stroke: '#101218', line: 8 })
    }
    t.needsUpdate = true
  }
  return t
}

// deps.team(): the team pads (team.js): { pad(i) -> { phase, max, count, friendsOnly, hostName,
// departAt }, now(), joined }.
export function buildPads(scene, { team, sfx }) {
  const idle = { phase: 'open', max: 4, count: 0, friendsOnly: false, hostName: '', departAt: 0 }
  const padOf = (i) => team?.()?.pad(i) ?? idle
  const g = new Group()
  const dark = mat('#22252b', { roughness: 0.8 })
  const steel = mat('#2b2e34', { roughness: 0.5, metalness: 0.6 })
  const rim = neon('#2fd6ff', 3.2)
  const yellow = mat('#e2b21c', { roughness: 0.5 })

  // Pad bases with glowing rims (rims are proud of the base top: no shared faces).
  for (const x of PAD_X) {
    block(g, PAD_HALF * 2, 0.18, PAD_HALF * 2, dark, x, PAD_Z)
    for (const s of [-1, 1]) {
      box(g, PAD_HALF * 2 + 0.2, 0.08, 0.2, rim, x, 0.22, PAD_Z + s * PAD_HALF)
      box(g, 0.2, 0.08, PAD_HALF * 2 + 0.2, rim, x + s * PAD_HALF, 0.22, PAD_Z)
    }
    // A small bus-icon sign post at the side of the pad.
    box(g, 0.12, 1.5, 0.12, steel, x + PAD_HALF + 0.7, 0.75, PAD_Z + PAD_HALF)
    box(g, 0.9, 0.7, 0.1, steel, x + PAD_HALF + 0.7, 1.7, PAD_Z + PAD_HALF)
  }
  // Gantry across the lanes: posts, beam, sign boxes (one per pad + small ones between).
  const gantryZ = -36
  const signTex = gantrySign()
  for (const px of [-40, -24, -8, 8, 24, 40]) {
    block(g, 0.5, 7.6, 0.5, steel, px, gantryZ)
    block(g, 1.2, 0.3, 1.2, steel, px, gantryZ)
  }
  box(g, 82, 0.4, 0.4, steel, 0, 7.3, gantryZ)
  for (const x of PAD_X) {
    box(g, 9.2, 2.2, 0.5, yellow, x, 7.3, gantryZ)
    for (const s of [-1, 1]) signPlane(g, signTex, 8.8, 1.9, x, 7.3, gantryZ + s * 0.27, s > 0 ? 0 : Math.PI, { emissive: 0.4 })
  }
  for (const x of [-24, -8, 8, 24]) {
    box(g, 1.6, 1.6, 0.5, yellow, x, 7.3, gantryZ)
    box(g, 1.3, 1.3, 0.55, mat('#18191d'), x, 7.3, gantryZ)
  }
  // Teleport gate frame behind the buses.
  for (const px of [-44, 44]) block(g, 1.4, FIELD_H, 1.4, steel, px, FIELD_Z)
  box(g, 90, 0.9, 1.4, steel, 0, FIELD_H + 0.25, FIELD_Z)
  box(g, 90, 0.3, 1.0, rim, 0, 0.15, FIELD_Z)
  const baked = bake(g, true)
  baked.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true
  })
  scene.add(baked)

  // The field itself: a double-sided additive curtain with a scrolling gradient.
  const fieldTex = canvasTexture(64, 256, (ctx, w, h) => {
    const gr = ctx.createLinearGradient(0, h, 0, 0)
    gr.addColorStop(0, 'rgba(80,230,255,0.85)')
    gr.addColorStop(0.35, 'rgba(60,180,255,0.35)')
    gr.addColorStop(1, 'rgba(60,160,255,0)')
    ctx.fillStyle = gr
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = 'rgba(220,250,255,0.18)'
      ctx.fillRect((i * w) / 9, 0, 2, h)
    }
  })
  fieldTex.wrapS = 1000
  fieldTex.repeat.set(16, 1)
  const fieldMat = new MeshBasicMaterial({ map: fieldTex, transparent: true, depthWrite: false, blending: 2, side: 2, color: '#ffffff' })
  const field = new Mesh(new PlaneGeometry(88, FIELD_H), fieldMat)
  field.position.set(0, FIELD_H / 2 + 0.05, FIELD_Z)
  field.renderOrder = 4
  scene.add(field)

  const flash = createEmitter(scene, {
    count: 140,
    life: 1.2,
    origin: { x: 0, y: 5, z: FIELD_Z },
    spread: [9, 9, 2],
    vel: [0, 2.5, 0],
    velRand: [3, 2, 1.5],
    gravity: -2,
    size: 0.8,
    colorA: '#bff6ff',
    colorB: '#2f8bff',
    glow: 3,
    burst: true,
    map: 'sparkle',
  })

  const pads = PAD_X.map((x, i) => {
    const variant = ['yellow', 'red', 'yellow', 'blue', 'yellow'][i]
    const bus = makeBus(variant)
    bus.root.position.set(x, 0, BUS_Z)
    bus.root.scale.setScalar(BUS_SCALE)
    bus.root.rotation.y = Math.PI
    scene.add(bus.root)
    // Floating status board above the pad.
    const tex = statusTexture()
    tex.userData.draw('open', 0)
    const board = new Mesh(new PlaneGeometry(7.6, 2.97), new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }))
    board.position.set(x, 5.2, PAD_Z)
    board.renderOrder = 6
    scene.add(board)
    // Rising motes over each pad.
    const motes = createEmitter(scene, {
      count: 40,
      life: 2.6,
      origin: { x, y: 0.4, z: PAD_Z },
      spread: [PAD_HALF * 2 - 0.6, 0.2, PAD_HALF * 2 - 0.6],
      vel: [0, 1.1, 0],
      velRand: [0.1, 0.4, 0.1],
      sway: 0.15,
      size: 0.22,
      colorA: '#9ff1ff',
      colorB: '#2fa0ff',
      glow: 2.5,
    })
    return { x, bus, tex, board, motes, state: 'open', shown: '', timer: 0, z: BUS_Z, speed: 0, collider: busCollider(x) }
  })

  // Parked buses are solid; the collider is removed while the bay is empty.
  function busCollider(x) {
    const S = BUS_SCALE
    const len = BUS.hood.z1 - BUS.z0 + 0.6
    return addFixed(RAPIER.ColliderDesc.cuboid((BUS.W / 2) * S, (BUS.roof / 2) * S, (len / 2) * S), { x, y: (BUS.roof / 2) * S, z: BUS_Z - ((BUS.hood.z1 + BUS.z0) / 2) * S })
  }

  // The bus pulls out of its bay (its team has departed).
  function leave(p) {
    sfx.horn()
    p.state = 'leaving'
    p.timer = 0
    p.speed = 0
    if (p.collider) world.removeCollider(p.collider, true)
    p.collider = null
  }

  return {
    // The pad the player stands on (index) or -1.
    padAt(pos) {
      if (Math.abs(pos.z - PAD_Z) > PAD_HALF || pos.y > 2) return -1
      for (let i = 0; i < pads.length; i++) if (Math.abs(pos.x - pads[i].x) <= PAD_HALF) return i
      return -1
    },
    update(dt, time, playerPos, camera) {
      fieldTex.offset.x = (time * 0.05) % 1
      fieldMat.opacity = 0.75 + Math.sin(time * 2.2) * 0.15
      const t = team?.()
      const now = t?.now() ?? Date.now()
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i]
        const b = padOf(i)
        const mine = t?.joined === i
        // Boards always face the camera around the vertical axis.
        p.board.rotation.y = Math.atan2(camera.position.x - p.board.position.x, camera.position.z - p.board.position.z)
        const parked = p.state === 'open' || p.state === 'setup' || p.state === 'count'
        if (parked) {
          if (b.phase === 'departed') leave(p)
          else {
            const next = b.phase === 'setup' || b.phase === 'count' ? b.phase : 'open'
            if (next !== p.state && mine && next !== 'open') sfx.pad()
            p.state = next
          }
        }
        if (p.state === 'leaving') {
          // Pull away, accelerating, into the field.
          p.timer += dt
          p.speed = Math.min(20, p.speed + 7 * dt)
          const step = p.speed * dt
          p.z -= step
          p.bus.roll(step / BUS_SCALE)
          p.bus.root.position.z = p.z
          if (p.z <= FIELD_Z + 10) {
            flash.fire(p.x, 5, FIELD_Z)
            p.bus.root.visible = false
            p.state = 'gone'
            p.timer = 0
          }
        } else if (p.state === 'gone' && b.phase !== 'departed') {
          // Materialise a fresh bus in the bay: grow in from a sliver with a flash.
          p.z = BUS_Z
          p.bus.root.position.z = BUS_Z
          p.bus.root.visible = true
          p.bus.root.scale.set(BUS_SCALE, 0.01, BUS_SCALE)
          p.collider = busCollider(p.x)
          flash.fire(p.x, 4, BUS_Z)
          p.state = 'arriving'
          p.timer = 0
        } else if (p.state === 'arriving') {
          p.timer += dt
          const k = Math.min(1, p.timer / 0.6)
          p.bus.root.scale.set(BUS_SCALE, BUS_SCALE * (1 - (1 - k) * (1 - k) * (1 - k)), BUS_SCALE)
          if (k >= 1) {
            p.bus.root.scale.setScalar(BUS_SCALE)
            p.state = 'open'
          }
        }

        // The board: redrawn only when what it says changes. The team's own players hear the
        // last three seconds tick down.
        const board = p.state === 'leaving' || p.state === 'gone' || p.state === 'arriving' ? 'gone' : p.state
        const left = board === 'count' ? Math.max(0, Math.ceil((b.departAt - now) / 1000)) : 0
        const info = { max: b.max || 4, count: b.count | 0, friends: !!b.friendsOnly, host: b.hostName || '' }
        const key = `${board}|${left}|${info.max}|${info.count}|${info.friends}|${info.host}`
        if (key !== p.shown) {
          if (mine && board === 'count' && p.shown.startsWith('count|') && left > 0 && left <= 3) sfx.tick(false)
          p.shown = key
          p.tex.userData.draw(board, left, info)
        }
      }
    },
  }
}
