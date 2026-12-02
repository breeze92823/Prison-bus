import { Group, Quaternion, Vector3 } from 'three'
import { bake } from '../bake.js'
import { box, cyl, mat } from './kit.js'

// The item in the player's right hand (hotbar selection). It follows the
// forearm every frame: the hand point is the elbow plus the upper arm's
// direction, so it swings with the procedural walk/run animation on both the
// glb rig and the procedural fallback without depending on bone axis frames.
function model(id) {
  const g = new Group()
  const dark = mat('#24272c', { roughness: 0.6 })
  const metal = mat('#4a4f57', { roughness: 0.35, metalness: 0.7 })
  const wood = mat('#6b4528', { roughness: 0.8 })
  switch (id) {
    case 'baton':
      cyl(g, 0.05, 0.045, 0.8, mat('#3d3a3a', { roughness: 0.35, metalness: 0.3 }), 0, 0, 0.32, { rx: Math.PI / 2 })
      cyl(g, 0.06, 0.06, 0.18, dark, 0, 0, -0.04, { rx: Math.PI / 2 })
      cyl(g, 0.055, 0.055, 0.04, mat('#b9bec6', { metalness: 0.8, roughness: 0.3 }), 0, 0, 0.72, { rx: Math.PI / 2 })
      break
    case 'pistol':
      box(g, 0.06, 0.1, 0.3, metal, 0, 0.05, 0.1)
      box(g, 0.05, 0.16, 0.08, dark, 0, -0.05, 0)
      break
    case 'shotgun':
      box(g, 0.07, 0.07, 1.0, metal, 0, 0.05, 0.35)
      box(g, 0.08, 0.09, 0.3, wood, 0, 0.0, 0.25)
      box(g, 0.07, 0.12, 0.3, wood, 0, -0.02, -0.25)
      break
    case 'smg':
      box(g, 0.08, 0.12, 0.5, dark, 0, 0.05, 0.15)
      box(g, 0.05, 0.05, 0.2, metal, 0, 0.07, 0.5)
      box(g, 0.05, 0.2, 0.06, metal, 0, -0.08, 0.15)
      break
    case 'rifle':
      box(g, 0.08, 0.12, 0.8, mat('#4a5a2a', { roughness: 0.6 }), 0, 0.05, 0.25)
      box(g, 0.04, 0.04, 0.3, metal, 0, 0.07, 0.8)
      box(g, 0.06, 0.18, 0.08, dark, 0, -0.08, 0.15)
      box(g, 0.07, 0.1, 0.25, dark, 0, 0.02, -0.25)
      break
    case 'sniper':
      box(g, 0.07, 0.1, 1.2, mat('#3a3330', { roughness: 0.6 }), 0, 0.05, 0.35)
      cyl(g, 0.04, 0.04, 0.3, dark, 0, 0.15, 0.3, { rx: Math.PI / 2 })
      box(g, 0.07, 0.12, 0.35, wood, 0, 0.0, -0.3)
      break
    default:
      return null
  }
  return bake(g, true)
}

// Baked once per item; every hand holds a clone (shared geometry and materials).
const templates = new Map()
function copyOf(id) {
  if (!templates.has(id)) templates.set(id, model(id))
  return templates.get(id)?.clone() ?? null
}

// A fresh copy of a weapon (null for anything else): the first-person view (level/viewmodel.js).
export const handModel = copyOf

export function makeHeldItem(scene) {
  const holder = new Group()
  holder.scale.setScalar(1.35) // reads better from the chase camera
  scene.add(holder)
  const cache = new Map()
  let current = null
  let shoulder = null
  let elbow = null
  let hand = null // ArmR2_leaf on the glb rig: the wrist end of the forearm
  const a = new Vector3()
  const b = new Vector3()
  const dir = new Vector3()
  const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 0.35)
  const q = new Quaternion()

  return {
    attach(avatar) {
      shoulder = avatar.nodes?.ArmR1 ?? null
      elbow = avatar.nodes?.ArmR2 ?? null
      hand = avatar.nodes?.ArmR2_leaf ?? null
    },
    set(id) {
      if (current) holder.remove(current)
      current = null
      if (!id) return
      if (!cache.has(id)) cache.set(id, copyOf(id))
      current = cache.get(id)
      if (current) holder.add(current)
    },
    update(playerGroup) {
      holder.visible = !!current && playerGroup.visible && !!elbow
      if (!holder.visible) return
      if (hand) hand.getWorldPosition(holder.position)
      else {
        // No wrist node: elbow + one more upper-arm length along the arm.
        shoulder.getWorldPosition(a)
        elbow.getWorldPosition(b)
        dir.subVectors(b, a)
        holder.position.copy(b).addScaledVector(dir, 0.95)
      }
      q.copy(playerGroup.quaternion).multiply(tilt)
      holder.quaternion.copy(q)
    },
    dispose() {
      scene.remove(holder)
    },
  }
}
