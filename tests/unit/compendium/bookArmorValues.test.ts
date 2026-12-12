import { describe, expect, it } from 'vitest';
import { bookItemOf, wornGear } from '../../../src/app/compendium/sheetPickEdits';
import { applyBookMessage, EMPTY_BOOK } from '../../../src/app/online/gm/book/bookStore';
import { parseBookItem, type BookItem } from '../../../src/app/online/protocol/book';

const PLATE = { 'item-type': 'armor', 'armor-category': 'Heavy', 'armor-class': 18, 'dex-bonus': false };
const BREASTPLATE = { 'item-type': 'armor', 'armor-category': 'Medium', 'armor-class': 14, 'dex-bonus': true, 'max-dex-bonus': 2 };
const LEATHER = { 'item-type': 'armor', 'armor-category': 'Light', 'armor-class': 11, 'dex-bonus': true };
const SHIELD = { 'item-type': 'shield', 'armor-category': 'Shield', 'armor-class': 2 };
const DAGGER = { 'item-type': 'weapon', 'weapon-category': 'Simple Melee', damage: '1d4', 'damage-type': 'Piercing' };

/** A book's item ids are 96 random bits in hex; `seed` tells them apart. */
const itemId = (seed: string): string => seed.repeat(24).slice(0, 24);
const handed = (seed: string, frontmatter: Record<string, unknown>): BookItem => ({ ...bookItemOf(seed, frontmatter, ''), id: itemId(seed), tone: null, at: 1 });

describe('the armour values a book item keeps', () => {
  it('are an armour\'s base and how much Dexterity it adds, and a shield\'s bonus', () => {
    expect(bookItemOf('Plate', PLATE, '').armor).toEqual({ kind: 'armor', base: 18, dex: 'none' });
    expect(bookItemOf('Breastplate', BREASTPLATE, '').armor).toEqual({ kind: 'armor', base: 14, dex: 'capped', maxDex: 2 });
    expect(bookItemOf('Leather', LEATHER, '').armor).toEqual({ kind: 'armor', base: 11, dex: 'full' });
    expect(bookItemOf('Shield', SHIELD, '').armor).toEqual({ kind: 'shield', bonus: 2 });
  });

  it('are none for an item that gives no armour class', () => {
    expect(bookItemOf('Dagger', DAGGER, '')).not.toHaveProperty('armor');
    expect(bookItemOf('Odd', { 'item-type': 'armor', 'armor-class': '14' }, '')).not.toHaveProperty('armor');
  });

  it('travel through the protocol\'s parser, and keep its text beside them', () => {
    const item = handed('b', BREASTPLATE);
    const read = parseBookItem(JSON.parse(JSON.stringify(item)));
    expect(read).toEqual(item);
    expect(read?.properties.find((property) => property.label === 'Armor Class')?.value).toBe('14');
  });

  it('leave an item without them, or with values it cannot read, read as before', () => {
    const { armor: _armor, ...plain } = handed('a', PLATE);
    expect(parseBookItem(plain)).toEqual(plain);
    for (const armor of [{ kind: 'armor', base: 99, dex: 'none' }, { kind: 'armor', base: 14, dex: 'capped' }, { kind: 'cloak' }, 'AC 14', null]) {
      expect(parseBookItem({ ...plain, armor })).toEqual(plain);
    }
  });

  it('give a shield in the off hand its bonus, and fall back on its text for an item handed before them', () => {
    const shield = handed('5', SHIELD);
    expect(wornGear({ items: [shield], equipped: [{ slot: 'off-hand', item: shield.id }] }, shield.id)).toEqual({ equipped: true, shield: 2 });
    const { armor: _armor, ...older } = shield;
    expect(wornGear({ items: [older], equipped: [{ slot: 'off-hand', item: shield.id }] }, shield.id)).toEqual({ equipped: true, shield: 2 });
  });

  it('stay with the item when its player edits its text', () => {
    const book = { ...EMPTY_BOOK, items: [handed('b', BREASTPLATE)] };
    const { armor: _armor, tone: _tone, at: _at, ...draft } = book.items[0]!;
    const edited = applyBookMessage(book, { t: 'book-item-put', item: { ...draft, name: 'My breastplate' } }, 5, new Set());
    expect(edited?.items[0]).toMatchObject({ name: 'My breastplate', armor: { kind: 'armor', base: 14, dex: 'capped', maxDex: 2 } });
  });
});
