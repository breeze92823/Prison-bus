import { Group } from 'three'
import { handModel } from '../lobby/held.js'
import { toolModel } from './repair.js'

// The tool or weapon in your hand on a ride, where the avatar is hidden (first person):
// it rides in the lower right of the view and chops across it on every swing.
const SWING = 0.32 // s

// Per tool (toolModel stands on y = 0): where the grip is, and its size in the view.
const TOOL_GRIP = {
  wrench: { k: 0.8, rx: 0, y: 0, z: 0.2 },
  welder: { k: 0.5, rx: 0, y: -0.2, z: 0.05 },
  shovel: { k: 0.5, rx: 1.3, y: -0.3, z: 0 },
  axe: { k: 0.6, rx: 1.0, y: -0.2, z: 0 },
}

function viewModel(id) {
  const weapon = handModel(id) // already points forward (+z) from the grip
  const grip = TOOL_GRIP[id]
  if (!weapon && !grip) return null
  const g = new Group()
  if (weapon) {
    weapon.rotation.y = Math.PI // the camera looks down -z
    weapon.scale.setScalar(0.6)
    g.add(weapon)
  } else {
    const m = toolModel(id)
    const turn = new Group()
    m.position.y = grip.y
    turn.add(m)
    turn.rotation.set(-grip.rx, Math.PI, 0)
    turn.position.z = -grip.z
    turn.scale.setScalar(grip.k)
    g.add(turn)
  }
  g.traverse((o) => {
    if (!o.isMesh) return
    o.castShadow = false
    o.frustumCulled = false
  })
  return g
}

export function createViewModel(scene, camera) {
  const holder = new Group()
  const arm = new Group()
  holder.add(arm)
  holder.visible = false
  holder.userData.followsFocus = true // placed from the camera every frame: no origin shift
  scene.add(holder)
  const cache = new Map()
  let current = null
  let id = null
  let t = 0

  return {
    swing() {
      if (t <= 0) t = SWING
    },
    // After the camera has moved. next = the held item id, or null to put it away.
    update(dt, next) {
      if (next !== id) {
        id = next
        if (current) arm.remove(current)
        if (id && !cache.has(id)) cache.set(id, viewModel(id))
        current = cache.get(id) ?? null
        if (current) arm.add(current)
        t = 0
      }
      t = Math.max(0, t - dt)
      holder.visible = !!current
      if (!current) return
      holder.position.copy(camera.position)
      holder.quaternion.copy(camera.quaternion)
      const k = t > 0 ? Math.sin((1 - t / SWING) * Math.PI) : 0 // 0 -> 1 -> 0
      // Held further in on a narrow (portrait) screen so it stays in view.
      const side = Math.min(0.34, 0.24 * camera.aspect)
      arm.position.set(side - k * side * 0.9, -0.3 + k * 0.1, -0.62 - k * 0.22)
      arm.rotation.set(0.35 - k * 1.25, 0.12 + k * 0.5, k * 0.4)
    },
  }
}
