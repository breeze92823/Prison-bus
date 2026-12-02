// The other players in the room, drawn in the lobby yard: each is their Bloxity avatar (or the
// default character) with the item in their hand, a name tag, their emote and their chat bubble,
// eased toward the pose the server last relayed (net.js roster). Players away on a ride are not
// drawn. Diffed against the roster every frame, so joins / leaves / changes need no events.
// Nearest first, capped (fewer on touch).
import * as THREE from 'three'
import { attachChatBubble } from './bloxity.js'
import { COARSE_POINTER, NET } from './config.js'
import { net, roster } from './net.js'
import { label } from './propkit.js'
import { makeHeldItem } from './lobby/held.js'
import { buildLook } from './avatar/look.js'
import { disposeAnimator, makeAnimator } from './avatar/animator.js'

const angleDelta = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from))
const MAX = COARSE_POINTER ? NET.maxRemotesTouch : NET.maxRemotes

export class Remote {
  constructor(scene) {
    this.scene = scene
    this.group = new THREE.Group()
    this.group.visible = false
    scene.add(this.group)
    this.held = makeHeldItem(scene)
    this.heldId = ''
    this.avatar = null
    this.animator = null
    this.avatarJson = null // what the current rig was built from
    this.emoteKey = ''
    this.accountId = ''
    this.bubble = null
    this.generation = 0
    this.name = null
    this.label = null
    this.placed = false
    this.lastY = 0
    this.vy = 0
  }

  setAvatar(next) {
    disposeAnimator(this.animator)
    this.dropAvatar()
    this.avatar = next
    next.traverse((o) => o.isMesh && (o.castShadow = false)) // shadow passes add up in a full room
    this.group.add(next)
    this.animator = makeAnimator(next)
    this.held.attach(next)
    this.emoteKey = '' // a rebuilt rig picks the emote up again
  }

  dropAvatar() {
    if (!this.avatar) return
    this.avatar.userData.dispose?.()
    this.group.remove(this.avatar)
    this.avatar = null
  }

  // A player's Bloxity look arrives as JSON { equipped, proportions, outfitKey }; "" = default.
  // Ids only: each client builds the asset URLs itself.
  async syncAvatar(json) {
    if (json === this.avatarJson) return
    this.avatarJson = json
    const mine = ++this.generation
    try {
      const group = await buildLook(json ? JSON.parse(json) : undefined)
      if (mine !== this.generation) return group.userData.dispose?.()
      this.setAvatar(group)
    } catch (err) {
      console.warn('[remote] avatar failed to load', err)
    }
  }

  syncName(name) {
    if (name === this.name) return
    this.name = name
    this.dropLabel()
    this.label = label(name, NET.labelHeight, { color: '#ffffff', outline: '#14161c', font: '700 64px Fredoka, sans-serif', outlineWidth: 10 })
    this.label.position.y = NET.labelAt
    this.group.add(this.label)
  }

  dropLabel() {
    if (!this.label) return
    this.group.remove(this.label)
    this.label.material.map?.dispose()
    this.label.material.dispose()
    this.label = null
  }

  // Look, name, hand and emote from the roster entry (emptyHanded: sat down on a ride).
  sync(p, emptyHanded = false) {
    this.syncAvatar(p.avatar)
    this.syncName(p.username || 'Player')
    const held = emptyHanded ? '' : p.held
    if (held !== this.heldId) {
      this.heldId = held
      this.held.set(held)
    }
    this.accountId = p.accountId
    const emoteKey = p.emote ? `${p.emoteSeq}:${p.emote}` : ''
    if (this.animator && emoteKey !== this.emoteKey) {
      this.emoteKey = emoteKey
      if (p.emote) this.animator.emote.play(p.emote)
      else this.animator.emote.stop()
    }
  }

  hide() {
    this.group.visible = false
    this.held.update(this.group)
  }

  // Already placed (crewview.js): show it and run its animation.
  animate(dt, visible, { seated, speed, verticalVelocity }) {
    this.group.visible = visible
    this.animator?.update(dt, { grounded: seated || Math.abs(verticalVelocity) < 0.8, speed, verticalVelocity: seated ? 0 : verticalVelocity, turn: 0, seated })
    this.group.updateMatrixWorld()
    this.held.update(this.group)
  }

  update(p, dt, distance) {
    this.sync(p)
    const g = this.group
    const jumped = Math.hypot(p.x - g.position.x, p.z - g.position.z) > 8 // respawned: don't glide there
    const k = this.placed && !jumped ? 1 - Math.exp(-NET.remoteLerp * dt) : 1
    g.position.x += (p.x - g.position.x) * k
    g.position.y += (p.y - g.position.y) * k
    g.position.z += (p.z - g.position.z) * k
    g.rotation.y += angleDelta(g.rotation.y, p.yaw) * k
    this.vy = this.placed && !jumped && dt > 0 ? this.vy + ((g.position.y - this.lastY) / dt - this.vy) * Math.min(1, dt * 10) : 0
    this.lastY = g.position.y
    this.placed = true
    g.visible = distance > NET.nearHide
    this.animator?.update(dt, { grounded: Math.abs(this.vy) < 0.8, speed: p.speed, verticalVelocity: this.vy, turn: 0 })
    this.held.update(g)
  }

  dispose() {
    this.generation++ // an avatar still loading is dropped
    this.bubble?.remove()
    disposeAnimator(this.animator)
    this.dropAvatar()
    this.dropLabel()
    this.held.dispose()
    this.scene.remove(this.group)
  }
}

export function createRemotePlayers(scene) {
  const remotes = new Map() // sessionId -> Remote
  const list = [] // reused each frame: [{ id, p, d }]

  function clear() {
    for (const r of remotes.values()) r.dispose()
    remotes.clear()
  }

  return {
    get count() {
      return remotes.size
    },
    clear, // leaving the lobby
    // A Boxity chat message: a bubble over its sender, matched by the account id the server verified.
    say(message) {
      if (!message?.userId) return
      for (const r of remotes.values()) {
        if (r.accountId === message.userId) r.bubble = attachChatBubble(THREE, r.group, message)
      }
    },
    // viewer: this player's drawn position.
    update(dt, viewer) {
      const players = roster()
      if (!players) return remotes.size && clear()
      const mine = net.sessionId
      list.length = 0
      players.forEach((p, id) => {
        if (id === mine || p.onRoad) return
        const d = Math.hypot(p.x - viewer.x, p.z - viewer.z)
        if (d <= NET.remoteFade) list.push({ id, p, d })
      })
      list.sort((a, b) => a.d - b.d)
      list.length = Math.min(list.length, MAX)
      for (const [id, r] of remotes) {
        if (list.some((e) => e.id === id)) continue
        r.dispose()
        remotes.delete(id)
      }
      for (const { id, p, d } of list) {
        let r = remotes.get(id)
        if (!r) remotes.set(id, (r = new Remote(scene)))
        r.update(p, dt, d)
      }
    },
  }
}
