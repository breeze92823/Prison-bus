// Floating origin (docs/ROUTE_STREAMING_PLAN.md). The drive runs in route space
// (workshop-local, up to 100 km); Three and Rapier see scene space, kept small:
//   scene = WORKSHOP.origin + route - origin
// `origin` is always {0, 0} outside the drive (trip.reset() and setWorld('lobby')
// reset it), so the lobby, cutscene and repair job never see it. A shift moves
// every top-level scene child, the camera, Rapier and the player's state by
// (-dx, -dz) at once, so nothing visibly moves. Rare (about once a minute), so the
// closures below are fine; nothing here runs per frame.
import { shiftPhysics } from './physics.js'
import { shiftPlayer } from './player.js'

export const origin = { x: 0, z: 0 }

let scene = null
let camera = null
const listeners = []

export function initOrigin(s, c) {
  scene = s
  camera = c
}

// fn(dx, dz) after every shift (scene-space state kept outside the scene graph).
export function onShift(fn) {
  listeners.push(fn)
}

export function shiftOrigin(dx, dz) {
  if (!dx && !dz) return
  origin.x += dx
  origin.z += dz
  if (scene) {
    // Sky, stars and the sun are re-placed on the focus by lighting.update every frame.
    for (const o of scene.children) {
      if (o.userData.followsFocus) continue
      o.position.x -= dx
      o.position.z -= dz
    }
    scene.updateMatrixWorld()
  }
  if (camera && camera.parent !== scene) {
    camera.position.x -= dx
    camera.position.z -= dz
    camera.updateMatrixWorld()
  }
  shiftPhysics(dx, dz)
  shiftPlayer(dx, dz)
  for (const fn of listeners) fn(dx, dz)
}

export function resetOrigin() {
  shiftOrigin(-origin.x, -origin.z)
}
