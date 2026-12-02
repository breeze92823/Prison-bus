import { BoxGeometry, ConeGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial, Object3D, Shape, ShapeGeometry } from 'three'
import { REPAIR } from '../config.js'
import { neon } from '../propkit.js'

// The tutorial guide (repair.js, tutorial.js): a scrolling trail of yellow chevrons on
// the floor from the player to the target, routed round the yard's obstacles (a tiny
// Dijkstra over fixed nodes; anywhere the straight line is clear it is used), plus a
// bobbing arrow over the target. Set-local coordinates (the workshop root).

// Obstacles the trail routes around (set-local AABBs: x0, z0, x1, z1), grown by
// about the player's radius.
const BLOCKS = [
  [-11.0, -5.0, -3.0, 21.0], // the wreck / the ride bus
  [-18.4, -0.5, -12.0, 0.6], // front wall left of the bay
  [-2.0, -0.5, 18.4, 0.6], // front wall right of the bay
  [-18.4, -26.4, -17.4, 0.6], // side walls
  [17.4, -26.4, 18.4, 0.6],
  [-15.1, -25.8, -5.9, -24.0], // racks
  [-17.6, -22.7, -15.5, -14.4], // chest + bench
  [6.3, -23.1, 9.1, -20.5], // hoist + engine pallet
  [3.4, 11.2, 5.6, 12.8], // tool cart
]
// Route nodes: the two lanes beside the wreck (in the bay), behind it, in front of it,
// the parts corner, the yard, the scrapyard, the gate.
const NODES = [
  [-2.2, 1.5], [-2.2, -7], [-11.8, -7], [-11.8, 1.5], [-2.2, 22.5], [-11.8, 22.5], [-7, 23], [4, -7], [4, 3], [-16, 12],
  [12, 6], [18, 28], [-7, 40],
]

function segmentHits(ax, az, bx, bz, [x0, z0, x1, z1]) {
  // Slab test of segment a->b against the box.
  let t0 = 0
  let t1 = 1
  const dx = bx - ax
  const dz = bz - az
  for (const [p, d, lo, hi] of [[ax, dx, x0, x1], [az, dz, z0, z1]]) {
    if (Math.abs(d) < 1e-6) {
      if (p < lo || p > hi) return false
    } else {
      let ta = (lo - p) / d
      let tb = (hi - p) / d
      if (ta > tb) [ta, tb] = [tb, ta]
      t0 = Math.max(t0, ta)
      t1 = Math.min(t1, tb)
      if (t0 > t1) return false
    }
  }
  return true
}
const clear = (ax, az, bx, bz) => !BLOCKS.some((b) => segmentHits(ax, az, bx, bz, b))
const NODE_VIS = NODES.map((a) => NODES.map((b) => a !== b && clear(a[0], a[1], b[0], b[1])))

