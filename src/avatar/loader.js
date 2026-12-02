// Dresses the game's Bloxity base rig (avatar/character.js) with a
// player's equipped cosmetics: skin texture, replaced body parts
// (head/torso/arms/legs), hat/back and the bone-attached accessories (hair,
// mask, neck, chest, waist, hands, shoes, held) from the avatar CDN; and fits
// the accessories onto a custom character. Any slot that 404s or fails to parse is skipped, leaving the rig's own default
// mesh in place. Framework-free (no React) so it can be reused outside
// a framework.
//
// Same rule as bloxity.js: nothing here may throw outward. A blocked
// CDN or a failed slot is logged and skipped. Approach ported from
// Ice-Skate's systems/avatarModel.js, which targets the same base rig.
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import {
  Color,
  FrontSide,
  Group,
  Matrix4,
  MeshStandardMaterial,
  NearestFilter,
  NearestMipmapLinearFilter,
  Quaternion,
  SRGBColorSpace,
  TextureLoader,
  Vector3,
} from 'three'
import { MATERIAL_PBR, PLAYER_DIMS, PROPORTIONS, RIG, RIG_HEIGHT, clamp } from '../config.js'
import { characterAccessoryMatrix, getSkinTextureUrlFor } from '../bloxity.js'
import { AVATAR_SLOTS, accessorySlots, accessoryUrls, assetUrl, composedSkinUrl, describeItem, isEquipped, itemUrls, partUrl, skinUrl } from './cdn.js'
import { loadBaseCharacter } from './character.js'

const gltfLoader = new GLTFLoader()
const objLoader = new OBJLoader()
const textureLoader = new TextureLoader()

// The bundled player.glb shares one material between every clone of the base
// rig, so painting a skin onto it would leak onto every other character.
// Give this instance its own copies first; meshes that shared a material
// keep sharing one (the rig's six body meshes all use a single `char`).
function ownMaterials(root) {
  const converted = new Map()
  root.traverse((o) => {
    if (!o.isMesh && !o.isSkinnedMesh) return
    const source = Array.isArray(o.material) ? o.material[0] : o.material
    if (!source) return
    let own = converted.get(source.uuid)
    if (!own) {
      own = new MeshStandardMaterial({
        map: source.map || null,
        color: source.color ? source.color.clone() : new Color(0xffffff),
        side: source.side ?? FrontSide,
        transparent: !!source.transparent,
        alphaTest: source.alphaTest || 0,
        roughness: source.roughness ?? MATERIAL_PBR.PLAYER.roughness,
        metalness: source.metalness ?? MATERIAL_PBR.PLAYER.metalness,
        normalMap: source.normalMap || null,
        roughnessMap: source.roughnessMap || null,
        metalnessMap: source.metalnessMap || null,
      })
      converted.set(source.uuid, own)
    }
    o.material = own
  })
}

// Skins are pixel art and glTF UVs are not flipped, so a plain PNG has to
// match the base rig's convention explicitly.
function configureSkinTexture(texture) {
  texture.flipY = false
  texture.colorSpace = SRGBColorSpace
  texture.magFilter = NearestFilter
  texture.minFilter = NearestMipmapLinearFilter
  texture.anisotropy = 1
  return texture
}

function configureItemTexture(texture) {
  texture.colorSpace = SRGBColorSpace
  texture.magFilter = NearestFilter
  texture.minFilter = NearestMipmapLinearFilter
  texture.anisotropy = 1
  return texture
}

// With no skin equipped the portal still dresses the body in its default skin
// (skins/0.png), so do the same rather than keeping the rig's embedded map.
async function applySkin(root, equipped, skinTextureUrl) {
  const id = equipped.skinId
  const wanted = isEquipped(id)
  let plain = skinUrl(wanted ? id : 0)
  if (wanted) {
    const item = await describeItem(id)
    plain = assetUrl(item?.assetPaths?.texture) || plain
  }
  // The portal's composed skin (face/shirt/pants drawn on) first, then the bare one.
  const candidates = [skinTextureUrl || getSkinTextureUrlFor(equipped) || composedSkinUrl(equipped), plain].filter(Boolean)
  let texture = null
  for (const url of candidates) {
    try {
      texture = configureSkinTexture(await textureLoader.loadAsync(url))
      break
    } catch {
      // try the next candidate
    }
  }
  if (!texture) return // keep the rig's embedded texture
  root.traverse((o) => {
    if (o.isSkinnedMesh && o.material) {
      o.material.map = texture
      o.material.needsUpdate = true
    }
  })
}

