// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TFolder, type TAbstractFile } from 'obsidian';
import { AssetService } from '../../../src/app/services/AssetService';
import { renameFolderInVault } from '../../../src/app/plugin/vaultFolders';
import { t } from '../../../src/app/i18n';
import { createInMemoryApp, type InMemoryApp } from '../../mocks/inMemoryVault';

const COLLECTIONS = 'atlas-vtt/collections';

afterEach(() => {
  vi.restoreAllMocks();
  AssetService.resetInstance();
});

/** An Obsidian that reports a folder's rename before it lists the folder's files at their new place. */
function reportingTheFolderFirst(vault: InMemoryApp): void {
  const rename = vault.app.fileManager.renameFile.bind(vault.app.fileManager);
  vault.app.fileManager.renameFile = async (file: TAbstractFile, to: string): Promise<void> => {
    if (file instanceof TFolder) {
      vault.emit('rename', { path: to }, file.path);
      await new Promise((resolve) => window.setTimeout(resolve, 20));
    }
    await rename(file, to);
    vault.emit('rename', vault.app.vault.getAbstractFileByPath(to), file.path);
  };
}

async function started(): Promise<{ vault: InMemoryApp; assets: AssetService }> {
  const vault = createInMemoryApp({ files: {}, folders: [COLLECTIONS] });
  AssetService.resetInstance();
  const assets = AssetService.getInstance(vault.app);
  await assets.initialize();
  return { vault, assets };
}

describe('renaming a collection', () => {
  it('waits until the vault lists the folder\'s files at their new place', async () => {
    const { vault, assets } = await started();
    await assets.createCollection('Lot2');
    reportingTheFolderFirst(vault);
    const folder = vault.app.vault.getFolderByPath(`${COLLECTIONS}/Lot2`)!;

    await renameFolderInVault(vault.app, folder, `${COLLECTIONS}/Lot3`);
    expect(vault.files.has(`${COLLECTIONS}/Lot3/collection.json`)).toBe(true);
    assets.cancelScheduledChecks();
  });

  it('twice in a row writes the collection file once in the renamed folder, without an error', async () => {
    const { vault, assets } = await started();
    await assets.createCollection('Lot2');
    reportingTheFolderFirst(vault);
    const errors = vi.spyOn(console, 'error');

    await assets.renameCollection('Lot2', 'Lot3');
    await assets.updateCollectionSettings('Lot3', { conditions: [{ id: 'c1', name: 'Mired', color: '#556b2f' }] });
    await assets.renameCollection('Lot3', 'Lot4');
    assets.cancelScheduledChecks();

    expect(errors).not.toHaveBeenCalled();
    expect([...vault.files.keys()].filter((path) => path.endsWith('/collection.json'))).toEqual([`${COLLECTIONS}/Lot4/collection.json`]);
    expect(JSON.parse(vault.files.get(`${COLLECTIONS}/Lot4/collection.json`)!)).toMatchObject({ settings: { conditions: [{ name: 'Mired' }] } });
  });

  it('says a real failure to write a library file in Obsidian\'s language', async () => {
    const { vault, assets } = await started();
    await assets.createCollection('Lot2');
    vi.spyOn(vault.app.vault, 'process').mockRejectedValue(new Error('disk full'));
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await expect(assets.updateCollectionSettings('Lot2', { conditions: [{ id: 'c1', name: 'Mired', color: '#556b2f' }] }))
      .rejects.toThrow(t('index.saveFailed', { count: 1, path: `${COLLECTIONS}/Lot2/collection.json` }));
    assets.cancelScheduledChecks();
  });
});
