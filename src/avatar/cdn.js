// Bloxity avatar CDN — asset URL builders for the cosmetics the game attaches to its own
// character, following the docs' "CDN asset URLs". Hosts come from the environment the platform
// told us (bloxity.js boxityEnv), never from here. avatar/loader.js is the consumer.
import { boxityEnv, getAccessorySlots, getAccessoryUrls } from '../bloxity.js'

const cdn = () => `${boxityEnv().staticUrl}/avatars`
const api = () => boxityEnv().apiUrl

// The SDK's own "nothing equipped" sentinels — '' / 'undefined' (as literal
// strings) / null for hats/back items — collapsed to one check so callers
// don't need to know which sentinel a given slot uses.
export function isEquipped(id) {
  return id != null && id !== '-1' && id !== -1 && id !== '' && id !== 'undefined' && id !== 'null'
}

// `part` slots swap the geometry of the matching default_* SkinnedMesh in the base rig; `item`
// slots are .obj meshes parented to a bone at a fixed local offset (`origin`: the same spot in
// model space, for fitting onto a custom character).
export const AVATAR_SLOTS = [
  { key: 'headId', kind: 'part', type: 'head', replaces: 'default_head' },
  { key: 'torsoId', kind: 'part', type: 'torso', replaces: 'default_torso' },
  { key: 'armLId', kind: 'part', type: 'arms', side: 'L', replaces: 'default_arm_L' },
  { key: 'armRId', kind: 'part', type: 'arms', side: 'R', replaces: 'default_arm_R' },
  { key: 'legLId', kind: 'part', type: 'legs', side: 'L', replaces: 'default_leg_L' },
  { key: 'legRId', kind: 'part', type: 'legs', side: 'R', replaces: 'default_leg_R' },
  { key: 'hatId', kind: 'item', type: 'hats', attach: 'Neck1', at: [0, 0.8, 0], origin: [0, 5.6, 0] },
  { key: 'backId', kind: 'item', type: 'back', attach: 'Spine2', at: [0, 0, 0], origin: [0, 4.2, 0] },
]

// The bone-attached accessories, as SDK.avatar.getAccessorySlots() lists them; this copy covers an
// SDK without it. `origin` is in the rig's rest pose (model space).
const ACCESSORY_SLOTS = [
  { field: 'hairId', bone: 'Neck1', origin: [0, 5.6, 0], inheritScale: true, dir: 'hats' },
  { field: 'maskId', bone: 'Neck1', origin: [0, 5.6, 0], inheritScale: true, dir: 'hats' },
  { field: 'neckId', bone: 'Spine2', origin: [0, 4.8, 0], inheritScale: true, dir: 'neck' },
  { field: 'chestId', bone: 'Spine2', origin: [0, 3.6, 0], inheritScale: true, dir: 'chest' },
  { field: 'waistId', bone: 'Spine1', origin: [0, 2.4, 0], inheritScale: true, dir: 'waist' },
  { field: 'handId', bone: 'ArmL2_leaf', mirrorBone: 'ArmR2_leaf', origin: [0, 0, 0], inheritScale: false, dir: 'hand' },
  { field: 'shoesId', bone: 'LegL2_leaf', mirrorBone: 'LegR2_leaf', origin: [0, 0, 0], inheritScale: false, dir: 'shoes' },
]
// Held accessories are not in the registry (the SDK only sends them when the game allows them).
// The right hand's mesh is already mirrored, in its own folder.
const HELD_SLOTS = [
  { field: 'heldLId', bone: 'ArmL2_leaf', origin: [0, 0, 0], inheritScale: false, dir: 'held' },
  { field: 'heldRId', bone: 'ArmR2_leaf', origin: [0, 0, 0], inheritScale: false, dir: 'held', meshDir: 'held-r' },
]

export function accessorySlots() {
  const listed = getAccessorySlots()
  const slots = Array.isArray(listed) && listed.length ? listed : ACCESSORY_SLOTS
  return [...slots, ...HELD_SLOTS.filter((h) => !slots.some((s) => s.field === h.field))]
}

// { mesh, texture } for a worn accessory.
export function accessoryUrls(slot, id) {
  const told = slot.meshDir ? null : getAccessoryUrls(slot.field, id)
  if (told?.mesh) return told
  return { mesh: `${cdn()}/items/${slot.meshDir ?? slot.dir}/${id}.obj`, texture: `${cdn()}/textures/${slot.dir}/${id}.png` }
}

export function partUrl(slot, id) {
  const suffix = slot.side ? `_${slot.side}` : ''
  return `${cdn()}/parts/${slot.type}/${id}${suffix}.glb`
}

export function itemUrls(slot, id) {
  return {
    mesh: `${cdn()}/items/${slot.type}/${id}.obj`,
    texture: `${cdn()}/textures/${slot.type}/${id}.png`,
  }
}

export function skinUrl(id) {
  return `${cdn()}/skins/${id}.png`
}

// The skin with the worn pants, shirt, face and makeup drawn on, built by hand for when the SDK
// can't be asked (the docs' pattern, segments in this order). Null when none of them is worn.
export function composedSkinUrl(equipped) {
  if (!equipped) return null
  const { skinId, pantsId, shirtId, faceId, makeupId } = equipped
  const layers = [
    ['_pn', pantsId],
    ['_sh', shirtId],
    ['_fc', faceId],
    ['_mu', makeupId],
  ].filter(([, id]) => isEquipped(id))
  if (!layers.length) return null
  const name = `s${isEquipped(skinId) ? skinId : 0}${layers.map(([tag, id]) => tag + id).join('')}`
  return `${api()}/v1/avatar/skin-texture/${encodeURIComponent(name)}.png`
}

// --- Catalogue ---------------------------------------------------------
// The portal's own renderer resolves each item through the public catalogue
// (`assetPaths` per item) rather than a URL pattern, so an item stored
// somewhere unexpected still loads. Cached by URL; a failed lookup resolves to
// null so callers fall back to the pattern URLs above.
const catalogue = new Map()

export function describeItem(id) {
  if (!isEquipped(id)) return Promise.resolve(null)
  const url = `${api()}/v1/avatar/items/${encodeURIComponent(String(id))}`
  let request = catalogue.get(url)
  if (!request) {
    request = fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json()
      })
      .catch(() => null)
    catalogue.set(url, request)
  }
  return request
}

// `assetPaths` entries are host-relative ('/avatars/...') or absolute.
export function assetUrl(path) {
  if (!path) return null
  return path.startsWith('http') ? path : `${boxityEnv().staticUrl}${path}`
}
