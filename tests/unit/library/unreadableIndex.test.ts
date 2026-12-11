// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AssetService } from '../../../src/app/services/AssetService';
import { serializeRecord } from '../../../src/app/services/library/recordFile';
import { addStarterTokens } from '../../../src/app/services/starterTokens';
import type { SettingsService } from '../../../src/app/services/SettingsService';
import { createInMemoryApp, type InMemoryApp } from '../../mocks/inMemoryVault';

/**
 * An index that cannot be read (a write cut short, a full disk) is rebuilt
 * from the library files: nothing is trashed, no file is written with less
 * than it held, and no collection changes its uid.
 */

const CACHE = 'atlas-vtt/.atlas-data/assets-metadata.json';
const ART = 'atlas-vtt/assets/hag.webp';
const MIGRATED = 'atlas-vtt:library-files';

interface Device extends InMemoryApp {
  assets: AssetService;
}

function vaultOf(files: Record<string, string>, local: ReadonlyMap<string, unknown>): InMemoryApp {
  const vault = createInMemoryApp({ files, folders: ['atlas-vtt/collections'] });
  for (const [key, value] of local) vault.localStorage.set(key, value);
  return vault;
}

async function start(vault: InMemoryApp): Promise<Device> {
  AssetService.resetInstance();
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  return { ...vault, assets };
}

/** An index of an older version: rich collection settings, a linked player character, uids of their own. */
function olderVault(): Record<string, string> {
  return {
    [CACHE]: JSON.stringify({
      version: 2,
      vaultId: 'vault-a',
      defaultCollectionId: 'Fen',
      starterTokensAdded: true,
      collections: {
        Fen: { id: 'Fen', uid: 'uid-fen', version: 1, name: 'Fen', tags: {}, settings: { conditions: [{ id: 'mired', name: 'Mired' }], lootCurrency: 'po', diceSetId: 'bone' }, createdAt: 1, modifiedAt: 1 },
        Hills: { id: 'Hills', uid: 'uid-hills', version: 1, name: 'Hills', tags: {}, settings: { conditions: [], lootCurrency: 'gp' }, createdAt: 1, modifiedAt: 1 },
      },
      assets: {
        'token-1': { id: 'token-1', type: 'token', name: 'Bog hag', imagePath: ART, tags: ['hag'], collection: 'Fen', statblockPath: 'Bestiary/Hag.md', isPlayerCharacter: true, createdAt: 1, modifiedAt: 5 },
      },
    }),
    [ART]: 'IMG',
  };
}

/** A library this device has written to its files, then its cache cut short as a write stopped halfway would leave it. */
async function migratedWithBrokenCache(): Promise<{ files: Record<string, string>; local: ReadonlyMap<string, unknown>; library: Map<string, string> }> {
  const a = await start(vaultOf(olderVault(), new Map()));
  await a.assets.reconcileWithVault();
  a.assets.cancelScheduledChecks();
  expect(a.localStorage.get(MIGRATED)).toBe(true);
  const library = new Map([...a.files].filter(([path]) => path.startsWith('atlas-vtt/') && !path.includes('/.atlas-data/')));
  return { files: { ...Object.fromEntries(a.files), [CACHE]: a.files.get(CACHE)!.slice(0, 40) }, local: a.localStorage, library };
}

async function expectLibraryKept(device: Device, library: ReadonlyMap<string, string>): Promise<void> {
  for (const [path, content] of library) expect(device.files.get(path), path).toBe(content);
  expect([...device.files.keys()].filter((path) => path.startsWith('atlas-vtt/assets/'))).toEqual([ART]);
  const token = await device.assets.getAssetById('token-1');
  expect(token).toMatchObject({ name: 'Bog hag', tags: ['hag'], statblockPath: 'Bestiary/Hag.md', isPlayerCharacter: true });
  const collections = await device.assets.getCollections();
  expect(collections.map((collection) => [collection.id, collection.uid])).toEqual([['Fen', 'uid-fen'], ['Hills', 'uid-hills']]);
  expect(await device.assets.starterTokensAdded()).toBe(true);
}

beforeEach(() => AssetService.resetInstance());

describe('an index that cannot be read', () => {
  it('is rebuilt from the library files without trashing or thinning any of them', async () => {
    const { files, local, library } = await migratedWithBrokenCache();
    const vault = vaultOf(files, local);
    const trash = vi.spyOn(vault.app.fileManager, 'trashFile');
    const b = await start(vault);
    await b.assets.vaultChecked();
    await b.assets.reconcileWithVault();
    b.assets.cancelScheduledChecks();

    expect(trash).not.toHaveBeenCalled();
    await expectLibraryKept(b, library);
  });

  it('is read once, however many parts of Atlas ask for it while it loads', async () => {
    const { files, local, library } = await migratedWithBrokenCache();
    const vault = vaultOf(files, local);
    const trash = vi.spyOn(vault.app.fileManager, 'trashFile');
    // A second load would read the cache the rebuild saved, still empty, and finish only after the vault check filled the index.
    let checked = (): void => {};
    const vaultCheckDone = new Promise<void>((resolve) => { checked = resolve; });
    const adapter = vault.app.vault.adapter;
    const read = adapter.read.bind(adapter);
    let staleReads = 0;
    adapter.read = async (path: string): Promise<string> => {
      const text = await read(path);
      if (path === CACHE && text !== files[CACHE]) {
        staleReads++;
        await vaultCheckDone;
      }
      return text;
    };
    AssetService.resetInstance();
    const assets = AssetService.getInstance(vault.app);
    const initialized = assets.initialize();
    // Other parts of Atlas ask for the index while it is being read, retrying an unreadable file.
    await new Promise((resolve) => window.setTimeout(resolve, 50));
    const elsewhere = [assets.getAssets(), assets.getCollections()];
    await initialized;
    await assets.vaultChecked();
    checked();
    await Promise.all(elsewhere);
    assets.cancelScheduledChecks();

    expect(staleReads).toBe(0);
    expect(trash).not.toHaveBeenCalled();
    await expectLibraryKept({ ...vault, assets }, library);
  });

  it('keeps a starter token whose record is there when the library does not say they were added', async () => {
    const { files, local } = await migratedWithBrokenCache();
    const rogue = 'atlas-vtt/collections/Fen/tokens/token-starter-rogue.json';
    const record = serializeRecord({ id: 'token-starter-rogue', type: 'token', name: 'Rogue', imagePath: ART, tags: [], collection: 'Fen', statblockPath: 'Players/Rogue.md', isPlayerCharacter: true, createdAt: 1, modifiedAt: 2 });
    const library = JSON.parse(files['atlas-vtt/library.json']) as Record<string, unknown>;
    delete library.starterTokensAdded;
    const device = await start(vaultOf({ ...files, [rogue]: record, 'atlas-vtt/library.json': JSON.stringify(library) }, local));
    await device.assets.vaultChecked();
    expect(await device.assets.getAssetById('token-starter-rogue')).toMatchObject({ statblockPath: 'Players/Rogue.md', isPlayerCharacter: true });

    const settings = { getSetting: () => false } as unknown as SettingsService;
    await addStarterTokens(device.app, device.assets, settings);
    device.assets.cancelScheduledChecks();

    expect(await device.assets.getAssetById('token-starter-rogue')).toMatchObject({ statblockPath: 'Players/Rogue.md', isPlayerCharacter: true, imagePath: ART });
    expect([...device.files.keys()].filter((path) => path.startsWith('atlas-vtt/assets/Rogue'))).toEqual([]);
  });
});