// The base rig ships six SkinnedMeshes (default_head, default_torso,
// default_arm_L/R, default_leg_L/R) bound to one shared skeleton. Equipping a
// part swaps *that mesh's geometry* in place, keeping its skeleton binding
// and its (skin-painted) material — the part GLB's own material is dropped.
// The part's skinIndex values are remapped bone-name-by-bone-name into the
// base skeleton's order first, since its own export order usually differs.
async function applyPart(root, slot, id) {
  const item = await describeItem(id)
  const pathKey = slot.side ? `mesh${slot.side}` : 'mesh'
  const url = assetUrl(item?.assetPaths?.[pathKey]) || partUrl(slot, id)
  let gltf
  try {
    gltf = await gltfLoader.loadAsync(url)
  } catch {
    return // slot unavailable: the default_* mesh stays visible
  }
  const target = root.nodes[slot.replaces]
  if (!target || !target.isSkinnedMesh) return

  let skinnedSource = null
  let plainSource = null
  gltf.scene.traverse((o) => {
    if (o.isSkinnedMesh && !skinnedSource) skinnedSource = o
    else if (o.isMesh && !plainSource) plainSource = o
  })
  if (!skinnedSource && !plainSource) return

  if (!skinnedSource) {
    target.geometry = plainSource.geometry
    return
  }

  const geometry = skinnedSource.geometry.clone()
  if (skinnedSource.skeleton) {
    const baseIndexByName = new Map()
    target.skeleton.bones.forEach((bone, i) => baseIndexByName.set(bone.name, i))
    const remap = new Map()
    skinnedSource.skeleton.bones.forEach((bone, i) => {
      const baseIndex = baseIndexByName.get(bone.name)
      if (baseIndex !== undefined) remap.set(i, baseIndex)
    })
    const skinIndex = geometry.getAttribute('skinIndex')
    if (skinIndex) {
      const array = skinIndex.array
      for (let i = 0; i < array.length; i += 1) {
        const mapped = remap.get(array[i])
        if (mapped !== undefined) array[i] = mapped
      }
      skinIndex.needsUpdate = true
    }
  }
  target.geometry = geometry
}

// The textured .obj for one item, or null. `fallback` = pattern URLs for when the catalogue
// has no assetPaths (or `ignoreCatalogue`: the right hand's held mesh lives in its own folder).
async function loadItem(id, fallback = {}, ignoreCatalogue = false) {
  const item = ignoreCatalogue ? null : await describeItem(id)
  const urls = {
    mesh: assetUrl(item?.assetPaths?.mesh) || fallback.mesh,
    texture: assetUrl(item?.assetPaths?.texture) || fallback.texture,
  }
  if (!urls.mesh) return null
  let object
  try {
    object = await objLoader.loadAsync(urls.mesh)
  } catch (err) {
    console.warn('[avatarLoader] accessory failed to load', urls.mesh, err)
    return null
  }
  let texture = null
  try {
    if (!urls.texture) throw new Error('no texture')
    texture = configureItemTexture(await textureLoader.loadAsync(urls.texture))
  } catch {
    // An untextured accessory still reads better than skipping it outright.
  }
  object.traverse((o) => {
    if (!o.isMesh) return
    o.castShadow = true
    o.material = new MeshStandardMaterial(
      texture ? { map: texture, ...MATERIAL_PBR.PLAYER } : { color: '#cccccc', ...MATERIAL_PBR.PLAYER },
    )
  })
  return object
}

// Hats and back items: authored for the portal rig, at a fixed offset from their bone (hats
// lifted 0.8, or they sink into the head).
async function applyItem(root, slot, id) {
  const anchor = root.nodes[slot.attach]
  if (!anchor) return
  const object = await loadItem(id, itemUrls(slot, id))
  if (!object) return
  object.position.set(...slot.at)
  anchor.add(object)
}

