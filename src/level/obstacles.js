// Solid things the bus can hit off the road, registered by whatever builds them:
// chunks.js (trees, cacti, big rocks) and roadside.js (utility poles) for each loaded
// chunk. Pure data (route space), so trip.js can ask without touching the meshes.
// Bushes and grass are not here: the bus rolls over them.
const byChunk = new Map() // chunk index -> Float32Array-ish list [x, z, r, ...]
const CELL = 64 // m, grid cell for lookups
const grid = new Map() // "cx|cz" -> array of [x, z, r]

const key = (cx, cz) => cx * 100003 + cz

function addToGrid(x, z, r, chunk) {
  const k = key(Math.floor(x / CELL), Math.floor(z / CELL))
  let list = grid.get(k)
  if (!list) grid.set(k, (list = []))
  list.push(x, z, r, chunk)
}

// Replaces chunk i's obstacles of one source ('trees', 'poles') with `list` [x, z, r, ...].
export function setObstacles(i, source, list) {
  const id = i * 4 + (source === 'trees' ? 0 : 1)
  clearId(id)
  byChunk.set(id, list.slice())
  for (let k = 0; k < list.length; k += 3) addToGrid(list[k], list[k + 1], list[k + 2], id)
}
function clearId(id) {
  const old = byChunk.get(id)
  if (!old) return
  byChunk.delete(id)
  for (let k = 0; k < old.length; k += 3) {
    const g = grid.get(key(Math.floor(old[k] / CELL), Math.floor(old[k + 1] / CELL)))
    if (!g) continue
    for (let j = g.length - 4; j >= 0; j -= 4) if (g[j + 3] === id) g.splice(j, 4)
  }
}
// Chunk i unloaded: forget its obstacles.
export function clearObstacles(i) {
  clearId(i * 4)
  clearId(i * 4 + 1)
}

// Is route (x, z) inside an obstacle (pad m added to its radius)?
export function obstacleAt(x, z, pad = 0) {
  const cx = Math.floor(x / CELL)
  const cz = Math.floor(z / CELL)
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      const g = grid.get(key(cx + dx, cz + dz))
      if (!g) continue
      for (let j = 0; j < g.length; j += 4) {
        const r = g[j + 2] + pad
        const ex = x - g[j]
        const ez = z - g[j + 1]
        if (ex * ex + ez * ez < r * r) return true
      }
    }
  }
  return false
}

// Does any obstacle stand inside the bus's footprint? Centre (x, z) route space, heading
// h (forward = (sin h, cos h)), from `a0` to `a1` m along it and `half` m either side.
// Returns the obstacle's along / across in the bus frame (into out) or null.
export function obstacleInRect(x, z, h, a0, a1, half, out) {
  const fx = Math.sin(h)
  const fz = Math.cos(h)
  const reach = Math.max(-a0, a1) + half
  const c0x = Math.floor((x - reach) / CELL)
  const c1x = Math.floor((x + reach) / CELL)
  const c0z = Math.floor((z - reach) / CELL)
  const c1z = Math.floor((z + reach) / CELL)
  for (let cx = c0x; cx <= c1x; cx++) {
    for (let cz = c0z; cz <= c1z; cz++) {
      const g = grid.get(key(cx, cz))
      if (!g) continue
      for (let j = 0; j < g.length; j += 4) {
        const ex = g[j] - x
        const ez = g[j + 1] - z
        const r = g[j + 2]
        const along = ex * fx + ez * fz
        const across = ex * fz - ez * fx // + = the bus's +X side
        if (along > a0 - r && along < a1 + r && Math.abs(across) < half + r) {
          if (out) {
            out.along = along
            out.across = across
          }
          return out || true
        }
      }
    }
  }
  return null
}
