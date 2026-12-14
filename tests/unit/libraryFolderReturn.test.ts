// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Plugin, TFile } from 'obsidian';
import { LibraryFolderMoves } from '../../src/app/services/vault-sync/libraryFolderMoves';
import { MapTabsAway } from '../../src/app/plugin/mapTabsAway';
import { registerVaultSync } from '../../src/app/plugin/vaultSync';
import { AssetService } from '../../src/app/services/AssetService';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const leaves = vi.hoisted(() => ({ tabs: [] as Array<{ id: string; filePath: string }>, active: null as string | null, opened: [] as string[] }));
vi.mock('../../src/app/plugin/atlasLeaves', () => ({
  closeMapTab: vi.fn(),
  getLoadedAtlasView: vi.fn(() => (leaves.tabs.length === 0 ? null : { tabMetaStore: { getState: () => ({ tabs: leaves.tabs, activeTabId: leaves.active }) } })),
  openMapInView: vi.fn(async (_app: unknown, file: TFile) => { leaves.opened.push(file.path); }),
}));
const notices = vi.hoisted(() => [] as Array<{ message: string; hide: () => void; hidden: boolean }>);
vi.mock('../../src/app/ui/notice', () => ({
  showNotice: (message: string) => {
    const notice = { message, hidden: false, hide(): void { notice.hidden = true; } };
    notices.push(notice);
    return notice;
  },
}));
vi.mock('obsidian', async (importOriginal) => ({
  ...await importOriginal<typeof import('obsidian')>(),
  debounce: (callback: () => void) => Object.assign(() => callback(), { cancel: (): void => {} }),
}));

const SCENES = ['Castle', 'Hex', 'Crypt'].map((name) => `atlas-vtt/collections/Default/scenes/${name}.atlasmap`);

afterEach(() => {
  leaves.tabs = [];
  leaves.active = null;
  leaves.opened = [];
  notices.length = 0;
  AssetService.resetInstance();
});

describe('the library folder leaving and coming back', () => {
  it('is told from other renames, also when it moves on while away', () => {
    const moves = new LibraryFolderMoves();
    expect(moves.isLeaving('atlas-vtt', 'Items/atlas-vtt')).toBe(true);
    expect(moves.isLeaving('atlas-vtt/library.json', 'Items/atlas-vtt/library.json')).toBe(true);
    // Something else renamed meanwhile ends the reports of what left.
    expect(moves.isLeaving('Notes/a.md', 'Notes/b.md')).toBe(false);
    expect(moves.isReturning('Notes/b.md', 'atlas-vtt')).toBe(false);
    expect(moves.isLeaving('Items/atlas-vtt', 'Archive/atlas-vtt')).toBe(false);
    expect(moves.isReturning('Items/atlas-vtt', 'atlas-vtt')).toBe(false);
    expect(moves.isReturning('Archive/atlas-vtt', 'atlas-vtt')).toBe(true);
    // Once back it is no longer away.
    expect(moves.isReturning('Archive/atlas-vtt', 'atlas-vtt')).toBe(false);
  });

  it('opens the map\'s scene tabs again in their order, the one in front last', async () => {
    const vault = createInMemoryApp({ files: Object.fromEntries(SCENES.map((path) => [path, '{}'])) });
    leaves.tabs = SCENES.map((filePath, index) => ({ id: `t${index}`, filePath }));
    leaves.active = 't1';
    const away = new MapTabsAway();
    away.remember(vault.app);
    expect(away.waiting).toBe(true);

    await away.reopen(vault.app);
    expect(leaves.opened).toEqual([...SCENES, SCENES[1]]);
    expect(away.waiting).toBe(false);
  });

  it('hides the notice once the folder is back, and opens the tabs after the library is checked again', async () => {
    const vault = createInMemoryApp({ files: { ...Object.fromEntries(SCENES.map((path) => [path, '{}'])) }, folders: ['atlas-vtt/collections'] });
    leaves.tabs = SCENES.map((filePath, index) => ({ id: `t${index}`, filePath }));
    leaves.active = 't2';
    registerVaultSync({ app: vault.app, register: vi.fn(), registerEvent: vi.fn() } as unknown as Plugin);
    const folder = (path: string): unknown => ({ path });

    vault.emit('rename', folder('Items/atlas-vtt'), 'atlas-vtt');
    expect(notices).toHaveLength(1);
    expect(notices[0]!.hidden).toBe(false);

    vault.emit('rename', folder('atlas-vtt'), 'Items/atlas-vtt');
    expect(notices[0]!.hidden).toBe(true);
    await vi.waitFor(() => expect(leaves.opened).toEqual(SCENES));
  });
});