// Bone-attached accessories are authored in the body's rest pose: restInverse(bone) x
// translate(origin), restInverse taken on a fresh rig (before any animation or proportions).
function restInverse(root, bone) {
  root.updateMatrixWorld(true)
  return new Matrix4().copy(root.matrixWorld).invert().multiply(bone.matrixWorld).invert()
}
const translate = (origin) => new Matrix4().makeTranslation(origin[0], origin[1], origin[2])

const P = new Vector3()
const Q = new Quaternion()
const S = new Vector3()
const RP = new Vector3()
const RQ = new Quaternion()
const RS = new Vector3()
// For hands, shoes and held items: follows its bone's position and rotation only, so an
// arm-length proportion doesn't stretch them.
function followHolder(root) {
  const holder = new Group()
  holder.updateMatrixWorld = function () {
    if (!this.parent) return
    this.parent.matrixWorld.decompose(P, Q, S)
    root.matrixWorld.decompose(RP, RQ, RS)
    this.matrixWorld.compose(P, Q, RS.setScalar(Math.abs(RS.x)))
    for (const child of this.children) child.updateMatrixWorld(true)
  }
  return holder
}

function hang(root, bone, object, matrix, follow) {
  const wrap = new Group()
  matrix.decompose(wrap.position, wrap.quaternion, wrap.scale)
  wrap.add(object)
  if (!follow) return bone.add(wrap)
  const holder = followHolder(root)
  holder.add(wrap)
  bone.add(holder)
}

// restInverse of every bone an accessory hangs from, captured before the parts load.
function restInverses(root, slots) {
  const rest = new Map()
  for (const slot of slots) {
    for (const name of [slot.bone, slot.mirrorBone]) {
      if (name && root.nodes[name] && !rest.has(name)) rest.set(name, restInverse(root, root.nodes[name]))
    }
  }
  return rest
}

// One accessory slot on the base rig; a pair (hands, shoes) wears a mirrored copy on the other side.
async function applyAccessory(root, slot, id, rest) {
  const bone = root.nodes[slot.bone]
  if (!bone) return
  const object = await loadItem(id, accessoryUrls(slot, id), !!slot.meshDir)
  if (!object) return
  const follow = slot.inheritScale === false
  hang(root, bone, object, rest.get(slot.bone).clone().multiply(translate(slot.origin)), follow)
  const other = slot.mirrorBone && root.nodes[slot.mirrorBone]
  if (!other) return
  const mirrored = rest.get(slot.mirrorBone).clone().multiply(new Matrix4().makeScale(-1, 1, 1)).multiply(translate(slot.origin))
  hang(root, other, object.clone(true), mirrored, follow)
}

// A custom character (its own joint positions) wearing the equipped accessories: head and torso
// items are fitted by characterAccessoryMatrix (older characters: scaled by their anchor), hands,
// shoes and held items by the anchor over the base rig's rest pose. No skin, parts or proportions.
export async function attachToCharacter(root, character, equipped) {
  try {
    const slots = accessorySlots()
    const rest = restInverses(await loadBaseCharacter(), slots)
    const anchorScale = (bone) => {
      const a = character.anchors?.[bone]
      if (Array.isArray(a)) return new Matrix4().makeScale(a[0], a[1], a[2])
      return Number.isFinite(a) ? new Matrix4().makeScale(a, a, a) : new Matrix4()
    }
    const fitted = (bone) => {
      const m = characterAccessoryMatrix(character, bone)
      return m ? new Matrix4().fromArray(m) : anchorScale(bone)
    }
    const wear = (bone, object, origin, follow, mirror) => {
      const target = root.nodes[bone]
      if (!target) return
      const m = follow ? anchorScale(bone).multiply(rest.get(bone) ?? new Matrix4()) : fitted(bone)
      if (mirror) m.multiply(new Matrix4().makeScale(-1, 1, 1))
      hang(root, target, object, m.multiply(translate(origin)), follow)
    }
    const jobs = []
    for (const slot of AVATAR_SLOTS) {
      if (slot.kind !== 'item' || !isEquipped(equipped[slot.key])) continue
      const id = equipped[slot.key]
      jobs.push(loadItem(id, itemUrls(slot, id)).then((o) => o && wear(slot.attach, o, slot.origin, false)))
    }
    for (const slot of slots) {
      const id = equipped[slot.field]
      if (!isEquipped(id)) continue
      jobs.push(
        loadItem(id, accessoryUrls(slot, id), !!slot.meshDir).then((o) => {
          if (!o) return
          const follow = slot.inheritScale === false
          if (slot.mirrorBone) wear(slot.mirrorBone, o.clone(true), slot.origin, follow, true)
          wear(slot.bone, o, slot.origin, follow)
        }),
      )
    }
    await Promise.all(jobs)
  } catch (err) {
    console.warn('[avatarLoader] dressing the custom character failed', err)
  }
}

