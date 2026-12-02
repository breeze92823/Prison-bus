import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial } from 'three'
import { WORKSHOP } from '../config.js'
import { origin } from '../origin.js'
import { areaNum, areaRGB } from './areas.js'

// Distant mountains: a ring of low-poly ridges around the camera, past the fog,
// so the land never just fades into haze (the reference's pale ranges). The ring
// follows the camera (like the sky), but its heights are sampled at the ring's
// points in route space, so a peak belongs to a place: driving along, ranges
// slide past and new ones rise instead of the backdrop riding with you. Each
// area sets their height, shape (pointed or flat-topped mesas) and colour.
// They are unlit (their camera-facing sides would mostly sit in shade): each facet's
// shade is baked into the vertex colours from a fixed light direction. The scene
// fog would hide them, so its colour is mixed in at a fixed share instead (the
// shader's fog step is replaced), and they dim with the fog's brightness at night.
const SEG = 144 // around the ring
// Rows from the front foot to the back: [radius m, height as a share of the peak, plus m].
const ROWS = [
  [690, 0, -70],
  [718, 0.48, 0],
  [748, 1, 0],
  [810, 0.25, 0],
]
const HAZE = 0.38 // share of the fog colour over the mountains
const LIGHT = [0.45, 0.75, 0.48] // facet shading: direction the light comes from (normalised below)
const SHADE = [0.62, 0.38] // facet brightness = a + b * max(0, n . light)
const DAY_LUMA = 0.55 // fog luminance at or above which the mountains are at full brightness
const REBUILD = 6 // m the camera moves before the heights are resampled
const O = WORKSHOP.origin
const PEAK_R = ROWS[2][0]
const LN = Math.hypot(...LIGHT)
const LX = LIGHT[0] / LN
const LY = LIGHT[1] / LN
const LZ = LIGHT[2] / LN

// Value noise (seeded), smooth between lattice points; fbm of three octaves in ~[-1, 1].
function lattice(ix, iz) {
  let h = Math.imul(ix, 1103515245) + Math.imul(iz, 2654435761) + 977
  h = Math.imul(h ^ (h >>> 15), 2246822519)
  h ^= h >>> 13
  return ((h >>> 0) / 4294967295) * 2 - 1
}
function vnoise(x, z) {
  const ix = Math.floor(x)
  const iz = Math.floor(z)
  let fx = x - ix
  let fz = z - iz
  fx = fx * fx * (3 - 2 * fx)
  fz = fz * fz * (3 - 2 * fz)
  const a = lattice(ix, iz)
  const b = lattice(ix + 1, iz)
  const c = lattice(ix, iz + 1)
  const d = lattice(ix + 1, iz + 1)
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz
}
const fbm = (x, z) => vnoise(x, z) * 0.6 + vnoise(x * 2.3 + 7, z * 2.3) * 0.28 + vnoise(x * 5.1, z * 5.1 + 3) * 0.12

// Shape 0..1 of the ridge at route (x, z): pointed peaks, or mesas (flat tops, steep sides).
function shape(x, z, mesa) {
  const m = 0.5 + 0.62 * fbm(x / 520, z / 520)
  const peaks = Math.pow(Math.max(0, m), 1.7) * 1.35
  const t = Math.min(1, Math.max(0, (m - 0.42) / 0.12))
  const flat = t * t * (3 - 2 * t) * 0.72 + m * 0.18
  return peaks + (flat - peaks) * mesa
}

