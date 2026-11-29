// Crea el "rig" de un personaje: procedural (piezas) o modelo importado (FBX/GLB con esqueleto)
import { buildCharacter, defaultAnimations } from './CharacterBuilder.js';
import { Animator } from './Animator.js';
import { ModelCache, instantiateModel, MixerAnimator } from './ModelSystem.js';

export function buildRig(character) {
  if (character?.modelId) {
    const data = ModelCache.get(character.modelId);
    if (data) return instantiateModel(data);
  }
  return buildCharacter(character?.params || {});
}

export function createAnimator(rig, character) {
  return rig.isModel ? new MixerAnimator(rig) : new Animator(rig, character?.animations || defaultAnimations());
}
