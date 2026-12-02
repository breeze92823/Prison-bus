import { Group } from 'three'
import { TRIP } from '../config.js'
import { bake } from '../bake.js'
import { neon } from '../propkit.js'
import { block, box, canvasTexture, cyl, INSET, mat, signPlane, signText } from '../lobby/kit.js'
import { centerX } from './routepath.js'
import { station } from './stationprop.js'
import { sideroad } from './sideroadprop.js'
import { diner, garage, police } from './stopprops.js'
import { roadblock, rocks, spikes } from './hazardprops.js'
import { camp, village } from './campprops.js'

// Roadside set pieces, built when their chunk loads and disposed when it unloads
// (chunks.js). Each builder takes a feature from routepath.js and returns
// { object, depth, dispose(), setDetail?(preset) } (depth: metres it reaches past f.z). The object's origin is the feature's
// route z (x = 0, z = f.z): its vertices stay small whatever the route length, and
// the streamer places it inside the chunk.

// Baked meshes own their merged geometry; sign materials (one per signPlane) and
// the canvas textures are the builder's too. Shared kit materials are left alone.
function disposer(baked, textures) {
  return () => {
    baked.traverse((o) => {
      if (!o.isMesh) return
      o.geometry.dispose()
      if (textures.includes(o.material.map)) o.material.dispose()
    })
    for (const t of textures) t.dispose()
  }
}

// Green distance sign on a gantry over the road.
export function gantry(f) {
  const g = new Group()
  const x = centerX(f.z)
  const steel = mat('#9aa1a9', { roughness: 0.4, metalness: 0.7 })
  const span = TRIP.rail * 2
  for (const s of [-1, 1]) cyl(g, 0.3, 0.3, 14, steel, x + s * TRIP.rail, 7, 0, { seg: 10 })
  box(g, span + 0.6, 0.5, 0.5, steel, x, 13.6, 0)
  const miles = Math.round(TRIP.displayMiles * (1 - f.data.frac))
  const tex = canvasTexture(512, 192, (ctx, w, h) => {
    ctx.fillStyle = '#1d7a3e'
    ctx.fillRect(0, 0, w, h)
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 8
    ctx.strokeRect(10, 10, w - 20, h - 20)
    signText(ctx, 'PRISON', w / 2, 70, 64, { fill: '#ffffff', line: 0 })
    signText(ctx, `${miles} mi  ↑`, w / 2, 140, 54, { fill: '#ffe37a', line: 0 })
  })
  // Faces the driver (-Z); the back is a plain panel.
  box(g, 8.2, 3.1, 0.16, mat('#2b3138', { roughness: 0.6 }), x, 11.6, 0.08)
  signPlane(g, tex, 8, 3, x, 11.6, -INSET, Math.PI, { emissive: 0.2 })
  const object = bake(g, true)
  return { object, depth: 1, dispose: disposer(object, [tex]) }
}

// The destination: a walled compound with a gate the road runs into, two towers,
// floodlights and a big sign.
export function prison(f) {
  const g = new Group()
  const lamps = new Group()
  const x = centerX(f.z)
  const z = 0
  const wall = mat('#b9b4aa', { roughness: 0.9 })
  const trim = mat('#8c877d', { roughness: 0.85 })
  const dark = mat('#3a3d44', { roughness: 0.7 })
  const roof = mat('#5b6068', { roughness: 0.7 })
  const W = 96
  const D = 74
  const H = 14
  const gate = 10
  // Front wall split around the gate, side walls, back wall.
  const fw = (W - gate * 2) / 2
  block(g, fw, H, 1.6, wall, x - gate - fw / 2, z + 4)
  block(g, fw, H, 1.6, wall, x + gate + fw / 2, z + 4)
  block(g, gate * 2 + 2, 2.2, 1.8, trim, x, z + 4, H - 2.2)
  for (const s of [-1, 1]) block(g, 1.6, H, D, wall, x + s * W / 2, z + 4 + D / 2)
  block(g, W, H, 1.6, wall, x, z + 4 + D)
  // Coping along the top.
  block(g, W + 1.2, 0.5, 2.0, trim, x, z + 4, H)
  // Inside: the cell block.
  block(g, 50, 18, 24, mat('#a9a49a', { roughness: 0.9 }), x, z + 46)
  block(g, 51, 0.8, 25, roof, x, z + 46, 18)
  for (let r = 0; r < 3; r++) for (let c = 0; c < 11; c++) box(g, 1.4, 1.8, 0.1, dark, x - 20 + c * 4, 4.5 + r * 4.8, z + 34 - INSET)
  // Gate leaves standing open.
  const bars = mat('#4b4f57', { roughness: 0.5, metalness: 0.6 })
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) cyl(g, 0.09, 0.09, H - 2.6, bars, x + s * (gate + 0.4), (H - 2.6) / 2, z + 5 + i * 1.1, { seg: 6 })
    box(g, 0.18, 0.24, 9.6, bars, x + s * (gate + 0.4), H - 2.8, z + 9.4)
  }
  // Towers at the front corners with a lamp.
  for (const s of [-1, 1]) {
    const tx = x + s * (W / 2 + 1)
    block(g, 5, 22, 5, wall, tx, z + 4)
    block(g, 6.6, 3.4, 6.6, dark, tx, z + 4, 22)
    block(g, 7.4, 0.7, 7.4, roof, tx, z + 4, 25.4)
    box(lamps, 1.0, 0.6, 0.2, neon('#ffe9a8', 3), tx - s * 1.2, 23.6, z + 0.6)
  }
  // Sign over the gate.
  const tex = canvasTexture(512, 128, (ctx, w, h) => {
    ctx.fillStyle = '#20242c'
    ctx.fillRect(0, 0, w, h)
    signText(ctx, 'STATE PRISON', w / 2, h / 2 + 4, 70, { fill: '#ffcf3a', stroke: '#000', line: 8 })
  })
  signPlane(g, tex, 16, 4, x, H + 2.6, z + 4 - 1.0 - INSET, Math.PI, { emissive: 0.35 })
  box(g, 16.4, 4.3, 0.2, dark, x, H + 2.6, z + 4 - 0.85)
  // Painted stop line + "ARRIVAL" bay in front of the gate.
  box(g, 2 * TRIP.roadHalf, 0.02, 0.6, mat('#f4f4ef', { roughness: 0.8 }), x, 0.035, z - 4)

  const baked = bake(g, true)
  baked.traverse((o) => {
    if (o.isMesh) o.receiveShadow = true
  })
  const object = new Group()
  object.add(baked, lamps) // lamps use the kit's cached box geometry: nothing to dispose
  return {
    object,
    depth: 4 + D, // m it reaches past its z (draw-distance check)
    dispose: disposer(baked, [tex]),
    setDetail(p) {
      lamps.visible = p.detail > 0
    },
  }
}

export const PROP_BUILDERS = { gantry, prison, station, sideroad, diner, garage, police, spikes, roadblock, rocks, camp, village }
