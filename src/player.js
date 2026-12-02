import { inputState } from './input.js'
import { addYaw, getYaw, syncYawToPlayer } from './camera.js'
import { isFirstPerson } from './modes.js'
import { RAPIER, alpha, onTick, world } from './physics.js'
import { PHYSICS, PLAYER_DIMS, SPAWN, SPAWN_FACING } from './config.js'
import { speedScale } from './perks.js'

// The local player singleton, mutated in place. A kinematic Rapier capsule
// driven by Rapier's KinematicCharacterController: it slides along walls,
// autosteps small ledges, climbs slopes up to PHYSICS.maxSlope, snaps down
// steps and shoves dynamic bodies (crates, balls) with PHYSICS.pushMass.
// Gravity, jumping (with coyote time and a jump buffer) and acceleration are
// ours; collision resolution is Rapier's. Stepped once per physics tick.
export const player = {
  position: { x: 0, y: 0, z: 0 }, // capsule base (feet), at the latest tick
  renderPosition: { x: 0, y: 0, z: 0 }, // feet, interpolated for this frame
  velocity: { x: 0, y: 0, z: 0 },
  grounded: true,
  facing: SPAWN_FACING, // yaw the character model faces, radians
  dims: { ...PLAYER_DIMS },
}

// Scripted control (cutscenes): while `script.on`, the body ignores the input and
// heads along (wishX, wishZ) at `speed`, or turns to `face` when standing. It is
// still moved by the character controller, so it collides like normal.
// `pin` ({ x, y, z, facing } or null) holds the body at a point every tick instead:
// sitting in the driver's seat of a moving bus (no gravity, no collisions).
export const script = { on: false, wishX: 0, wishZ: 0, speed: 0, face: null, pin: null }

const HALF = PLAYER_DIMS.height / 2 // capsule centre above the feet

// Height (scene y) below which the player has fallen out of the world at (x, z):
// PHYSICS.killY on the flat lobby and yard; the road (which climbs and dips tens of
// metres) sets one relative to its ground (trip.js).
let killFloor = () => PHYSICS.killY
export function setKillFloor(fn) {
  killFloor = fn ?? (() => PHYSICS.killY)
}
const prev = { x: 0, y: 0, z: 0 }
let body = null
let collider = null
let controller = null
let sinceGrounded = 0
let jumpQueued = 0 // s left on a buffered jump

export function createPlayerBody() {
  const r = PLAYER_DIMS.radius
  body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(SPAWN.x, SPAWN.y + HALF, SPAWN.z))
  collider = world.createCollider(RAPIER.ColliderDesc.capsule(HALF - r, r).setFriction(0), body)

  controller = world.createCharacterController(0.02)
  controller.setUp({ x: 0, y: 1, z: 0 })
  controller.enableAutostep(PHYSICS.stepHeight, 0.15, false)
  controller.enableSnapToGround(PHYSICS.snapToGround)
  controller.setMaxSlopeClimbAngle((PHYSICS.maxSlope * Math.PI) / 180)
  controller.setMinSlopeSlideAngle(((PHYSICS.maxSlope + 5) * Math.PI) / 180)
  controller.setApplyImpulsesToDynamicBodies(true)
  controller.setCharacterMass(PHYSICS.pushMass)

  resetPlayer()
  onTick(step)
}

export function resetPlayer(spawn = SPAWN, facing = SPAWN_FACING) {
  player.position.x = prev.x = player.renderPosition.x = spawn.x
  player.position.y = prev.y = player.renderPosition.y = spawn.y
  player.position.z = prev.z = player.renderPosition.z = spawn.z
  player.velocity.x = player.velocity.y = player.velocity.z = 0
  player.grounded = true
  player.facing = facing
  body?.setTranslation({ x: spawn.x, y: spawn.y + HALF, z: spawn.z }, true)
  body?.setNextKinematicTranslation({ x: spawn.x, y: spawn.y + HALF, z: spawn.z })
}

// Floating origin (origin.js): the tick snapshots and the body move by (-dx, -dz).
// The body is set absolutely from player.position (shiftPhysics has already moved
// every body, so this is the same spot, and it stays right if called alone).
export function shiftPlayer(dx, dz) {
  prev.x -= dx
  prev.z -= dz
  player.position.x -= dx
  player.position.z -= dz
  player.renderPosition.x -= dx
  player.renderPosition.z -= dz
  if (!body) return
  const p = player.position
  body.setTranslation({ x: p.x, y: p.y + HALF, z: p.z }, true)
  body.setNextKinematicTranslation({ x: p.x, y: p.y + HALF, z: p.z })
}

// A moving platform (the bus) carried the player this tick: `map(p)` moves a
// world point {x, y, z} in place with it and `dYaw` is how far it turned. Run
// after the player's own step (physics.js onTick order), so the tick's previous
// position stays put and the render interpolation includes the ride. The body's
// next translation is set again from the carried feet.
export function carryPlayer(map, dYaw) {
  map(player.position)
  if (dYaw) {
    const c = Math.cos(dYaw)
    const s = Math.sin(dYaw)
    const v = player.velocity
    const vx = v.x * c + v.z * s
    v.z = -v.x * s + v.z * c
    v.x = vx
    player.facing += dYaw
    addYaw(dYaw)
  }
  const p = player.position
  body?.setNextKinematicTranslation({ x: p.x, y: p.y + HALF, z: p.z })
}

