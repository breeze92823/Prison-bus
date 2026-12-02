import {
  AdditiveBlending,
  BufferGeometry,
  CanvasTexture,
  Color,
  Float32BufferAttribute,
  NormalBlending,
  Points,
  ShaderMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three'
import { mulberry32, paintSoftDot, paintSparkle } from '../textures.js'

// GPU particle emitters. Every particle's motion is a closed-form function of
// time and its own random seed, evaluated in the vertex shader, so emitters
// cost no CPU work per frame and allocate nothing: the only per-frame update
// is one time uniform. Quality scales particle counts through setDrawRange,
// so lowering it never restarts or pops the particles that stay.
//
// Natural look: each particle gets its own lifetime offset (no synchronised
// puffs), size/brightness ease in and out (no popping), a gentle per-particle
// sway, and burst emitters (teleport flashes) are one-shots restarted by time.

const vertex = /* glsl */ `
  attribute vec4 seed;
  uniform float uTime;
  uniform float uLife;
  uniform float uStart; // burst emitters: start time (-1 = looping)
  uniform vec3 uOrigin;
  uniform vec3 uSpread;
  uniform vec3 uVel;
  uniform vec3 uVelRand;
  uniform float uGravity;
  uniform float uSway;
  uniform float uSize;
  uniform float uPx;
  varying float vAlpha;
  varying float vT;
  void main() {
    float age;
    if (uStart >= 0.0) {
      age = uTime - uStart - seed.w * 0.15 * uLife;
      if (age < 0.0 || age > uLife) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vAlpha = 0.0; return; }
    } else {
      age = mod(uTime + seed.w * uLife, uLife);
    }
    float t = age / uLife;
    vec3 p = uOrigin + (seed.xyz - 0.5) * uSpread;
    vec3 v = uVel + (seed.zxy - 0.5) * 2.0 * uVelRand;
    p += v * age;
    p.y += 0.5 * uGravity * age * age;
    p.x += sin(age * 1.7 + seed.x * 12.0) * uSway;
    p.z += cos(age * 1.3 + seed.y * 12.0) * uSway;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    float s = uSize * (0.6 + seed.y * 0.8) * (1.0 - 0.5 * t);
    gl_PointSize = max(s * uPx / -mv.z, 0.0);
    vAlpha = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.55, 1.0, t));
    vT = t;
  }`

const fragment = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform float uIntensity;
  varying float vAlpha;
  varying float vT;
  void main() {
    vec4 tex = texture2D(uMap, gl_PointCoord);
    float a = tex.a * vAlpha;
    if (a < 0.01) discard;
    vec3 c = mix(uColorA, uColorB, vT) * uIntensity;
    gl_FragColor = vec4(c * tex.rgb, a);
  }`

let dotTex = null
let sparkTex = null
function tex(kind) {
  if (kind === 'sparkle') {
    if (!sparkTex) {
      sparkTex = new CanvasTexture(paintSparkle(64))
      sparkTex.colorSpace = SRGBColorSpace
    }
    return sparkTex
  }
  if (!dotTex) {
    dotTex = new CanvasTexture(paintSoftDot(64))
    dotTex.colorSpace = SRGBColorSpace
  }
  return dotTex
}

const emitters = []
let density = 1
let pxScale = 500
let bloomOn = false

// opts: count, life, origin, spread, vel, velRand, gravity, sway, size (m), colorA, colorB,
// map 'dot' | 'sparkle', additive, burst (one-shot, call .fire()), glow (HDR multiplier with bloom).
export function createEmitter(scene, o) {
  const rand = mulberry32(o.seed ?? emitters.length * 97 + 13)
  const seeds = new Float32Array(o.count * 4)
  for (let i = 0; i < seeds.length; i++) seeds[i] = rand()
  const geo = new BufferGeometry()
  geo.setAttribute('seed', new Float32BufferAttribute(seeds, 4))
  // Positions are computed in the shader; a dummy attribute keeps three.js happy.
  geo.setAttribute('position', new Float32BufferAttribute(new Float32Array(o.count * 3), 3))
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    transparent: true,
    depthWrite: false,
    blending: o.additive === false ? NormalBlending : AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uLife: { value: o.life ?? 2 },
      uStart: { value: o.burst ? -1000 : -1 },
      uOrigin: { value: new Vector3(o.origin.x, o.origin.y, o.origin.z) },
      uSpread: { value: new Vector3(...(o.spread ?? [1, 1, 1])) },
      uVel: { value: new Vector3(...(o.vel ?? [0, 1, 0])) },
      uVelRand: { value: new Vector3(...(o.velRand ?? [0.3, 0.3, 0.3])) },
      uGravity: { value: o.gravity ?? 0 },
      uSway: { value: o.sway ?? 0.2 },
      uSize: { value: o.size ?? 0.3 },
      uPx: { value: pxScale },
      uMap: { value: tex(o.map) },
      uColorA: { value: new Color(o.colorA ?? '#ffffff') },
      uColorB: { value: new Color(o.colorB ?? o.colorA ?? '#ffffff') },
      uIntensity: { value: 1 },
    },
  })
  const points = new Points(geo, material)
  points.frustumCulled = false // positions live in the shader; the bounding sphere would be wrong
  points.renderOrder = 10
  scene.add(points)
  const e = {
    points,
    count: o.count,
    glow: o.glow ?? 1,
    burst: !!o.burst,
    fire(x, y, z) {
      if (x !== undefined) material.uniforms.uOrigin.value.set(x, y, z)
      material.uniforms.uStart.value = material.uniforms.uTime.value
    },
  }
  emitters.push(e)
  applyDensity(e)
  return e
}

function applyDensity(e) {
  e.points.geometry.setDrawRange(0, Math.max(1, Math.floor(e.count * density)))
  e.points.material.uniforms.uIntensity.value = bloomOn ? e.glow : Math.min(e.glow, 1.1)
}

// Called on quality change: fraction of particles drawn, bloom on/off, and the
// pixel scale (drawing-buffer height / (2 tan(fov/2))) that sizes points in metres.
export function configureParticles(preset, bufferHeight, fovDeg) {
  density = preset.particles
  bloomOn = !!preset.bloom
  pxScale = bufferHeight / (2 * Math.tan((fovDeg * Math.PI) / 360))
  for (const e of emitters) {
    e.points.material.uniforms.uPx.value = pxScale
    applyDensity(e)
  }
}

export function updateParticles(time) {
  for (const e of emitters) e.points.material.uniforms.uTime.value = time
}
