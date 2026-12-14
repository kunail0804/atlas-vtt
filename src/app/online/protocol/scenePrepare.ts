import { parseAsset, type AssetRef } from './asset.ts';

/** The most images one `scene-prepare` names. */
export const MAX_PREPARED_IMAGES = 64;

/**
 * The images of the scenes open in the GM's map tabs that the store already holds (#70): what pages fetch
 * ahead into their cache, so a scene the GM shows next appears at once. Never what players may not see
 * (no hidden token's art); fetching shows nothing. A page that reads none ignores it.
 */
export interface ScenePrepare {
  readonly t: 'scene-prepare';
  readonly assets: readonly AssetRef[];
}

export function parseScenePrepare(value: Record<string, unknown>): ScenePrepare | null {
  if (!Array.isArray(value.assets) || value.assets.length > MAX_PREPARED_IMAGES) return null;
  const assets = value.assets.map(parseAsset);
  return assets.every((asset): asset is AssetRef => asset !== null) ? { t: 'scene-prepare', assets } : null;
}
