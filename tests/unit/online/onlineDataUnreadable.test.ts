// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';
import { ONLINE_DATA_PATH, onlineDataFile } from '../../../src/app/online/gm/onlineData';
import { showNotice } from '../../../src/app/ui/notice';
import { createInMemoryApp } from '../../mocks/inMemoryVault';

vi.mock('../../../src/app/ui/notice', () => ({ showNotice: vi.fn() }));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.mocked(showNotice).mockClear();
});

const copiesIn = (files: Map<string, string>): string[] =>
  [...files.keys()].filter((path) => path.startsWith('atlas-vtt/.atlas-data/online.unreadable-')).sort();

it('keeps a copy of every unreadable data file, never one over another', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { app, files } = createInMemoryApp({ files: { [ONLINE_DATA_PATH]: '{"settings": {' } });
  const data = onlineDataFile(app as unknown as App);
  vi.useFakeTimers({ toFake: ['Date'] });

  vi.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));
  expect(await data.read()).toBeNull();
  await data.write({ settings: {} });
  files.set(ONLINE_DATA_PATH, '{"table": [');
  vi.setSystemTime(new Date('2026-12-02T10:00:00.000Z'));
  expect(await data.read()).toBeNull();

  const copies = copiesIn(files);
  expect(copies).toHaveLength(2);
  expect(copies.map((path) => files.get(path))).toEqual(['{"settings": {', '{"table": [']);
  // The GM is told each time, with the copy's name.
  expect(vi.mocked(showNotice).mock.calls.map(([message]) => String(message))).toEqual(copies.map((path) => expect.stringContaining(path)));
});

it('never takes the name of a copy made at the same moment', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const { app, files } = createInMemoryApp({ files: { [ONLINE_DATA_PATH]: 'first' } });
  const data = onlineDataFile(app as unknown as App);
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));

  await data.read();
  files.set(ONLINE_DATA_PATH, 'second');
  await data.read();

  expect(copiesIn(files).map((path) => files.get(path)).sort()).toEqual(['first', 'second']);
});
