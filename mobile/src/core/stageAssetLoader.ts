import { getStageSpec, type EvolutionStageLevel, type EvolutionStageSpec, type SpeciesId } from './evolutionTypes';

export interface StageAssetManifest {
  speciesId: SpeciesId;
  level: EvolutionStageLevel;
  spec: EvolutionStageSpec;
  customGlbUrl: string | null;
  source: 'cloud' | 'local_fallback';
}

const manifestCache = new Map<string, StageAssetManifest>();

/**
 * Unified stage-gated asset & metadata loader.
 * Queries the light cloud endpoint `GET /api/species/:id/stage/:level/manifest`
 * (ready for future encrypted per-stage delivery), falling back cleanly to
 * local stage geometry metadata when offline.
 */
export async function loadStageAssetManifest(
  speciesId: SpeciesId,
  level: EvolutionStageLevel,
  apiBase = '',
  accessToken = ''
): Promise<StageAssetManifest> {
  const key = `${speciesId}:${level}:${apiBase}`;
  const cached = manifestCache.get(key);
  if (cached) return cached;

  const fallback: StageAssetManifest = {
    speciesId,
    level,
    spec: getStageSpec(level),
    customGlbUrl: null,
    source: 'local_fallback',
  };

  try {
    const headers: Record<string, string> = {};
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
    const url = `${apiBase.replace(/\/+$/, '')}/api/species/${encodeURIComponent(speciesId)}/stage/${level}/manifest`;
    const resp = await fetch(url, { headers, signal: AbortSignal.timeout(4000) });
    if (!resp.ok) return fallback;
    const data = await resp.json();
    if (!data?.ok || !data?.stage) return fallback;
    const resolved: StageAssetManifest = {
      speciesId,
      level,
      spec: {
        ...fallback.spec,
        ...data.stage,
      },
      customGlbUrl: typeof data.customGlbUrl === 'string' ? data.customGlbUrl : null,
      source: 'cloud',
    };
    manifestCache.set(key, resolved);
    return resolved;
  } catch {
    return fallback;
  }
}

export function clearStageAssetManifestCache(): void {
  manifestCache.clear();
}
