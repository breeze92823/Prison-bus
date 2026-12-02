import {
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  DodecahedronGeometry,
  IcosahedronGeometry,
  SphereGeometry,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { TRIP, WORKSHOP } from '../config.js'
import { mulberry32 } from '../textures.js'
import { canvasTexture, mat } from '../lobby/kit.js'
import { centerX, roadEnd } from './routepath.js'
import { createStreamer } from './chunks.js'
import { areaLabel, areaNum, areaRGB } from './areas.js'

// The road from the workshop gate to the prison: a winding two-lane road, guard
// rails, rolling land, the area's plants, distance gantries at the checkpoints and the prison
// compound at the end. It is streamed in chunks around the bus (chunks.js); this
// module owns the shared materials, textures and geometries the chunks use.
// Built in the workshop's local frame (the root sits at WORKSHOP.origin), so
// trip.js works in the same numbers. The road runs along +Z; `centerX(z)` is its
// centreline (path math: routepath.js).
const O = WORKSHOP.origin
export { centerX, roadEnd }

// Worn two-lane asphalt, one repeat per 64 m of road (chunks.js ROAD_TILE): darker
// tyre tracks in each lane's wheel paths, an oil streak down each lane, patched
// repairs, cracks and tar-sealed joints, gravel shoulders with a ragged edge. The
// lane paint is geometry (roadside.js), so it is not in here. Everything that
// crosses the top or bottom edge is drawn twice so the repeat has no seam.
// A bare dead tree: a leaning trunk and a few forked branches (trunk material).
function deadTreeGeometry() {
  const parts = [new CylinderGeometry(0.16, 0.3, 4.2, 6).translate(0, 2.1, 0)]
  for (const [y, len, ry, rz] of [[2.4, 1.8, 0.4, 0.9], [3.1, 1.5, 2.6, -0.85], [3.7, 1.2, 4.4, 0.7], [1.8, 1.1, 5.5, -1.0]]) {
    parts.push(new CylinderGeometry(0.05, 0.11, len, 5).translate(0, len / 2, 0).rotateZ(rz).rotateY(ry).translate(0, y, 0))
  }
  return mergeGeometries(parts)
}

// A saguaro: a ribbed column with two arms that turn up, rounded tops.
function cactusGeometry() {
  const parts = [new CylinderGeometry(0.34, 0.38, 4.4, 8).translate(0, 2.2, 0), new SphereGeometry(0.34, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 4.4, 0)]
  for (const [s, y, up] of [[1, 1.9, 1.4], [-1, 2.6, 1.1]]) {
    parts.push(new CylinderGeometry(0.2, 0.2, 0.8, 6).rotateZ(Math.PI / 2).translate(s * 0.7, y, 0))
    parts.push(new CylinderGeometry(0.22, 0.22, up, 6).translate(s * 1.05, y + up / 2 - 0.1, 0))
    parts.push(new SphereGeometry(0.22, 6, 3, 0, Math.PI * 2, 0, Math.PI / 2).translate(s * 1.05, y + up - 0.1, 0))
  }
  return mergeGeometries(parts)
}

// A pothole decal (route.js shared, chunks.js lays one per hole on the road): a ragged
// dark hole with a crumbled lighter rim and cracks running out, transparent outside.
// The hole fills HOLE_IN of the quad's half-width (chunks.js scales the quad to match).
const HOLE_IN = 0.74
function potholeTexture() {
  return canvasTexture(256, 256, (ctx, w) => {
    const rand = mulberry32(911)
    const c = w / 2
    const R = c * HOLE_IN
    const blob = (k, wob) => {
      ctx.beginPath()
      for (let n = 0; n <= 48; n++) {
        const a = (n / 48) * Math.PI * 2
        const rr = R * k * (1 + 0.12 * Math.sin(3 * a) + 0.06 * Math.sin(5 * a) + (rand() - 0.5) * wob)
        const x = c + Math.cos(a) * rr
        const y = c + Math.sin(a) * rr
        if (n === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.closePath()
    }
    // Cracks running out from the rim into the tarmac.
    ctx.strokeStyle = 'rgba(28,28,30,0.75)'
    ctx.lineCap = 'round'
    for (let k = 0; k < 9; k++) {
      let a = rand() * Math.PI * 2
      let rr = R * 0.95
      ctx.lineWidth = 1.2 + rand() * 1.8
      ctx.beginPath()
      ctx.moveTo(c + Math.cos(a) * rr, c + Math.sin(a) * rr)
      const steps = 3 + Math.floor(rand() * 4)
      for (let j = 0; j < steps; j++) {
        a += (rand() - 0.5) * 0.5
        rr += (c - R) * (0.15 + rand() * 0.25)
        ctx.lineTo(c + Math.cos(a) * Math.min(rr, c - 3), c + Math.sin(a) * Math.min(rr, c - 3))
      }
      ctx.stroke()
    }
    // Crumbled rim: broken lighter asphalt round the edge.
    blob(1.1, 0.1)
    ctx.fillStyle = 'rgba(112,110,106,0.85)'
    ctx.fill()
    for (let k = 0; k < 70; k++) {
      const a = rand() * Math.PI * 2
      const rr = R * (0.92 + rand() * 0.22)
      ctx.fillStyle = rand() < 0.5 ? 'rgba(140,136,128,0.9)' : 'rgba(60,60,62,0.9)'
      const sz = 2 + rand() * 5
      ctx.fillRect(c + Math.cos(a) * rr - sz / 2, c + Math.sin(a) * rr - sz / 2, sz, sz)
    }
    // The hole: a dark shadowed wall into a gravelly floor.
    blob(1, 0.06)
    const g = ctx.createRadialGradient(c + R * 0.12, c + R * 0.1, R * 0.1, c, c, R)
    g.addColorStop(0, '#3c3b39')
    g.addColorStop(0.6, '#2a2a2b')
    g.addColorStop(0.88, '#151516')
    g.addColorStop(1, '#0d0d0e')
    ctx.fillStyle = g
    ctx.fill()
    ctx.save()
    ctx.clip()
    for (let k = 0; k < 260; k++) {
      const a = rand() * Math.PI * 2
      const rr = Math.sqrt(rand()) * R * 0.85
      const v = 60 + Math.floor(rand() * 70)
      ctx.fillStyle = `rgba(${v},${v - 4},${v - 10},${0.5 + rand() * 0.5})`
      const sz = 1 + rand() * 3.5
      ctx.fillRect(c + Math.cos(a) * rr, c + Math.sin(a) * rr, sz, sz * (0.6 + rand() * 0.6))
    }
    // The near wall in shadow, the far wall catching light.
    const wall = ctx.createLinearGradient(c, c - R, c, c + R)
    wall.addColorStop(0, 'rgba(0,0,0,0.55)')
    wall.addColorStop(0.35, 'rgba(0,0,0,0)')
    wall.addColorStop(0.8, 'rgba(0,0,0,0)')
    wall.addColorStop(1, 'rgba(120,118,112,0.35)')
    ctx.fillStyle = wall
    ctx.fillRect(0, 0, w, w)
    ctx.restore()
  })
}

function roadTexture() {
  const tex = canvasTexture(256, 1024, (ctx, w, h) => {
    const rand = mulberry32(5)
    const half = TRIP.roadHalf + TRIP.shoulder
    const px = w / (2 * half) // px per metre across
    const X = (m) => w / 2 + m * px // metres from the centreline -> px
    const K = TRIP.roadHalf / 4
    const wrap = (y, draw) => {
      draw(y)
      draw(y - h)
      draw(y + h)
    }
    ctx.fillStyle = '#4b4d52'
    ctx.fillRect(0, 0, w, h)
    // Broad tone drift (older, greyer stretches).
    for (let i = 0; i < 7; i++) {
      const y = rand() * h
      const r = 60 + rand() * 160
      const lighter = rand() < 0.5
      wrap(y, (yy) => {
        const g = ctx.createRadialGradient(X(0), yy, 0, X(0), yy, r)
        g.addColorStop(0, lighter ? 'rgba(150,150,150,0.07)' : 'rgba(0,0,0,0.08)')
        g.addColorStop(1, 'rgba(0,0,0,0)')
        ctx.fillStyle = g
        ctx.fillRect(0, yy - r, w, r * 2)
      })
    }
    // Aggregate speckle.
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.1)'
      ctx.fillRect(rand() * w, rand() * h, 1 + rand(), 1 + rand())
    }
    // Wheel paths (darker, smoother) and the oil streak between them, both lanes.
    for (const lane of [-1, 1]) {
      const c = lane * TRIP.roadHalf * 0.5
      for (const s of [-1, 1]) {
        const g = ctx.createLinearGradient(X(c + s * 0.95 * K - 0.45 * K), 0, X(c + s * 0.95 * K + 0.45 * K), 0)
        g.addColorStop(0, 'rgba(20,20,24,0)')
        g.addColorStop(0.5, 'rgba(20,20,24,0.16)')
        g.addColorStop(1, 'rgba(20,20,24,0)')
        ctx.fillStyle = g
        ctx.fillRect(X(c + s * 0.95 * K - 0.45 * K), 0, 0.9 * K * px, h)
      }
      const g = ctx.createLinearGradient(X(c - 0.3 * K), 0, X(c + 0.3 * K), 0)
      g.addColorStop(0, 'rgba(10,10,14,0)')
      g.addColorStop(0.5, 'rgba(10,10,14,0.1)')
      g.addColorStop(1, 'rgba(10,10,14,0)')
      ctx.fillStyle = g
      ctx.fillRect(X(c - 0.3 * K), 0, 0.6 * K * px, h)
    }
    // Patched repairs: fresh darker asphalt with a lighter seam.
    for (let i = 0; i < 4; i++) {
      const lane = rand() < 0.5 ? -1 : 1
      const pw = (0.8 + rand() * 1.4) * K * px
      const x0 = X(lane * TRIP.roadHalf * (0.2 + rand() * 0.5)) - pw / 2
      const ph = (1 + rand() * 3) * K * (h / 64)
      const y = rand() * h
      wrap(y, (yy) => {
        ctx.fillStyle = 'rgba(38,39,43,0.45)'
        ctx.fillRect(x0, yy, pw, ph)
        ctx.strokeStyle = 'rgba(120,120,118,0.35)'
        ctx.lineWidth = 1.5
        ctx.strokeRect(x0, yy, pw, ph)
      })
    }
    // Cracks: short wandering lines, some branching.
    const crack = (x, y, len, ang, width) => {
      // The walk is drawn up front so the wrapped copies are identical.
      const pts = [0, 0]
      let a = ang
      for (let k = 0; k < len; k++) {
        a += (rand() - 0.5) * 0.9
        pts.push(pts[pts.length - 2] + Math.cos(a) * 4, pts[pts.length - 1] + Math.sin(a) * 4)
      }
      wrap(y, (yy) => {
        ctx.strokeStyle = 'rgba(22,22,26,0.42)'
        ctx.lineWidth = width
        ctx.beginPath()
        for (let k = 0; k < pts.length; k += 2) ctx.lineTo(x + pts[k], yy + pts[k + 1])
        ctx.stroke()
      })
    }
    for (let i = 0; i < 26; i++) {
      const x = X((rand() * 2 - 1) * TRIP.roadHalf * 0.95)
      const y = rand() * h
      const a = rand() < 0.6 ? Math.PI / 2 + (rand() - 0.5) * 0.6 : rand() * Math.PI * 2
      crack(x, y, 5 + Math.floor(rand() * 12), a, 1 + rand() * 0.6)
      if (rand() < 0.4) crack(x, y, 4 + Math.floor(rand() * 8), rand() * Math.PI * 2, 1)
    }
    // Tar-sealed joint down the middle in places (glossy black, wavy).
    for (let i = 0; i < 3; i++) {
      const y = rand() * h
      const len = 80 + rand() * 200
      wrap(y, (yy) => {
        ctx.strokeStyle = 'rgba(12,12,14,0.55)'
        ctx.lineWidth = 2.5
        ctx.beginPath()
        for (let k = 0; k <= len; k += 6) ctx.lineTo(X(0.55 * K) + Math.sin(k * 0.08 + i) * 2, yy + k)
        ctx.stroke()
      })
    }
    // Gravel shoulders with a ragged tarmac edge.
    const edge = TRIP.roadHalf * px
    for (const s of [-1, 1]) {
      const x0 = s < 0 ? 0 : w / 2 + edge
      ctx.fillStyle = '#8a7e69'
      ctx.fillRect(x0, 0, w / 2 - edge, h)
      for (let i = 0; i < 1800; i++) {
        ctx.fillStyle = ['rgba(60,52,40,0.35)', 'rgba(190,180,160,0.35)', 'rgba(110,100,85,0.4)'][i % 3]
        ctx.fillRect(x0 + rand() * (w / 2 - edge), rand() * h, 1 + rand() * 2, 1 + rand() * 2)
      }
      ctx.fillStyle = '#4b4d52'
      for (let y = 0; y < h; y += 4) {
        const bite = rand() * 3 + (rand() < 0.08 ? rand() * 6 : 0)
        ctx.fillRect(s < 0 ? w / 2 - edge - bite : w / 2 + edge, y, bite, 4)
      }
    }
  })
  tex.wrapS = tex.wrapT = RepeatWrapping
  tex.anisotropy = 8
  return tex
}

// Neutral (grey) ground detail: the land's vertex colours give it its hue per area
// (grass, sand, dry grass), so one texture serves them all. Its mean is about
// chunks.js TEX_MEAN (linear); short strokes read as blades on grass, grain on sand.
function grassTexture() {
  const tex = canvasTexture(128, 128, (ctx, w, h) => {
    const rand = mulberry32(9)
    ctx.fillStyle = '#e8e8e8'
    ctx.fillRect(0, 0, w, h)
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = rand() < 0.5 ? 'rgba(170,170,170,0.5)' : 'rgba(255,255,255,0.45)'
      ctx.fillRect(rand() * w, rand() * h, 1, 2 + rand() * 3)
    }
  })
  tex.wrapS = tex.wrapT = RepeatWrapping
  return tex
}

