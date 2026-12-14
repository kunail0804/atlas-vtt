import { describe, expect, it } from 'vitest';
import { installSource, removeSource, readInstalledSource, type CompendiumVault } from '../../../src/app/compendium/sourceInstall';
import { SOURCE_FORMAT, SOURCE_TYPE, type CompendiumSourceManifest } from '../../../src/app/compendium/sourceFormat';
import type { OpenedSource } from '../../../src/app/compendium/sourceZip';
import { sha256 } from '../../../src/app/utils/hashing';
import { CompendiumService } from '../../../src/app/compendium/CompendiumService';
import { installRecordPath } from '../../../src/app/compendium/installedSources';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

const ROOT = 'Compendium/D&D 5e 2024/Test book';
const SWORD = `${ROOT}/Items/Sword.md`;
const SHIELD = `${ROOT}/Items/Shield.md`;

/** A vault in memory: files by path, folders as the parents of the files. */
function memoryVault(): CompendiumVault & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  const text = (path: string): string | null => (files.has(path) ? new TextDecoder().decode(files.get(path)) : null);
  return {
    files,
    fingerprint: async (path) => (files.has(path) ? sha256(files.get(path)!.slice().buffer) : null),
    write: async (path, data) => { files.set(path, data); },
    trash: async (path) => { files.delete(path); },
    trashEmptyFolders: async () => {},
    hasFolder: async (path) => [...files.keys()].some((file) => file.startsWith(`${path}/`)),
    readText: async (path) => text(path),
    writeText: async (path, value) => { files.set(path, new TextEncoder().encode(value)); },
  };
}

async function bookSource(): Promise<OpenedSource> {
  const contents = new Map([[SWORD, 'A sword.'], [SHIELD, 'A shield.']]);
  const manifest: CompendiumSourceManifest = {
    format: SOURCE_FORMAT, type: SOURCE_TYPE, id: 'dnd5e-2024/test-book',
    system: { id: 'dnd5e-2024', name: 'D&D 5e 2024' }, book: { id: 'test-book', name: 'Test book' },
    version: 4, language: 'en', root: ROOT,
    files: await Promise.all([...contents].map(async ([path, body]) => ({ path, sha256: await sha256(new TextEncoder().encode(body).buffer) }))),
  };
  return { manifest, read: async (path) => new TextEncoder().encode(contents.get(path)!) };
}

/** Deletes every file under the book's folder, as the GM deleting the folder in Obsidian does; the install record stays. */
function deleteFolder(vault: ReturnType<typeof memoryVault>): void {
  for (const path of [...vault.files.keys()]) if (path.startsWith(`${ROOT}/`)) vault.files.delete(path);
}

describe('installing a compendium source', () => {
  it('writes every note again when the book\'s folder left the vault, and counts nothing as kept', async () => {
    const vault = memoryVault();
    const source = await bookSource();
    await installSource(vault, source);
    deleteFolder(vault);

    const result = await installSource(vault, source);
    expect(result).toMatchObject({ written: 2, removed: 0, kept: [] });
    expect(vault.files.has(SWORD) && vault.files.has(SHIELD)).toBe(true);
  });

  it('keeps a note the GM deleted from a book whose folder is still there, and counts it', async () => {
    const vault = memoryVault();
    const source = await bookSource();
    await installSource(vault, source);
    vault.files.delete(SHIELD);

    const result = await installSource(vault, source);
    expect(result).toMatchObject({ written: 0, kept: [SHIELD] });
    expect(vault.files.has(SHIELD)).toBe(false);
  });

  it('leaves the install record of a book whose folder is gone in place, so a sync still delivering it loses nothing', async () => {
    const vault = memoryVault();
    const source = await bookSource();
    await installSource(vault, source);
    deleteFolder(vault);

    const record = await readInstalledSource(vault, source.manifest.id);
    expect(record?.manifest.root).toBe(ROOT);
    expect(await removeSource(vault, record!)).toMatchObject({ removed: 0, kept: [] });
  });
});

describe('the installed sources', () => {
  it('leave out a book whose folder was deleted in Obsidian, and keep its record', async () => {
    const source = await bookSource();
    const { files: _files, ...manifest } = source.manifest;
    const record = installRecordPath(manifest.id);
    const vault = createInMemoryApp({ files: { [record]: JSON.stringify({ manifest, installedAt: 1, files: { [SWORD]: { sha256: 'x' } } }), [SWORD]: 'A sword.' } });
    const service = CompendiumService.forApp(vault.app);
    expect((await service.installed()).map((installed) => installed.manifest.id)).toEqual([manifest.id]);

    for (const path of [...vault.files.keys()]) if (path.startsWith(`${ROOT}/`)) vault.files.delete(path);
    for (const folder of [...vault.folders]) if (folder === ROOT || folder.startsWith(`${ROOT}/`)) vault.folders.delete(folder);
    expect(await service.installed()).toEqual([]);
    expect(vault.files.has(record)).toBe(true);
  });
});
