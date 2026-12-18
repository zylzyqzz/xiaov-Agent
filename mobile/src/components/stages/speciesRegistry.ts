import type * as THREE from 'three';
import type { EvolutionStageLevel, SpeciesId } from '../../core/evolutionTypes';
import type { SharedStageMaterials, StageCharacterRig } from './stageFaceCanvas';
import { buildPoopLv1Rig } from './buildPoopLv1Rig';
import { buildPoopLv2Rig } from './buildPoopLv2Rig';
import { buildPoopLv3Rig } from './buildPoopLv3Rig';
import { buildPoopLv4Rig } from './buildPoopLv4Rig';
import { buildPoopLv5Rig } from './buildPoopLv5Rig';
import { buildCyberCatRig } from './buildCyberCatRig';
import { buildStormCloudRig } from './buildStormCloudRig';

/**
 * Supports all V3.0 unlocked species while remaining compatible with any SpeciesId union.
 */
export type StageSpeciesId = SpeciesId | 'cyber_cat' | 'storm_cloud' | (string & {});

export type ResolvedStageSpeciesId = 'poop_cool' | 'cyber_cat' | 'storm_cloud';

export function normalizeStageSpeciesId(speciesId?: string | null): ResolvedStageSpeciesId {
  const normalized = String(speciesId || 'poop_cool').trim();
  if (normalized === 'cyber_cat') return 'cyber_cat';
  if (normalized === 'storm_cloud') return 'storm_cloud';
  return 'poop_cool';
}

function buildPoopStageRig(
  stageLevel: EvolutionStageLevel,
  shared: SharedStageMaterials
): StageCharacterRig {
  switch (stageLevel) {
    case 1:
      return buildPoopLv1Rig(shared);
    case 2:
      return buildPoopLv2Rig(shared);
    case 3:
      return buildPoopLv3Rig(shared);
    case 4:
      return buildPoopLv4Rig(shared);
    default:
      return buildPoopLv5Rig(shared);
  }
}

/**
 * Unified V3.0 Multi-Species 3D Rig Registry.
 * Cleanly dispatches to `poop_cool` (all 5 existing rigs untouched),
 * `cyber_cat` (赛博折耳猫), or `storm_cloud` (暴躁小雷云).
 */
export function buildSpeciesStageRig(
  speciesId: StageSpeciesId | undefined,
  stageLevel: EvolutionStageLevel,
  shared: SharedStageMaterials,
  holoTex?: THREE.CanvasTexture
): StageCharacterRig {
  const resolved = normalizeStageSpeciesId(speciesId);
  if (resolved === 'cyber_cat') {
    return buildCyberCatRig(stageLevel, shared, holoTex);
  }
  if (resolved === 'storm_cloud') {
    return buildStormCloudRig(stageLevel, shared, holoTex);
  }
  return buildPoopStageRig(stageLevel, shared);
}

/**
 * Species- and stage-tailored studio pedestal sheen tint (hex).
 */
export function getSpeciesPlinthTintHex(
  speciesId: StageSpeciesId | undefined,
  stageLevel: EvolutionStageLevel
): number {
  const resolved = normalizeStageSpeciesId(speciesId);
  if (resolved === 'cyber_cat') {
    switch (stageLevel) {
      case 1:
        return 0x7ef6ff;
      case 2:
        return 0x45e8ff;
      case 3:
        return 0xc084fc;
      case 4:
        return 0xf472b6;
      default:
        return 0x38f8e8;
    }
  }
  if (resolved === 'storm_cloud') {
    switch (stageLevel) {
      case 1:
        return 0xd8b4fe;
      case 2:
        return 0xc084fc;
      case 3:
        return 0x818cf8;
      case 4:
        return 0xfde047;
      default:
        return 0x93c5fd;
    }
  }
  switch (stageLevel) {
    case 1:
      return 0xffc0d6; // Baby pearl-strawberry soft rose sheen
    case 2:
      return 0xff6e84; // Awakened coral-crimson sheen
    case 3:
      return 0xff8596; // Energetic chibi rose-coral sheen
    case 4:
      return 0x6ce8ff; // Streetwear cyan-ice sheen
    default:
      return 0x8cf0ff; // Full studio prism cyan-pearl sheen
  }
}
