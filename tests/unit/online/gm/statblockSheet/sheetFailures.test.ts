import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetStoring } from '../../../../../src/app/online/gm/assets/assetUses.ts';
import { SHEET_TEXT_STORE_MS, STATBLOCK_DRAW_MS, STATBLOCK_READ_MS } from '../../../../../src/app/online/gm/book/statblockDeadline.ts';
import { FAILED_STATBLOCK, NO_STATBLOCK, StatblockSheets } from '../../../../../src/app/online/gm/book/statblockSheets.ts';
import type { ResolvedStatblock } from '../../../../../src/app/statblocks/model/resolvedTypes';
import type { StatblockTemplate } from '../../../../../src/app/statblocks/model/templateTypes';
import { templateOf } from '../../../statblocks/render/sheetTestKit';
import { fakeStoring } from '../fakeStoring.ts';
import { resolvedOf } from './sheetKit';

// A player's statblock that cannot be read or drawn is one their page is told about, never one it waits for without end (#309).
const PATH = 'Bestiaire/Mage recette.md';
const ANA = 'ana';
const TEMPLATE: StatblockTemplate = templateOf(
  [{ key: 'name', label: 'Name', type: 'text' }, { key: 'hp', label: 'Hit points', type: 'number', meaning: 'hit-points' }, { key: 'traits', label: 'Traits', type: 'entries' }],
  [{ id: 'sect0001', type: 'section', heading: 'Features', blocks: [{ id: 'list0001', type: 'entries', field: 'traits' }] }],
);
/** A trait too long for a sheet's opening: its whole text is stored for the player. */
const LONG = 'The mage weaves a long spell. '.repeat(200);
const ABILITIES: StatblockTemplate = templateOf(
  [{ key: 'name', label: 'Name', type: 'text' }, { key: 'actions', label: 'Actions', type: 'entries' }],
  [{ id: 'tabs0001', type: 'tabs', heading: 'Combat', blocks: [{ id: 'tab00001', type: 'section', heading: 'Actions', blocks: [{ id: 'list0001', type: 'entries', field: 'actions' }] }] }],
);
const MAGE: ResolvedStatblock = resolvedOf(TEMPLATE, { name: 'Mage recette', hp: 40, traits: [{ name: 'Arcane', desc: LONG }] });
const never = <T>(): Promise<T> => new Promise<T>(() => undefined);
/** The table's timers as the GM's side hands them on, on the test's fake clock. */
const TIMERS = { setTimer: (run: () => void, ms: number): number => setTimeout(run, ms) as unknown as number, clearTimer: (timer: number): void => clearTimeout(timer) };

describe('a player\'s statblock that cannot be prepared', () => {
  let failed: string[];
  let changed: number;
  const sheets = (read: () => Promise<ResolvedStatblock | null>, stored?: AssetStoring, readLink?: () => Promise<string | null>): StatblockSheets =>
    new StatblockSheets({ read, now: () => 0, changed: () => void (changed += 1), failed: (path) => void failed.push(path), stored, timers: TIMERS, ...(readLink && { readLink }) });
  /**
   * Asks for the statblock, lets `ms` pass and the real work in between (hashing takes the crypto's
   * own time) and asks again, until it is drawn or `tries` ran out.
   */
  const drawnAfter = async (held: StatblockSheets, ms: number, tries = 5_000): Promise<ReturnType<StatblockSheets['drawn']>> => {
    for (let index = 0; index < tries; index += 1) {
      const drawn = held.drawn(PATH, ANA, [], undefined);
      if (drawn !== undefined) return drawn;
      if (index < 4) await vi.advanceTimersByTimeAsync(ms);
      await new Promise((resolve) => setImmediate(resolve));
    }
    return held.drawn(PATH, ANA, [], undefined);
  };

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    failed = [];
    changed = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is drawn when its note is read, whole texts stored', async () => {
    const drawn = await drawnAfter(sheets(() => Promise.resolve(MAGE), fakeStoring()), 0);
    expect(drawn?.statblock?.displayName).toBe('Mage recette');
    expect(drawn?.texts).toHaveLength(1);
    expect(failed).toEqual([]);
  });

  it('is told as failed where the note cannot be read, and the GM hears of it once', async () => {
    const held = sheets(() => Promise.reject(new Error('unreadable')));
    expect(await drawnAfter(held, 0)).toBe(FAILED_STATBLOCK);
    expect(held.drawn(PATH, ANA, [], undefined)).toBe(FAILED_STATBLOCK);
    expect(failed).toEqual([PATH]);
  });

  it('is told as failed where reading the note never ends', async () => {
    const drawn = await drawnAfter(sheets(never), STATBLOCK_READ_MS);
    expect(drawn).toBe(FAILED_STATBLOCK);
    expect(failed).toEqual([PATH]);
  });

  it('is told as failed where drawing it throws', async () => {
    const broken = Object.defineProperty({ ...MAGE }, 'template', { get: () => { throw new Error('broken note'); } });
    const drawn = await drawnAfter(sheets(() => Promise.resolve(broken)), 0);
    expect(drawn).toBe(FAILED_STATBLOCK);
    expect(failed).toEqual([PATH]);
  });

  it('is told as failed where drawing it never ends', async () => {
    // An ability without a description whose name links a heading the GM's side never reads.
    const linked = resolvedOf(ABILITIES, { name: 'Mage recette', actions: [{ name: '[[#Arcane]]', desc: '' }] });
    const drawn = await drawnAfter(sheets(() => Promise.resolve(linked), undefined, never), STATBLOCK_DRAW_MS);
    expect(drawn).toBe(FAILED_STATBLOCK);
    expect(failed).toEqual([PATH]);
  });

  it('goes without a whole text that is never stored, after that text\'s own time', async () => {
    const held = sheets(() => Promise.resolve(MAGE), { ...fakeStoring(), refOf: () => never() });
    const drawn = await drawnAfter(held, SHEET_TEXT_STORE_MS);
    expect(drawn?.statblock?.displayName).toBe('Mage recette');
    expect(drawn?.texts).toEqual([]);
    expect(failed).toEqual([]);
  });

  it('goes without a whole text the store refuses or fails to take', async () => {
    const throwing = await drawnAfter(sheets(() => Promise.resolve(MAGE), { ...fakeStoring(), refOf: () => Promise.reject(new Error('404')) }), 10);
    expect(throwing?.statblock?.displayName).toBe('Mage recette');
    const refused = await drawnAfter(sheets(() => Promise.resolve(MAGE), fakeStoring(() => true)), 10);
    expect(refused?.statblock?.displayName).toBe('Mage recette');
    expect(refused?.texts).toEqual([]);
    expect(failed).toEqual([]);
  });

  it('is none, told at once, for a note Atlas draws no sheet of (a Fantasy Statblocks block)', async () => {
    const fantasy: ResolvedStatblock = { ...MAGE, source: { kind: 'fs-fence', params: {} }, template: null, templateStatus: null, lookName: 'Basic 5e Layout' };
    const drawn = await drawnAfter(sheets(() => Promise.resolve(fantasy)), 0);
    expect(drawn).toEqual(NO_STATBLOCK);
    expect(drawn?.failed).toBeUndefined();
    expect(changed).toBeGreaterThan(0);
  });
});
