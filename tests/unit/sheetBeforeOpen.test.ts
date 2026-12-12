import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';

const order = vi.hoisted(() => [] as string[]);
const fakes = vi.hoisted(() => ({
  characterNotes: new Set<string>(),
  createFails: false,
}));
vi.mock('../../src/app/statblocks/editor/openStatblockEditor', () => ({
  openStatblockEditor: vi.fn(async (_app: unknown, { notePath }: { notePath: string }) => { order.push(`open ${notePath}`); }),
}));
vi.mock('../../src/app/sheets/characterTemplates', () => ({
  isCharacterNote: (_app: unknown, path: string | undefined) => path !== undefined && fakes.characterNotes.has(path),
  characterTemplateOf: () => null,
}));
vi.mock('../../src/app/sheets/createCharacterNote', () => ({
  createCharacterNote: vi.fn(async (_app: unknown, { name }: { name: string }) => {
    if (fakes.createFails) throw new Error('disk full');
    order.push(`create ${name}`);
    return { path: `Characters/${name}.md` };
  }),
}));
vi.mock('../../src/app/sheets/migrateSheets', () => ({ migrateCharacterSheets: vi.fn() }));
vi.mock('../../src/app/ui/notice', () => ({ showNotice: vi.fn() }));

import { characterSheetEntry, openOrCreateSheet, sheetsForPlayerCharacters } from '../../src/app/sheets/sheetEntries';

const app = {} as App;
const beforeOpen = vi.fn(() => { order.push('close'); });

beforeEach(() => {
  order.length = 0;
  beforeOpen.mockClear();
  fakes.characterNotes = new Set(['Characters/Ranger.md']);
  fakes.createFails = false;
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('what covers the workspace makes way for a sheet', () => {
  it('right before a linked sheet opens', async () => {
    expect(await openOrCreateSheet(app, { name: 'Ranger', imagePath: 'r.png', statblockPath: 'Characters/Ranger.md' }, beforeOpen)).toBe(true);
    expect(order).toEqual(['close', 'open Characters/Ranger.md']);
  });

  it('right before a new sheet opens, once it was created', async () => {
    expect(await openOrCreateSheet(app, { name: 'Rogue', imagePath: 'g.png' }, beforeOpen)).toBe(true);
    expect(order).toEqual(['create Rogue', 'close', 'open Characters/Rogue.md']);
  });

  it('not when nothing opens: a token linked to a monster\'s statblock', async () => {
    expect(await openOrCreateSheet(app, { name: 'Ogre', imagePath: 'o.png', statblockPath: 'Bestiary/Ogre.md' }, beforeOpen)).toBe(false);
    expect(beforeOpen).not.toHaveBeenCalled();
  });

  it('not when creating the sheet failed', async () => {
    fakes.createFails = true;
    expect(await openOrCreateSheet(app, { name: 'Rogue', imagePath: 'g.png' }, beforeOpen)).toBe(false);
    expect(beforeOpen).not.toHaveBeenCalled();
  });

  it('from the menu entry, which the map calls without one', async () => {
    characterSheetEntry(app, { name: 'Ranger', imagePath: 'r.png', statblockPath: 'Characters/Ranger.md' }, beforeOpen)?.onClick?.();
    await vi.waitFor(() => expect(order).toEqual(['close', 'open Characters/Ranger.md']));
    order.length = 0;
    characterSheetEntry(app, { name: 'Ranger', imagePath: 'r.png', statblockPath: 'Characters/Ranger.md' })?.onClick?.();
    await vi.waitFor(() => expect(order).toEqual(['open Characters/Ranger.md']));
  });

  it('for new player characters only where one has no sheet yet', async () => {
    await sheetsForPlayerCharacters(app, [{ name: 'Ranger', imagePath: 'r.png', statblockPath: 'Characters/Ranger.md' }], beforeOpen);
    expect(beforeOpen).not.toHaveBeenCalled();
    await sheetsForPlayerCharacters(app, [{ name: 'Rogue', imagePath: 'g.png' }, { name: 'Bard', imagePath: 'b.png' }], beforeOpen);
    expect(order).toEqual(['create Rogue', 'close', 'open Characters/Rogue.md', 'create Bard']);
  });
});
