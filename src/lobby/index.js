import { buildBuildings } from './buildings.js'
import { buildDisplays } from './displays.js'
import { buildGround } from './ground.js'
import { buildPads } from './pads.js'
import { createEmitter, updateParticles } from './particles.js'

// Assembles the lobby yard and owns its per-frame animation.
//   deps: { sfx, leaderboardRows(kind), team() (team.js: what each bus pad is doing) }
export function buildLobby(scene, preset, deps) {
  const ground = buildGround(scene, preset)
  const { towers, razor } = buildBuildings(scene)
  const displays = buildDisplays(scene, deps)
  const pads = buildPads(scene, deps)

  // Ambient effects at the showpieces.
  const e = displays.emitters
  createEmitter(scene, {
    count: 70,
    life: 3.2,
    origin: e.inferno,
    spread: [8, 1.5, 3],
    vel: [0, 1.6, 0],
    velRand: [0.35, 0.5, 0.35],
    gravity: 0.1,
    sway: 0.35,
    size: 0.16,
    colorA: '#ffd36a',
    colorB: '#ff3a0a',
    glow: 3.5,
  })
  createEmitter(scene, {
    count: 50,
    life: 1.6,
    origin: e.volt,
    spread: [8, 4, 2],
    vel: [0, 0.4, 0],
    velRand: [0.8, 0.8, 0.8],
    sway: 0.1,
    size: 0.2,
    colorA: '#e6fdff',
    colorB: '#22a8ff',
    map: 'sparkle',
    glow: 3,
  })
  createEmitter(scene, {
    count: 70,
    life: 2.4,
    origin: e.crane,
    spread: [20, 12, 20], // round the 3x bus on the crane
    vel: [0, 0.5, 0],
    velRand: [0.2, 0.2, 0.2],
    size: 0.55,
    colorA: '#fff6c8',
    colorB: '#ffb02b',
    map: 'sparkle',
    glow: 2.5,
  })
  createEmitter(scene, {
    count: 80,
    life: 2.2,
    origin: e.gold,
    spread: [22, 10, 10], // the 3x gold bus
    vel: [0, 0.5, 0],
    velRand: [0.15, 0.25, 0.15],
    size: 0.5,
    colorA: '#fffbe0',
    colorB: '#ffcc33',
    map: 'sparkle',
    glow: 3,
  })

  let detail = preset.detail
  function setDetail(p) {
    detail = p.detail
    ground.setDetail(p)
    razor.visible = p.detail > 0
    for (const t of towers) t.beam.visible = p.detail > 0.4
  }
  setDetail(preset)

  return {
    pads,
    interactables: displays.interactables,
    boards: displays.boards,
    setDetail,
    update(dt, time, playerPos, camera) {
      displays.update(time)
      pads.update(dt, time, playerPos, camera)
      updateParticles(time)
      if (detail > 0) {
        towers.forEach((t, i) => {
          // Searchlights sweep slowly, each on its own phase.
          t.lamp.rotation.y = Math.sin(time * 0.3 + i * 1.9) * 1.3 + i
        })
      }
    },
  }
}
