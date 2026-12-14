import type { App } from 'obsidian';
import type { AssetService } from '../../../../services/AssetService';
import type { AnyAsset } from '../types';

/** What pressing the favourite entry does for a selection: favourites to all that are not yet, and only once all are, none. */
export function favoriteChange(assets: readonly AnyAsset[]): { ids: string[]; on: boolean } {
  const on = !assets.every((asset) => asset.favorite === true);
  return { ids: assets.filter((asset) => (asset.favorite === true) !== on).map((asset) => asset.id), on };
}

/** Marks or unmarks the assets as favourites in one save, and lets the lists show it. */
export async function setFavorites(app: App, assetService: AssetService, assets: readonly AnyAsset[]): Promise<void> {
  const { ids, on } = favoriteChange(assets);
  try {
    await assetService.setFavorites(ids, on);
  } finally {
    // A save that failed part way may still have changed the index the lists show.
    app.workspace.trigger('atlas-vtt:refresh-assets');
  }
}
