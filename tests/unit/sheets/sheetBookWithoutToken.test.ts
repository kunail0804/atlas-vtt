import { TFile, type App } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BookShelf } from '../../../src/app/online/gm/book/BookShelf';
import { setActiveShelf } from '../../../src/app/online/gm/book/activeShelf';
import { EMPTY_BOOK } from '../../../src/app/online/gm/book/bookStore';
import type { TokenAsset } from '../../../src/app/services/AssetService';
import { bookPlaces } from '../../../src/app/sheets/SheetBook';
import { applySheetPick } from '../../../src/app/sheets/sheetPick';
import { SHEET_BOOK_KEY } from '../../../src/app/sheets/sheetOwnBook';
import type { NotePatch } from '../../../src/app/statblocks/notes/patchTypes';

const SHEET = 'Personnages/Lia.md';
const PLATE = 'Compendium/dnd5e-2014/srd-5.1/Equipment/Plate Armor.md';

const vault = vi.hoisted(() => ({ tokens: [] as TokenAsset[], notes: new Map<string, Record<string, unknown>>() }));

vi.mock('../../../src/app/services/AssetService', () => ({
  AssetService: { getInstance: () => ({ loadedTokenAssets: () => vault.tokens, getCollection: () => Promise.resolve({ name: 'Campagne' }) }) },
}));
vi.mock('../../../src/app/statblocks/notes/NoteFieldWriter', () => ({
  NoteFieldWriter: {
    forApp: () => ({
      patchNow: async (path: string, build: (note: Record<string, unknown> | null) => NotePatch[]) => {
        const note = vault.notes.get(path) ?? {};
        const patches = build(note);
        for (const patch of patches) if (patch.op === 'set') note[String(patch.path[0])] = patch.next;
        vault.notes.set(path, note);
        return { applied: patches, conflicts: [], backend: 'vault', problem: null };
      },
    }),
  },
}));

const PLATE_TEXT = '---\natlas-compendium: item\nname: Plate Armor\nitem-type: armor\narmor-category: Heavy\narmor-class: 18\ndex-bonus: false\n---\nHeavy plates.\n';

function app(): App {
  const files = new Map([[SHEET, new TFile(SHEET)], [PLATE, new TFile(PLATE)]]);
  return {
    vault: {
      getAbstractFileByPath: (path: string) => files.get(path) ?? null,
      getFileByPath: (path: string) => files.get(path) ?? null,
      cachedRead: () => Promise.resolve(PLATE_TEXT),
    },
    metadataCache: { getFileCache: (file: TFile) => ({ frontmatter: vault.notes.get(file.path) }) },
  } as unknown as App;
}

const LIA = { id: 'lia-token', name: 'Lia', imagePath: 'lia.png', collection: 'c', statblockPath: SHEET, createdAt: 1 } as TokenAsset;
let shelf: BookShelf;

beforeEach(() => {
  vault.tokens = [];
  vault.notes = new Map([[SHEET, { statblock: true, 'atlas-template': 'builtin:5e-2014-character', name: 'Lia', stats: [10, 14, 10, 10, 10, 10] }]]);
  shelf = new BookShelf();
  setActiveShelf(shelf);
});
afterEach(() => setActiveShelf(null));

describe('the book of a sheet no token is linked to', () => {
  it('takes an armour picked from the compendium and wears it', async () => {
    const done = await applySheetPick(app(), SHEET, 'armor', PLATE);
    expect(done).toEqual({ sheet: true, book: true });
    const id = vault.notes.get(SHEET)?.[SHEET_BOOK_KEY];
    expect(id).toMatch(/^[0-9a-f]{24}$/);
    const book = shelf.of(`sheet-${String(id)}`);
    expect(book.items.map((item) => [item.name, item.armor])).toEqual([['Plate Armor', { kind: 'armor', base: 18, dex: 'none' }]]);
    expect(book.equipped.map((entry) => entry.slot)).toEqual(['armour']);
    expect(vault.notes.get(SHEET)?.ac).toBe(18);
  });

  it('keeps its key in the note, so the same book is found again after a rename', async () => {
    const first = await bookPlaces(app(), new TFile(SHEET));
    const renamed = 'Personnages/Lia la brave.md';
    vault.notes.set(renamed, vault.notes.get(SHEET)!);
    const files = app();
    (files.vault as unknown as { getAbstractFileByPath: (path: string) => TFile }).getAbstractFileByPath = (path) => new TFile(path);
    expect((await bookPlaces(files, new TFile(renamed))).map((place) => place.key)).toEqual(first.map((place) => place.key));
  });

  it('goes to the token linked later where its book is empty, and is not shown twice', async () => {
    await applySheetPick(app(), SHEET, 'armor', PLATE);
    const sheetKey = `sheet-${String(vault.notes.get(SHEET)?.[SHEET_BOOK_KEY])}`;
    vault.tokens = [LIA];
    const places = await bookPlaces(app(), new TFile(SHEET));
    expect(places.map((place) => place.key)).toEqual(['lia-token']);
    expect(shelf.of('lia-token').items.map((item) => item.name)).toEqual(['Plate Armor']);
    expect(shelf.of(sheetKey)).toEqual(EMPTY_BOOK);
  });

  it('stays beside the token\'s where the token\'s already holds something', async () => {
    await applySheetPick(app(), SHEET, 'armor', PLATE);
    const sheetKey = `sheet-${String(vault.notes.get(SHEET)?.[SHEET_BOOK_KEY])}`;
    const token = { ...EMPTY_BOOK, purse: [{ coin: 'po', amount: 5 }] } as unknown as typeof EMPTY_BOOK;
    shelf.keep('lia-token', token, 'gm');
    vault.tokens = [LIA];
    expect((await bookPlaces(app(), new TFile(SHEET))).map((place) => place.key)).toEqual(['lia-token', sheetKey]);
    expect(shelf.of(sheetKey).items).toHaveLength(1);
  });
});
