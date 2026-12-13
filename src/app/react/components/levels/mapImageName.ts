import { useEffect, useState } from 'react';
import type { App } from 'obsidian';
import { AssetService } from '../../../services/AssetService';
import { assetNameFromFileName } from '../../../services/assetImageFiles';
import { normalizeImagePath } from '../../../utils/pathUtils';

/** A map of the library as its image is named: its name, and the vault path of its image. */
export interface NamedMapImage {
  readonly name: string;
  readonly mapFilePath: string;
}

/**
 * What the GM calls the map image at `path`: the name of the library's map whose image it is, as
 * they picked it; else, for an image the library no longer holds, its file's name without the
 * suffix Atlas gives the files it stores (`assetNameFromFileName`), and the file's name itself
 * where nothing is left of it then.
 */
export function mapImageName(path: string, maps: readonly NamedMapImage[]): string {
  const wanted = normalizeImagePath(path);
  const map = maps.find((candidate) => normalizeImagePath(candidate.mapFilePath) === wanted);
  if (map?.name) return map.name;
  const file = path.slice(path.lastIndexOf('/') + 1);
  return assetNameFromFileName(file) || file;
}

/**
 * The name of the map image at `path` (`mapImageName`), read from the library's index whenever the
 * path changes or the component mounts, so a map renamed since is shown by its new name. Until the
 * index is read, and without an app, the name its file gives.
 */
export function useMapImageName(app: App | undefined, path: string | null | undefined): string | null {
  const [maps, setMaps] = useState<readonly NamedMapImage[]>([]);
  useEffect(() => {
    if (!app || !path) return;
    let live = true;
    void AssetService.getInstance(app).getAssets(undefined, 'map').then((assets) => {
      if (live) setMaps(assets.flatMap((asset) => (asset.type === 'map' ? [{ name: asset.name, mapFilePath: asset.mapFilePath }] : [])));
    }).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [app, path]);
  return path ? mapImageName(path, maps) : null;
}
