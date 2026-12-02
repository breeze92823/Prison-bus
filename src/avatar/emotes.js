// Boxity emotes: the portal owns the wheel; the game plays the picked clip on the standard rig.
// A clip is { len, loop, tracks: { bone: [[t, xDeg, yDeg, zDeg], ...] } }: degrees as deltas over
// the bind pose, XYZ Euler right-multiplied onto the bone's bind quaternion, smoothstep between
// keys. The catalogue is fetched once, so emotes added to Boxity later work without a release.
import { Euler, Quaternion } from 'three'
import { boxityEnv } from '../bloxity.js'

const DEG = Math.PI / 180
const euler = new Euler()
const delta = new Quaternion()

let catalogue = null // Promise<Map(id -> emote)>
function loadEmotes() {
  catalogue ??= fetch(`${boxityEnv().apiUrl}/v1/avatar/emotes`)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      return res.json()
    })
    .then((json) => new Map((json?.emotes ?? []).map((e) => [e.id, e])))
    .catch((err) => {
      console.warn('[emotes] catalogue unavailable', err)
      catalogue = null // try again with the next emote
      return new Map()
    })
  return catalogue
}

// The track's [x, y, z] at time t (clamped outside the key range).
function sample(keys, t, out) {
  let i = 0
  while (i < keys.length - 1 && t > keys[i + 1][0]) i++
  const a = keys[i]
  const b = keys[Math.min(i + 1, keys.length - 1)]
  let s = b[0] > a[0] ? Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0]))) : 0
  s = s * s * (3 - 2 * s)
  for (let j = 0; j < 3; j++) out[j] = a[j + 1] + (b[j + 1] - a[j + 1]) * s
  return out
}

// One character's emote playback. Create it while the rig is still in its bind pose.
export class EmotePlayer {
  constructor(root) {
    this.root = root
    this.bind = new Map()
    for (const [name, node] of Object.entries(root.nodes ?? {})) if (node.isBone) this.bind.set(name, node.quaternion.clone())
    this.id = '' // the emote being played (or loading), '' = none
    this.clip = null
    this.time = 0
    this.token = 0
    this.v = [0, 0, 0]
  }

  async play(id) {
    this.stop()
    if (!id) return
    this.id = id
    const mine = ++this.token
    const clip = (await loadEmotes()).get(id)?.clip
    if (mine !== this.token) return
    if (!clip?.tracks) {
      this.id = '' // unknown id: ignore it quietly
      return
    }
    this.clip = clip
    this.time = 0
  }

  stop() {
    this.token++
    if (this.clip) {
      for (const name in this.clip.tracks) {
        const rest = this.bind.get(name)
        if (rest) this.root.nodes[name].quaternion.copy(rest)
      }
    }
    this.clip = null
    this.id = ''
  }

  // After the animator has posed the rig this frame.
  apply(dt) {
    const clip = this.clip
    if (!clip) return
    this.time += dt
    const len = Number(clip.len) || 0
    if (!clip.loop && this.time > len) return this.stop()
    const t = clip.loop && len > 0 ? this.time % len : this.time
    for (const name in clip.tracks) {
      const rest = this.bind.get(name)
      const keys = clip.tracks[name]
      if (!rest || !keys?.length) continue // unknown bone: ignored
      const v = sample(keys, t, this.v)
      delta.setFromEuler(euler.set(v[0] * DEG, v[1] * DEG, v[2] * DEG, 'XYZ'))
      this.root.nodes[name].quaternion.copy(rest).multiply(delta)
    }
  }
}