export function buildMountains(scene) {
  // Non-indexed quads (two triangles) between rows, so flat shading gives clean facets.
  const quads = SEG * (ROWS.length - 1)
  const geo = new BufferGeometry()
  const pos = new Float32Array(quads * 6 * 3)
  const col = new Float32Array(quads * 6 * 3)
  geo.setAttribute('position', new BufferAttribute(pos, 3))
  geo.setAttribute('color', new BufferAttribute(col, 3))
  const mat = new MeshBasicMaterial({ vertexColors: true })
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <fog_fragment>', `#ifdef USE_FOG
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, ${HAZE.toFixed(3)});
#endif`)
  }
  const mesh = new Mesh(geo, mat)
  mesh.frustumCulled = false
  mesh.renderOrder = -1 // after the sky, before everything else
  mesh.userData.followsFocus = true // update() re-places it; origin shifts skip it
  scene.add(mesh)

  // Per ring column: [x, y, z] of every row, recomputed on rebuild.
  const grid = new Float32Array(SEG * ROWS.length * 3)
  const shade = new Float32Array(SEG * 3)
  const rgb = [0, 0, 0]
  let lastX = Infinity
  let lastZ = Infinity

  function rebuild(rx, rz) {
    for (let s = 0; s < SEG; s++) {
      const a = (s / SEG) * Math.PI * 2
      const sx = Math.sin(a)
      const sz = Math.cos(a)
      // Sample the place on the ring's crest in route space.
      const px = rx + sx * PEAK_R
      const pz = rz + sz * PEAK_R
      const h = 25 + areaNum(pz, 'peakH') * shape(px, pz, areaNum(pz, 'mesa'))
      const jag = 0.85 + 0.3 * vnoise(px / 90, pz / 90)
      for (let r = 0; r < ROWS.length; r++) {
        const [rad, k, plus] = ROWS[r]
        const o = (s * ROWS.length + r) * 3
        grid[o] = sx * rad
        grid[o + 1] = h * k * (r === 1 ? jag : 1) + plus
        grid[o + 2] = sz * rad
      }
      // The area's colour, varied a little.
      areaRGB(pz, 'peakRGB', rgb)
      const v = 0.92 + 0.16 * vnoise(px / 400, pz / 400)
      shade[s * 3] = rgb[0] * v
      shade[s * 3 + 1] = rgb[1] * v
      shade[s * 3 + 2] = rgb[2] * v
    }
    let o = 0
    const put = (s, r) => {
      const g = ((s % SEG) * ROWS.length + r) * 3
      pos[o] = grid[g]
      pos[o + 1] = grid[g + 1]
      pos[o + 2] = grid[g + 2]
      const c = (s % SEG) * 3
      col[o] = shade[c]
      col[o + 1] = shade[c + 1]
      col[o + 2] = shade[c + 2]
      o += 3
      // Each triangle's last vertex: shade the triangle by its facet normal.
      if ((o / 3) % 3 === 0) {
        const t = o - 9
        const ax = pos[t + 3] - pos[t], ay = pos[t + 4] - pos[t + 1], az = pos[t + 5] - pos[t + 2]
        const bx = pos[t + 6] - pos[t], by = pos[t + 7] - pos[t + 1], bz = pos[t + 8] - pos[t + 2]
        const nx = ay * bz - az * by
        const ny = az * bx - ax * bz
        const nz = ax * by - ay * bx
        const d = Math.max(0, (nx * LX + ny * LY + nz * LZ) / (Math.hypot(nx, ny, nz) || 1))
        const f = SHADE[0] + SHADE[1] * d
        for (let k = t; k < o; k++) col[k] *= f
      }
    }
    for (let s = 0; s < SEG; s++) {
      for (let r = 0; r < ROWS.length - 1; r++) {
        // Faces point in toward the camera (the ring's centre).
        put(s, r)
        put(s, r + 1)
        put(s + 1, r)
        put(s + 1, r)
        put(s, r + 1)
        put(s + 1, r + 1)
      }
    }
    geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true
  }

  return {
    mesh,
    // cameraPos: scene coords. Re-centres the ring and resamples it when the camera has moved.
    update(cameraPos) {
      mesh.position.set(cameraPos.x, cameraPos.y - 18, cameraPos.z)
      const f = scene.fog.color
      mat.color.setScalar(Math.min(1, (0.2126 * f.r + 0.7152 * f.g + 0.0722 * f.b) / DAY_LUMA))
      const rx = cameraPos.x - O.x + origin.x
      const rz = cameraPos.z - O.z + origin.z
      if (Math.hypot(rx - lastX, rz - lastZ) < REBUILD) return
      lastX = rx
      lastZ = rz
      rebuild(rx, rz)
    },
  }
}