export function createGuide(root) {
  const R = REPAIR.guide
  const shape = new Shape()
  shape.moveTo(-0.42, -0.16)
  shape.lineTo(0, 0.22)
  shape.lineTo(0.42, -0.16)
  shape.lineTo(0.42, -0.4)
  shape.lineTo(0, -0.02)
  shape.lineTo(-0.42, -0.4)
  shape.closePath()
  const chevGeo = new ShapeGeometry(shape).rotateX(-Math.PI / 2).rotateY(Math.PI).scale(0.75, 1, 0.75)
  const chevMat = new MeshBasicMaterial({ color: '#ffc83a', transparent: true, opacity: 0.92, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
  const chevrons = new InstancedMesh(chevGeo, chevMat, R.chevrons)
  chevrons.count = 0
  chevrons.frustumCulled = false
  chevrons.renderOrder = 3
  root.add(chevrons)
  const beacon = new Group()
  const arrowMat = neon('#ffd23a', 2.6)
  const tip = new Mesh(new ConeGeometry(0.32, 0.5, 4), arrowMat)
  tip.rotation.x = Math.PI
  const shaft = new Mesh(new BoxGeometry(0.16, 0.45, 0.16), arrowMat)
  shaft.position.y = 0.45
  beacon.add(tip, shaft)
  beacon.scale.setScalar(0.8)
  root.add(beacon)

  const target = { x: 0, z: 0, y: 0, has: false, floor: 0.065 }
  const from = { x: 0, z: 0 }
  const route = new Float32Array(2 * (NODES.length + 2))
  let routeLen = 0
  const e3 = new Object3D()
  const dist = new Float32Array(NODES.length + 2)
  const prev = new Int8Array(NODES.length + 2)
  const used = new Uint8Array(NODES.length + 2)

  // Shortest route from the player to the target through NODES.
  function computeRoute() {
    const n = NODES.length
    const S = n
    const T = n + 1
    const px = (i) => (i === S ? from.x : i === T ? target.x : NODES[i][0])
    const pz = (i) => (i === S ? from.z : i === T ? target.z : NODES[i][1])
    const vis = (a, b) => (a < n && b < n ? NODE_VIS[a][b] : clear(px(a), pz(a), px(b), pz(b)))
    dist.fill(Infinity)
    prev.fill(-1)
    used.fill(0)
    dist[S] = 0
    for (let k = 0; k < n + 2; k++) {
      let u = -1
      for (let i = 0; i < n + 2; i++) if (!used[i] && (u < 0 || dist[i] < dist[u])) u = i
      if (u < 0 || dist[u] === Infinity || u === T) break
      used[u] = 1
      for (let v = 0; v < n + 2; v++) {
        if (used[v] || v === u || !vis(u, v)) continue
        const d = dist[u] + Math.hypot(px(u) - px(v), pz(u) - pz(v))
        if (d < dist[v]) {
          dist[v] = d
          prev[v] = u
        }
      }
    }
    let count = 0
    const order = []
    if (dist[T] === Infinity) order.push(T, S)
    else for (let i = T; i >= 0; i = prev[i]) order.push(i)
    for (let i = order.length - 1; i >= 0; i--) {
      route[count * 2] = px(order[i])
      route[count * 2 + 1] = pz(order[i])
      count++
    }
    routeLen = count
  }

  function layChevrons(time) {
    const { spacing, speed, chevrons: max } = R
    let placed = 0
    let along = 1.0 - ((time * speed) % spacing) // start a little ahead of the player, scrolling forward
    let walked = 0
    for (let i = 0; i < routeLen - 1 && placed < max; i++) {
      const ax = route[i * 2]
      const az = route[i * 2 + 1]
      const dx = route[i * 2 + 2] - ax
      const dz = route[i * 2 + 3] - az
      const len = Math.hypot(dx, dz)
      if (len < 1e-3) continue
      const yaw = Math.atan2(dx, dz)
      while (along - walked <= len && placed < max) {
        const t = along - walked
        const toEnd = len - t + (i < routeLen - 2 ? 99 : 0) // only fade at the very end
        const s = Math.min(1, (along - 0.6) / 0.5, toEnd / 0.6)
        if (s > 0.05) {
          e3.position.set(ax + (dx * t) / len, target.floor, az + (dz * t) / len)
          e3.rotation.set(0, yaw, 0)
          e3.scale.setScalar(s)
          e3.updateMatrix()
          chevrons.setMatrixAt(placed++, e3.matrix)
        }
        along += spacing
      }
      walked += len
    }
    chevrons.count = placed
    chevrons.instanceMatrix.needsUpdate = true
  }

  let routeTimer = 0
  return {
    // Where to walk (sx, sz: the floor point the trail ends at) and where the arrow hangs (bx, by, bz).
    // floor: the trail's height (it follows the ground the target stands on).
    set(sx, sz, bx, by, bz, floor = 0.065) {
      target.has = true
      target.x = sx
      target.z = sz
      target.y = by
      target.floor = floor
      beacon.position.set(bx, by, bz)
    },
    clear() {
      target.has = false
    },
    get has() {
      return target.has
    },
    // Re-route now (the target changed).
    poke() {
      routeTimer = 0
    },
    // Per frame: (px, pz) = the player's set-local feet; show = draw the trail and arrow,
    // trail = also lay chevrons (off when the player is inside the bus, say).
    update(dt, time, px, pz, show, trail = true) {
      from.x = px
      from.z = pz
      if ((routeTimer -= dt) <= 0) {
        routeTimer = 0.2
        if (target.has) computeRoute()
      }
      beacon.visible = show && target.has
      chevrons.visible = beacon.visible && trail
      if (chevrons.visible) layChevrons(time)
      if (beacon.visible) {
        beacon.position.y = target.y + Math.sin(time * 3) * 0.15
        beacon.rotation.y = time * 1.5
      }
    },
    hide() {
      chevrons.visible = beacon.visible = false
    },
  }
}