export function respawn() {
  resetPlayer()
  syncYawToPlayer()
}

const TAU = Math.PI * 2
// Turns angle `from` toward `to` by at most maxDelta, the short way round.
function rotateTowards(from, to, maxDelta) {
  const diff = Math.atan2(Math.sin(to - from), Math.cos(to - from))
  if (Math.abs(diff) <= maxDelta) return to
  return (from + Math.sign(diff) * maxDelta) % TAU
}

// Moves the (x, z) velocity toward the target as one 2D vector so it curves
// straight instead of warping axis-by-axis.
function approach2D(v, targetX, targetZ, maxDelta) {
  const dx = targetX - v.x
  const dz = targetZ - v.z
  const dist = Math.hypot(dx, dz)
  if (dist <= maxDelta || dist === 0) {
    v.x = targetX
    v.z = targetZ
  } else {
    v.x += (dx / dist) * maxDelta
    v.z += (dz / dist) * maxDelta
  }
}

function step(dt) {
  prev.x = player.position.x
  prev.y = player.position.y
  prev.z = player.position.z

  const pin = script.pin
  if (pin) {
    player.position.x = pin.x
    player.position.y = pin.y
    player.position.z = pin.z
    player.facing = pin.facing
    player.velocity.x = player.velocity.y = player.velocity.z = 0
    player.grounded = true
    inputState.jump = false
    body.setNextKinematicTranslation({ x: pin.x, y: pin.y + HALF, z: pin.z })
    return
  }

  // Camera-relative ground basis.
  const yaw = getYaw()
  const fwdX = -Math.sin(yaw)
  const fwdZ = -Math.cos(yaw)
  const rightX = Math.cos(yaw)
  const rightZ = -Math.sin(yaw)
  const mv = inputState.move
  let len = Math.hypot(mv.x, mv.z)
  const scale = len > 1 ? 1 / len : 1
  let wishX = (fwdX * mv.z + rightX * mv.x) * scale
  let wishZ = (fwdZ * mv.z + rightZ * mv.x) * scale
  let speed = (inputState.sprint ? PHYSICS.sprintSpeed : PHYSICS.walkSpeed) * speedScale(inputState.sprint) // Scout / Heavy class
  if (script.on) {
    wishX = script.wishX
    wishZ = script.wishZ
    len = Math.hypot(wishX, wishZ)
    speed = script.speed
    inputState.jump = false
  }

  const rate = !player.grounded ? PHYSICS.airAccel : len > 0.01 ? PHYSICS.accel : PHYSICS.decel
  approach2D(player.velocity, wishX * speed, wishZ * speed, rate * dt)

  // Jump: buffered a little before landing, and allowed a little after leaving a ledge.
  if (inputState.jump) {
    jumpQueued = PHYSICS.jumpBuffer
    inputState.jump = false
  }
  sinceGrounded = player.grounded ? 0 : sinceGrounded + dt
  let jumped = false
  if (jumpQueued > 0 && sinceGrounded <= PHYSICS.coyoteTime) {
    player.velocity.y = PHYSICS.jumpSpeed
    jumpQueued = 0
    sinceGrounded = PHYSICS.coyoteTime + 1
    jumped = true
  }
  jumpQueued = Math.max(0, jumpQueued - dt)

  player.velocity.y += PHYSICS.gravity * dt
  if (player.grounded && !jumped && player.velocity.y < -2) player.velocity.y = -2 // stay pressed to slopes

  const desired = { x: player.velocity.x * dt, y: player.velocity.y * dt, z: player.velocity.z * dt }
  controller.computeColliderMovement(collider, desired, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS)
  const moved = controller.computedMovement()
  player.grounded = !jumped && controller.computedGrounded()

  // Blocked vertically: a ceiling stops the rise, the floor stops the fall.
  if (player.velocity.y > 0 && moved.y < desired.y * 0.5) player.velocity.y = 0
  if (player.grounded && player.velocity.y < 0) player.velocity.y = Math.max(player.velocity.y, -2)
  // Horizontal velocity is left alone: the controller already slides along walls,
  // and scaling it by moved/desired would also bleed speed on every ramp and step.

  const t = body.translation()
  const next = { x: t.x + moved.x, y: t.y + moved.y, z: t.z + moved.z }
  body.setNextKinematicTranslation(next)
  player.position.x = next.x
  player.position.y = next.y - HALF
  player.position.z = next.z

  if (player.position.y < killFloor(player.position.x, player.position.z)) {
    respawn()
    return
  }

  // The body turns toward its heading; in first person it always faces the view.
  if (script.on && Math.hypot(wishX, wishZ) < 0.05 && script.face !== null) {
    player.facing = rotateTowards(player.facing, script.face, PHYSICS.turnSpeed * 0.6 * dt)
  } else if (isFirstPerson() && !script.on) player.facing = yaw + Math.PI
  else if (Math.hypot(wishX, wishZ) > 0.05) {
    player.facing = rotateTowards(player.facing, Math.atan2(wishX, wishZ), PHYSICS.turnSpeed * dt)
  }
}

// Called once per frame after the physics ticks: interpolated feet position.
export function interpolate() {
  const p = player.position
  const r = player.renderPosition
  r.x = prev.x + (p.x - prev.x) * alpha
  r.y = prev.y + (p.y - prev.y) * alpha
  r.z = prev.z + (p.z - prev.z) * alpha
}
