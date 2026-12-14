// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { TFile, TFolder, type TAbstractFile } from 'obsidian';
import { removeSource, type CompendiumVault } from '../../../src/app/compendium/sourceInstall';
import { obsidianCompendiumVault } from '../../../src/app/compendium/obsidianCompendiumVault';
import type { InstalledSource } from '../../../src/app/compendium/installedSources';
import { SOURCE_FORMAT, SOURCE_TYPE } from '../../../src/app/compendium/sourceFormat';
import { sha256 } from '../../../src/app/utils/hashing';
import { createInMemoryApp, type InMemoryApp } from '../../mocks/inMemoryVault';

const SYSTEM = 'Compendium/D&D 5e 2024';
const ROOT = `${SYSTEM}/SRD 5.2.1`;

async function installedBook(notes: number): Promise<{ vault: InMemoryApp; record: InstalledSource }> {
  const files: Record<string, string> = {};
  const recorded: InstalledSource['files'] = {};
  for (let n = 0; n < notes; n++) {
    const path = `${ROOT}/Monsters/Monster ${n}.md`;
    files[path] = `Monster ${n}`;
    recorded[path] = { sha256: await sha256(new TextEncoder().encode(files[path]!).buffer) };
  }
  const vault = createInMemoryApp({ files, folders: ['Compendium'] });
  const record: InstalledSource = {
    manifest: { format: SOURCE_FORMAT, type: SOURCE_TYPE, id: 'dnd5e-2024/srd-5.2.1', system: { id: 'dnd5e-2024', name: 'D&D 5e 2024' }, book: { id: 'srd-5.2.1', name: 'SRD 5.2.1' }, version: 1, language: 'en', root: ROOT },
    installedAt: 1,
    files: recorded,
  };
  return { vault, record };
}

/** An Obsidian whose list of a folder's children learns of a trash only later, from its file watcher. */
function laggingIndex(vault: InMemoryApp): void {
  const trashed = new Set<string>();
  const trash = vault.app.fileManager.trashFile.bind(vault.app.fileManager);
  vault.app.fileManager.trashFile = async (file: TAbstractFile): Promise<void> => {
    if (file instanceof TFile) trashed.add(file.path);
    await trash(file);
  };
  const folderOf = vault.app.vault.getFolderByPath.bind(vault.app.vault);
  vault.app.vault.getFolderByPath = (path: string): TFolder | null => {
    const folder = folderOf(path);
    if (!folder) return null;
    for (const ghost of trashed) {
      if (ghost.slice(0, ghost.lastIndexOf('/')) !== path) continue;
      const stale = new TFile();
      stale.path = ghost;
      folder.children.push(stale);
    }
    return folder;
  };
}

describe('removing a compendium source', () => {
  it('reports its progress through every file, up to the total', async () => {
    const { vault, record } = await installedBook(30);
    const progress = vi.fn();
    const result = await removeSource(obsidianCompendiumVault(vault.app), record, progress);

    expect(result.removed).toBe(30);
    expect(progress.mock.calls).toEqual([[25, 30], [30, 30]]);
  });

  it('keeps a note the GM changed, and counts the files it went through', async () => {
    const { vault, record } = await installedBook(3);
    vault.files.set(`${ROOT}/Monsters/Monster 1.md`, 'My monster');
    const progress = vi.fn();
    const result = await removeSource(obsidianCompendiumVault(vault.app), record, progress);

    expect(result).toEqual({ removed: 2, kept: [`${ROOT}/Monsters/Monster 1.md`] });
    expect(progress).toHaveBeenLastCalledWith(3, 3);
    expect(vault.folders.has(SYSTEM)).toBe(true);
  });

  it('takes the system\'s folder along with its last book, while Obsidian still lists what was trashed, and keeps Compendium', async () => {
    const { vault, record } = await installedBook(2);
    laggingIndex(vault);
    await removeSource(obsidianCompendiumVault(vault.app), record);

    expect(vault.folders.has(ROOT)).toBe(false);
    expect(vault.folders.has(SYSTEM)).toBe(false);
    expect(vault.folders.has('Compendium')).toBe(true);
  });

  it('keeps the system\'s folder while another book of it is there', async () => {
    const { vault, record } = await installedBook(2);
    vault.files.set(`${SYSTEM}/Homebrew/Sword.md`, 'A sword');
    vault.folders.add(`${SYSTEM}/Homebrew`);
    await removeSource(obsidianCompendiumVault(vault.app) as CompendiumVault, record);

    expect(vault.folders.has(SYSTEM)).toBe(true);
    expect(vault.files.has(`${SYSTEM}/Homebrew/Sword.md`)).toBe(true);
  });
});
