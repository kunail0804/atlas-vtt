// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AssetService } from '../../src/app/services/AssetService';
import { useAssetCatalog } from '../../src/app/packages/components/asset-manager/token-creator/useAssetCatalog';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

/** Workspace events that reach their listeners, as Obsidian's do. */
function liveWorkspace(vault: InMemoryApp): { listeners: () => number } {
  const refs = new Set<{ name: string; callback: () => void }>();
  Object.assign(vault.app.workspace, {
    on: (name: string, callback: () => void) => { const ref = { name, callback }; refs.add(ref); return ref; },
    offref: (ref: { name: string; callback: () => void }) => { refs.delete(ref); },
    trigger: (name: string) => { for (const ref of [...refs]) if (ref.name === name) ref.callback(); },
  });
  return { listeners: () => refs.size };
}

afterEach(() => AssetService.resetInstance());

describe('the collections a creator or the dungeon generator offers', () => {
  it('follow collections created, renamed and deleted while it is open', async () => {
    const vault = createInMemoryApp({ files: {}, folders: ['atlas-vtt/collections'] });
    const workspace = liveWorkspace(vault);
    AssetService.resetInstance();
    const assets = AssetService.getInstance(vault.app);
    await assets.initialize();
    const { result, unmount } = renderHook(() => useAssetCatalog(vault.app, true));
    const names = (): string[] => result.current.collections.map((collection) => collection.name).sort();
    await waitFor(() => expect(names()).toEqual(['Default']));

    await act(async () => { await assets.createCollection('Tempdonjon'); });
    await waitFor(() => expect(names()).toEqual(['Default', 'Tempdonjon']));
    await act(async () => { await assets.renameCollection('Tempdonjon', 'Crypt'); });
    await waitFor(() => expect(names()).toEqual(['Crypt', 'Default']));
    await act(async () => { await assets.deleteCollection('Crypt'); });
    await waitFor(() => expect(names()).toEqual(['Default']));

    unmount();
    expect(workspace.listeners()).toBe(0);
    assets.cancelScheduledChecks();
  });
});
