// Teammates on the shared ride (crew.js): their avatar (remotePlayers.js Remote) in the depot, in
// the bus and out on the road, with name tag, held item and chat bubble. A teammate on the bus is
// sent in the bus's frame and drawn on this player's drawn bus, so they never swim against it; one
// on foot outside is sent in route coordinates. Also says who the player's own feet are (feet()).
import * as THREE from 'three'
import { Quaternion, Vector3 } from 'three'
import { CREW, NET, WORKSHOP } from '../config.js'
import { attachChatBubble } from '../bloxity.js'
import { origin } from '../origin.js'
import { player } from '../player.js'
import { Remote } from '../remotePlayers.js'

const O = WORKSHOP.origin
const UP = new Vector3(0, 1, 0)
const angleDelta = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from))
const round = (v) => Math.round(v * 100) / 100

export function createCrewView(scene, { crew, trip, roster, toast }) {
  const mates = new Map() // sessionId -> { remote, at: { x, y, z, yaw } (its frame), f }
  const v = new Vector3()
  const q = new Quaternion()
  const local = new Vector3()
  let warned = false

  function clear() {
    for (const m of mates.values()) m.remote.dispose()
    mates.clear()
    warned = false
  }

  return {
    clear,
    get count() {
      return mates.size
    },
    say(message) {
      if (!message?.userId) return
      for (const m of mates.values()) if (m.remote.accountId === message.userId) m.remote.bubble = attachChatBubble(THREE, m.remote.group, message)
    },
    // This player's feet, as the others are to draw them. hide: nothing to draw (cutscene, dead).
    feet({ hide, ready }) {
      const i = trip.seatIndex
      let f = 0
      let x = player.position.x + origin.x - O.x
      let y = player.position.y
      let z = player.position.z + origin.z - O.z
      let yaw = player.facing
      if (i >= 0) {
        const s = trip.seatPoint(i)
        f = 1
        x = s.x
        y = s.y
        z = s.z
        yaw = 0
      } else if (trip.aboard) {
        trip.localOf(player.position, local)
        f = 1
        x = local.x
        y = local.y
        z = local.z
        yaw = angleDelta(trip.heading, player.facing)
      }
      const speed = i >= 0 ? 0 : Math.hypot(player.velocity.x, player.velocity.z)
      return { f, x: round(x), y: round(y), z: round(z), yaw: round(yaw), speed: round(speed), seat: i, hide, ready: ready && f === 1 }
    },
    update(dt, viewer) {
      const players = roster()
      const ids = players ? crew.mates() : []
      for (const [sid, m] of mates) {
        if (ids.includes(sid)) continue
        m.remote.dispose()
        mates.delete(sid)
      }
      let outside = ''
      for (const sid of ids) {
        const p = players.get(sid)
        const pose = crew.pose(sid)
        let m = mates.get(sid)
        if (!p || !pose || pose.hide) {
          if (m) {
            m.remote.hide()
            m.f = -1
          }
          continue
        }
        if (!m) mates.set(sid, (m = { remote: new Remote(scene), at: { x: 0, y: 0, z: 0, yaw: 0 }, f: -1 }))
        const at = m.at
        const jumped = m.f !== pose.f || Math.hypot(pose.x - at.x, pose.z - at.z) > 8
        const k = jumped ? 1 : 1 - Math.exp(-NET.remoteLerp * dt)
        const lastY = at.y
        at.x += (pose.x - at.x) * k
        at.y += (pose.y - at.y) * k
        at.z += (pose.z - at.z) * k
        at.yaw += angleDelta(at.yaw, pose.yaw) * k
        m.f = pose.f
        const r = m.remote
        const g = r.group
        const seated = pose.seat >= 0
        r.sync(p, seated)
        if (pose.f === 1) {
          // On the bus: at this frame's drawn pose, tilting with it.
          trip.toView(v.set(at.x, at.y, at.z), g.position)
          g.quaternion.copy(trip.viewQuat).multiply(q.setFromAxisAngle(UP, at.yaw))
        } else {
          g.position.set(O.x + at.x - origin.x, at.y, O.z + at.z - origin.z)
          g.quaternion.setFromAxisAngle(UP, at.yaw)
          if (!seated) outside = crew.nameOf(sid)
        }
        const d = g.position.distanceTo(viewer)
        const vy = jumped || dt <= 0 ? 0 : (at.y - lastY) / dt
        r.animate(dt, d > NET.nearHide && d < CREW.drawWithin, { seated, speed: pose.speed, verticalVelocity: vy })
      }
      // The driver pulling away without somebody.
      if (!outside || Math.abs(trip.speed) < 1) warned = false
      else if (!warned && trip.seated && Math.abs(trip.speed) > 3) {
        warned = true
        toast(`${outside} isn't on the bus!`, 'bad')
      }
    },
  }
}