// A hat can insist on a head ('-1' = the stock one) because it is modelled
// around it; a custom head would poke through. The portal applies this when
// the hat is equipped, but looks reaching us another way (e.g. a remote
// player's saved JSON) may predate it, so enforce it here too.
async function withForcedHead(equipped) {
  for (const key of ['hatId', 'hairId', 'maskId']) {
    if (!isEquipped(equipped[key])) continue
    const item = await describeItem(equipped[key])
    const forced = item?.forceHeadId
    if (forced !== undefined && forced !== null) return { ...equipped, headId: forced }
  }
  return equipped
}

// `equipped` is the shape SDK.avatar.getEquipped() returns. `root` is a
// character from avatar/character.js, whose `nodes` map names every rig node.
// `signal` (optional AbortSignal) lets a caller cancel a stale load.
export async function attachEquippedAccessories(root, equipped, { signal, skinTextureUrl } = {}) {
  if (!root || !equipped) return
  try {
    ownMaterials(root)
    const slots = accessorySlots()
    const rest = restInverses(root, slots)
    equipped = await withForcedHead(equipped)
    if (signal?.aborted) return
    await applySkin(root, equipped, skinTextureUrl)
    if (signal?.aborted) return
    // Slots load in parallel; each one swallows its own failure.
    await Promise.all([
      ...AVATAR_SLOTS.filter((slot) => isEquipped(equipped[slot.key])).map((slot) =>
        slot.kind === 'part' ? applyPart(root, slot, equipped[slot.key]) : applyItem(root, slot, equipped[slot.key]),
      ),
      ...slots.filter((slot) => isEquipped(equipped[slot.field])).map((slot) => applyAccessory(root, slot, equipped[slot.field], rest)),
    ])
  } catch (err) {
    console.warn('[avatarLoader] equipping avatar failed', err)
  }
}

function prop(proportions, key) {
  const spec = PROPORTIONS[key]
  const raw = Number(proportions?.[key])
  return clamp(Number.isFinite(raw) ? raw : spec.def, spec.min, spec.max)
}

// Rescales an already-built character per SDK.avatar.getProportions(). Safe
// to call repeatedly (e.g. from onProportionsChanged) since it only mutates
// existing node transforms, no reload needed. A null `proportions` resets to
// the defaults.
export function applyProportions(root, proportions) {
  if (!root) return
  const unitScale = PLAYER_DIMS.height / RIG_HEIGHT
  if (root.userData.custom) return void root.scale.setScalar(unitScale) // a custom character keeps its own shape
  const n = root.nodes || {}
  const p = {}
  for (const key of Object.keys(PROPORTIONS)) p[key] = prop(proportions, key)

  if (n.ArmL_Offset) n.ArmL_Offset.position.x = RIG.armOffsetX * p.shoulderWidth
  if (n.ArmR_Offset) n.ArmR_Offset.position.x = -RIG.armOffsetX * p.shoulderWidth
  if (n.ArmL1) n.ArmL1.scale.y = p.armLength
  if (n.ArmR1) n.ArmR1.scale.y = p.armLength
  if (n.LegL_Offset) n.LegL_Offset.position.x = RIG.legOffsetX * p.legOffsetX
  if (n.LegR_Offset) n.LegR_Offset.position.x = -RIG.legOffsetX * p.legOffsetX
  if (n.Spine1) n.Spine1.scale.x = p.torsoScaleX
  if (n.Neck_Offset) n.Neck_Offset.position.y = RIG.neckOffsetY * p.neckHeight
  if (n.Neck1) n.Neck1.scale.setScalar(p.headScale)

  // Rig units -> metres uniformly (must not distort), then the portal's
  // height proportion as a vertical stretch only — a taller character isn't
  // proportionally wider, just taller.
  root.scale.set(unitScale, unitScale * p.height, unitScale)
}
