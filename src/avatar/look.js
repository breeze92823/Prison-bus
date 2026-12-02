// A player's whole Bloxity look as a ready character: a custom character (characterId) if one is
// worn, else the base rig dressed by the platform character kit (one outfit key) while Boxity has
// it on, else dressed by hand (loader.js). Used for this player and for the others in the lobby.
// The group's userData.dispose (when set) must run before it is thrown away.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { canDress, dressRig, getCharacterFor } from '../bloxity.js'
import { isEquipped } from './cdn.js'
import { loadBaseCharacter, toCharacter } from './character.js'
import { applyProportions, attachEquippedAccessories, attachToCharacter } from './loader.js'

const files = new Map() // custom character glbUrl -> Promise<gltf>, shared by everyone wearing it
function loadFile(url) {
  let request = files.get(url)
  if (!request) {
    request = new GLTFLoader().loadAsync(url)
    request.catch(() => files.delete(url))
    files.set(url, request)
  }
  return request
}

// No `equipped` (offline, dev mode) = the default character.
export async function buildLook({ equipped, proportions, outfitKey, skinTextureUrl } = {}) {
  if (equipped && isEquipped(equipped.characterId)) {
    const character = await getCharacterFor(equipped)
    if (character?.glbUrl) {
      try {
        const group = toCharacter(await loadFile(character.glbUrl))
        group.userData.custom = true // its own joints: no skin, body parts or proportion sliders
        await attachToCharacter(group, character, equipped)
        applyProportions(group, null)
        return group
      } catch (err) {
        console.warn('[look] custom character failed to load; wearing the regular avatar', err)
      }
    }
  }
  const group = await loadBaseCharacter()
  if (equipped) {
    const kit = canDress(outfitKey) ? await dressRig({ THREE, GLTFLoader, root: group, outfitKey, proportions: 'game' }) : null
    if (kit) group.userData.dispose = () => kit.dispose()
    else await attachEquippedAccessories(group, equipped, { skinTextureUrl })
  }
  applyProportions(group, equipped ? proportions : null)
  return group
}
