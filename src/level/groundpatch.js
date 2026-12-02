// Walkable ground off the bus on the road. The streamed land (chunks.js) is
// drawn only; the player needs something to stand on, so this keeps one Rapier
// heightfield of groundY (the road, the land, a station's lot) TRIP.ground.size m
// square under them, rebuilt round them once they are `recenter` m from its
// middle. Its centre is kept in route space; the floating origin moves the
// collider itself (shiftPhysics moves every parentless collider).
import { TRIP, WORKSHOP } from '../config.js'
import { RAPIER, world } from '../physics.js'
import { origin } from '../origin.js'
import { groundY } from './routepath.js'

const GP = TRIP.ground
const O = WORKSHOP.origin

export function createGroundPatch() {
  const n = Math.round(GP.size / GP.cell)
  // Rapier: rows along z, columns along x, column-major ((n + 1) x (n + 1) heights).
  const heights = new Float32Array((n + 1) * (n + 1))
  let collider = null
  let cx = 0
  let cz = 0

  function clear() {
    if (collider) world.removeCollider(collider, false)
    collider = null
  }
  function build(px, pz) {
    cx = Math.round(px / GP.cell) * GP.cell
    cz = Math.round(pz / GP.cell) * GP.cell
    const h = GP.size / 2
    for (let j = 0; j <= n; j++) {
      const x = cx - h + j * GP.cell
      for (let i = 0; i <= n; i++) heights[i + j * (n + 1)] = groundY(x, cz - h + i * GP.cell)
    }
    clear()
    const desc = RAPIER.ColliderDesc.heightfield(n, n, heights, { x: GP.size, y: 1, z: GP.size })
      .setTranslation(O.x + cx - origin.x, 0, O.z + cz - origin.z)
      .setFriction(0.9)
    collider = world.createCollider(desc)
  }

  return {
    // active: the player may stand on the road / land; (px, pz): their route-space feet.
    update(active, px, pz) {
      if (!active) {
        clear()
        return
      }
      if (!collider || Math.abs(px - cx) > GP.recenter || Math.abs(pz - cz) > GP.recenter) build(px, pz)
    },
    clear,
  }
}