export function buildRoute(scene, preset) {
  const root = new Group()
  root.position.set(O.x, 0, O.z)
  scene.add(root)

  const trunkGeo = new CylinderGeometry(0.25, 0.4, 3.2, 6).translate(0, 1.6, 0)
  const shared = {
    // Road surface, drawn over the ground with a polygon offset.
    roadMat: new MeshStandardMaterial({ map: roadTexture(), roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    railMat: new MeshStandardMaterial({ color: '#c9ced4', roughness: 0.35, metalness: 0.75, side: DoubleSide }),
    postMat: mat('#8e949c', { roughness: 0.5, metalness: 0.6 }),
    postGeo: new CylinderGeometry(0.07, 0.07, 0.95, 6).translate(0, 0.47, 0),
    grassMat: new MeshLambertMaterial({ map: grassTexture(), vertexColors: true }), // the land grid tints it (steep slopes, patches)
    trunkMat: new MeshLambertMaterial({ color: '#6b4a2e' }),
    leafMat: new MeshStandardMaterial({ roughness: 0.9, flatShading: true }),
    trunkGeo,
    pineGeo: mergeGeometries([0, 1, 2].map((k) => new ConeGeometry(2.6 - k * 0.7, 2.4, 7).translate(0, 3.2 + k * 1.5, 0))),
    roundGeo: mergeGeometries([new IcosahedronGeometry(2.2, 1).translate(-0.4, 4.4, 0.3), new IcosahedronGeometry(1.7, 1).translate(0.9, 5.4, -0.4)]),
    // Area plants (areas.js picks which): white materials, tinted per instance.
    rockMat: new MeshStandardMaterial({ roughness: 0.95, flatShading: true }),
    deadGeo: deadTreeGeometry(),
    cactusGeo: cactusGeometry(),
    bushGeo: mergeGeometries([new IcosahedronGeometry(0.9, 0).scale(1, 0.62, 1).translate(0, 0.42, 0), new IcosahedronGeometry(0.6, 0).scale(1, 0.7, 1).translate(0.65, 0.3, 0.2)]),
    rockGeo: new DodecahedronGeometry(1, 0).scale(1.2, 0.62, 1).translate(0, 0.22, 0),
    // Pothole decals: a unit quad lying flat (chunks.js scales it to each hole).
    potholeGeo: new PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
    holeIn: HOLE_IN,
    potholeMat: new MeshStandardMaterial({ map: potholeTexture(), roughness: 0.95, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }),
  }
  const streamer = createStreamer(root, shared, preset)

  const api = {
    root,
    centerX,
    // focusZ: route-space z to stream around (the bus, or the player on foot).
    update: streamer.update,
    prewarm: streamer.prewarm,
    stats: streamer.stats,
    // The area at route z: its name, and its haze (linear rgb into out; returns how much).
    areaLabel,
    areaHaze(z, out) {
      areaRGB(z, 'hazeRGB', out)
      return areaNum(z, 'hazeK')
    },
    setDetail(p) {
      streamer.setDetail(p)
    },
  }
  api.setDetail(preset)
  return api
}
