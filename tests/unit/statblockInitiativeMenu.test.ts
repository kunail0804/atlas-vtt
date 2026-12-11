// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Menu, type App, type Plugin, type TFile } from 'obsidian';

const spawned = vi.hoisted(() => ({ spawn: vi.fn(async () => undefined), notice: vi.fn(), tokens: [] as unknown[] }));
vi.mock('../../src/app/packages/components/asset-manager/utils/tokenSpawnService', () => ({ spawnTokenAsset: spawned.spawn }));
vi.mock('../../src/app/ui/notice', () => ({ showNotice: spawned.notice }));
vi.mock('../../src/app/packages/components/asset-manager/utils/assetFormatters', () => ({
  formatServiceAsset: (asset: { id: string }) => ({ ...asset, type: 'tokens' }),
}));
vi.mock('../../src/app/services/AssetService', () => ({
  AssetService: { getInstance: () => ({ getTokenAssets: async () => spawned.tokens }) },
}));

import { addStatblockCombatant, registerStatblockInitiativeMenu } from '../../src/app/initiative/statblockCombatant';
import { FenceStatblockNotes } from '../../src/app/statblocks/notes/fenceStatblockNotes';
import { t } from '../../src/app/i18n';
import { creatureVault, type CreatureVault } from '../mocks/creatureVault';

let vault: CreatureVault;

/** The file menu Obsidian would open on `path`, with Atlas' handler run on it. */
function fileMenu(path: string): Menu {
  const menu = new Menu();
  vault.workspace.trigger('file-menu', menu, vault.app.vault.getAbstractFileByPath(path));
  return menu;
}

function addItem(menu: Menu): { title: string; handler: (() => unknown) | null } | undefined {
  return (menu as unknown as { items: { title: string; handler: (() => unknown) | null }[] }).items
    .find((item) => item.title === t('initiative.addStatblock'));
}

beforeEach(async () => {
  vault = creatureVault();
  vault.files.set('Bestiary/Wolf.md', '# Wolf\n\n```statblock\nname: Wolf\n```\n');
  vault.files.set('Notes/Code.md', '```js\nconst a = 1;\n```');
  const { getFileCache } = vault.app.metadataCache;
  // Obsidian's cache lists a fenced block as a `code` section, whatever its language.
  Object.assign(vault.app.metadataCache, {
    getFileCache: (file: TFile) => ({
      ...getFileCache(file),
      sections: (vault.files.get(file.path) ?? '').includes('```') ? [{ type: 'code' }] : [{ type: 'paragraph' }],
    }),
  });
  Object.assign(vault.app.workspace, { onLayoutReady: (callback: () => void) => callback() });
  spawned.spawn.mockClear();
  spawned.notice.mockClear();
  spawned.tokens = [{ id: 'orc-token', type: 'token', statblockPath: 'Bestiary/Orc.md' }];
  registerStatblockInitiativeMenu({ app: vault.app, registerEvent: () => undefined } as unknown as Plugin);
  await vi.waitFor(() => expect(FenceStatblockNotes.forApp(vault.app).has('Bestiary/Orc.md')).toBe(true));
});

afterEach(() => {
  FenceStatblockNotes.release(vault.app as App);
  delete (window as { FantasyStatblocks?: unknown }).FantasyStatblocks;
});

describe('"Add to initiative" on statblock notes', () => {
  it('is offered on a fence note a library token links, and adds its creature', async () => {
    const item = addItem(fileMenu('Bestiary/Orc.md'));
    expect(item).toBeDefined();
    await addStatblockCombatant(vault.app, 'Bestiary/Orc.md');
    expect(spawned.spawn).toHaveBeenCalledTimes(1);
    expect(spawned.spawn.mock.calls[0]).toEqual([expect.anything(), expect.objectContaining({ id: 'orc-token' }), 1, 'beside']);
  });

  it('is offered on a fence note no token links, which says so', async () => {
    expect(addItem(fileMenu('Bestiary/Wolf.md'))).toBeDefined();
    await addStatblockCombatant(vault.app, 'Bestiary/Wolf.md');
    expect(spawned.spawn).not.toHaveBeenCalled();
    expect(spawned.notice).toHaveBeenCalledWith(t('initiative.noStatblockToken'));
  });

  it('is offered on a frontmatter statblock and never on an ordinary note', () => {
    expect(addItem(fileMenu('Bestiary/Goblin.md'))).toBeDefined();
    expect(addItem(fileMenu('Notes/Plain.md'))).toBeUndefined();
    expect(addItem(fileMenu('Notes/Code.md'))).toBeUndefined();
  });

  it('follows a note that gains or loses its fence, a rename and a deletion', () => {
    vault.metadata.trigger('changed', { path: 'Notes/Plain.md' }, '```statblock\nname: Rat\n```');
    expect(addItem(fileMenu('Notes/Plain.md'))).toBeDefined();
    vault.metadata.trigger('changed', { path: 'Bestiary/Wolf.md' }, '# Wolf, now prose');
    expect(addItem(fileMenu('Bestiary/Wolf.md'))).toBeUndefined();
    vault.vault.trigger('rename', { path: 'Bestiary/Ork.md' }, 'Bestiary/Orc.md');
    const notes = FenceStatblockNotes.forApp(vault.app);
    expect(notes.has('Bestiary/Ork.md')).toBe(true);
    expect(notes.has('Bestiary/Orc.md')).toBe(false);
    vault.vault.trigger('delete', { path: 'Bestiary/Ork.md' });
    expect(notes.has('Bestiary/Ork.md')).toBe(false);
  });

  it('opens the menu without the entry, and without an error, for a fence note not read yet', () => {
    FenceStatblockNotes.release(vault.app);
    expect(() => fileMenu('Bestiary/Wolf.md')).not.toThrow();
    expect(addItem(fileMenu('Bestiary/Wolf.md'))).toBeUndefined();
  });
});
