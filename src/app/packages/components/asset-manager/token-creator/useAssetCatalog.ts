import { useEffect, useState } from 'react';
import type { App } from 'obsidian';
import { AssetService, type CollectionMetadata } from '../../../../services/AssetService';
import { runInBackground } from '../../../../utils/backgroundTask';

export interface AssetCatalog {
  assetService: AssetService | null;
  collections: CollectionMetadata[];
}

/** Loads the asset service and the collections the creator can assign, and follows them while open. */
export function useAssetCatalog(app: App | null | undefined, isOpen: boolean): AssetCatalog {
  const [assetService, setAssetService] = useState<AssetService | null>(null);
  const [collections, setCollections] = useState<CollectionMetadata[]>([]);

  useEffect(() => {
    if (!app) return;
    const service = AssetService.getInstance(app);
    runInBackground(service.initialize().then(() => setAssetService(service)), 'Initializing asset service');
  }, [app]);

  // Read when it opens and again whenever collections come, go or are renamed while it is open.
  useEffect(() => {
    if (!app || !assetService || !isOpen) return;
    let current = true;
    const read = (): void => {
      assetService.getCollections()
        .then((data) => { if (current) setCollections(data); })
        .catch((error) => console.error('[TokenCreator] Error loading collections:', error));
    };
    read();
    const ref = app.workspace.on('atlas-vtt:collections-changed', read);
    return () => {
      current = false;
      app.workspace.offref(ref);
    };
  }, [app, assetService, isOpen]);

  return { assetService, collections };
}
