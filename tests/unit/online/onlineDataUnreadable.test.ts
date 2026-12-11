// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { ONLINE_DATA_PATH, OnlineRecoveryPendingError, onlineDataFile, type AskOnlineRecovery } from '../../../src/app/online/gm/onlineData';
import { salvageOnlineData } from '../../../src/app/online/gm/onlineDataSalvage';
import { showNotice } from '../../../src/app/ui/notice';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

vi.mock('../../../src/app/ui/notice', () => ({ showNotice: vi.fn() }));
vi.mock('../../../src/app/online/gm/onlineRecoveryModal', () => ({ askOnlineRecovery: vi.fn() }));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.mocked(showNotice).mockClear();
});

const TABLE = { code: 'a'.repeat(26), secret: 's'.repeat(43), campaignId: null, mapPath: null, maxPlayers: 4, playerOrigin: 'https://name2-vtt.kunlab.cc', gate: { code: '111111', requireCode: true, askToJoin: false } };
const entry = (n: number): Record<string, unknown> => ({ id: n.toString(16).padStart(24, '0'), at: 1_700_000_000_000 + n, who: 'abcdefghijklmnopqrst', name: 'Mira', kind: 'chat', text: `Line ${n}` });
const STORED = JSON.stringify({ reportErrors: true, table: TABLE, tableLog: { entries: [entry(1), entry(2), entry(3)], present: [] } });
/** The file as a crash leaves it: cut off inside the log's third entry. */
const CUT = STORED.slice(0, STORED.indexOf('Line 3'));

const copiesIn = (files: Map<string, string>): string[] =>
  [...files.keys()].filter((path) => path.startsWith('atlas-vtt/.atlas-data/online.unreadable-')).sort();

const setUp = (text: string, ask: AskOnlineRecovery): { files: Map<string, string>; read: () => Promise<unknown> } => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { app, files } = createInMemoryApp({ files: { [ONLINE_DATA_PATH]: text } });
  const data = onlineDataFile(app as unknown as App, ask);
  return { files, read: () => data.read() };
};

it('lists what a file cut off by a crash still holds and what it lost', () => {
  const salvage = salvageOnlineData(CUT);

  expect(salvage.recovered).toEqual(['the settings', `the running table ${TABLE.code}`, '2 entries of its log']);
  expect(salvage.lost).toEqual(['1 entry of the log']);
  expect(salvage.data).toMatchObject({ reportErrors: true, table: TABLE, tableLog: { entries: [{ text: 'Line 1' }, { text: 'Line 2' }] } });
});

it('checks each part like any start: a broken table is lost, the settings kept', () => {
  const salvage = salvageOnlineData(JSON.stringify({ reportErrors: false, table: { ...TABLE, secret: 'short' } }).slice(0, -1));

  expect(salvage.recovered).toEqual(['the settings']);
  expect(salvage.lost).toEqual(['the running table']);
  expect(salvage.data).toEqual({ reportErrors: false, table: null });
});

it('keeps a copy of every unreadable data file, never one over another', async () => {
  const { files, read } = setUp('{"settings": {', async () => 'discard');
  vi.useFakeTimers({ toFake: ['Date'] });

  vi.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));
  expect(await read()).toBeNull();
  files.set(ONLINE_DATA_PATH, '{"table": [');
  vi.setSystemTime(new Date('2026-12-02T10:00:00.000Z'));
  expect(await read()).toBeNull();

  expect(copiesIn(files).map((path) => files.get(path))).toEqual(['{"settings": {', '{"table": [']);
});

it('never takes the name of a copy made at the same moment', async () => {
  const { files, read } = setUp('first', async () => 'discard');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));

  await read();
  files.set(ONLINE_DATA_PATH, 'second');
  await read();

  expect(copiesIn(files).map((path) => files.get(path)).sort()).toEqual(['first', 'second']);
});

it('shows the GM the screen before anything is written, with the copy named', async () => {
  let seen: { recovered: readonly string[]; copy: string; file: string | undefined } | null = null;
  const { files, read } = setUp(CUT, async (salvage, copyPath) => {
    seen = { recovered: salvage.recovered, copy: copyPath, file: files.get(ONLINE_DATA_PATH) };
    return 'repair';
  });

  const data = await read();

  expect(seen).toEqual({ recovered: ['the settings', `the running table ${TABLE.code}`, '2 entries of its log'], copy: copiesIn(files)[0], file: CUT });
  // Repair writes what was read in place of the file; the raw copy is untouched.
  expect(JSON.parse(files.get(ONLINE_DATA_PATH) ?? '')).toEqual(data);
  expect(files.get(copiesIn(files)[0])).toBe(CUT);
});

it('writes nothing while the GM has not chosen, and asks again next time', async () => {
  const ask = vi.fn<AskOnlineRecovery>(async () => null);
  const { files, read } = setUp(CUT, ask);

  await expect(read()).rejects.toBeInstanceOf(OnlineRecoveryPendingError);
  expect(files.get(ONLINE_DATA_PATH)).toBe(CUT);
  expect(vi.mocked(showNotice)).toHaveBeenCalledOnce();

  await expect(read()).rejects.toBeInstanceOf(OnlineRecoveryPendingError);
  expect(ask).toHaveBeenCalledTimes(2);
  expect(files.get(ONLINE_DATA_PATH)).toBe(CUT);
});

it('discarding starts without the data and leaves the file to the next save', async () => {
  const { files, read } = setUp(CUT, async () => 'discard');

  expect(await read()).toBeNull();
  expect(files.get(ONLINE_DATA_PATH)).toBe(CUT);
  expect(copiesIn(files)).toHaveLength(1);
});
