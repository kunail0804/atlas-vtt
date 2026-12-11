import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EVENT_LOG_FILE, tableRef } from '../relay/eventLog.ts';
import { TestGm, TestPlayer, createTable, startTestRelay, stopTestRelay, until, type TestRelay } from './helpers.ts';

type Line = Record<string, unknown> & { at: string; actor: string };
const journalOf = (test: TestRelay): string => readFileSync(path.join(test.dataDir, EVENT_LOG_FILE), 'utf8');
const linesOf = (test: TestRelay): Line[] => journalOf(test).trim().split('\n').map((line) => JSON.parse(line) as Line);
const tableLines = (test: TestRelay): Line[] => linesOf(test).filter((line) => line.event === 'table');

describe('the relay\'s audit of what the GM does', () => {
  const relays: TestRelay[] = [];
  const closers: (() => void)[] = [];
  beforeEach(() => void vi.spyOn(console, 'log').mockImplementation(() => undefined));
  afterEach(async () => {
    for (const close of closers.splice(0)) close();
    for (const relay of relays.splice(0)) await stopTestRelay(relay);
    vi.restoreAllMocks();
  });

  async function gmAt(test: TestRelay, gate: { code: string | null; ask: boolean }): Promise<{ code: string; secret: string; gm: TestGm }> {
    const created = await createTable(test.gmOrigin);
    const gm = new TestGm(test.gmOrigin, created.code, created.secret);
    gm.gateFrame = gate;
    closers.push(() => gm.connection.stop());
    await until(() => gm.status === 'online', 'GM online');
    return { code: created.code, secret: created.secret, gm };
  }

  function player(test: TestRelay, code: string, hello: Record<string, unknown>): TestPlayer {
    const joining = new TestPlayer(test.publicUrl, code, hello);
    closers.push(() => joining.socket.close());
    return joining;
  }

  it('keeps a dated line naming the actor for every action, and nothing secret', async () => {
    const test = await startTestRelay();
    relays.push(test);
    const { code, secret, gm } = await gmAt(test, { code: '483912', ask: true });
    await until(() => tableLines(test).length === 1, 'gate set at welcome');

    const mira = player(test, code, { name: 'Mira', code: '483912' });
    await until(() => gm.knocks.length === 1, 'Mira knocks');
    const miraId = gm.knocks[0]?.id ?? '';
    gm.connection.answer(miraId, true);
    await until(() => mira.frame('welcome') !== undefined, 'Mira let in');
    const miraKey = String(mira.frame('welcome')?.key);

    const bob = player(test, code, { name: 'Bob', code: '483912' });
    await until(() => gm.knocks.length === 2, 'Bob knocks');
    const bobId = gm.knocks[1]?.id ?? '';
    gm.connection.answer(bobId, false);
    await until(() => bob.closeCode !== null, 'Bob turned away');

    gm.connection.kick(miraId);
    await until(() => mira.closeCode !== null, 'Mira removed');
    gm.connection.sendGate({ code: '777111', ask: false });
    await until(() => tableLines(test).length === 5, 'new code');
    gm.connection.end();
    await until(() => tableLines(test).length === 6, 'table ended');

    const table = tableRef(code);
    expect(tableLines(test)).toMatchObject([
      { actor: 'gm', table, action: 'gate', codeChanged: true, requireCode: true, ask: true },
      { actor: 'gm', table, action: 'admit', player: { id: miraId, name: 'Mira' } },
      { actor: 'gm', table, action: 'decline', player: { id: bobId, name: 'Bob' } },
      { actor: 'gm', table, action: 'kick', player: { id: miraId, name: 'Mira' } },
      { actor: 'gm', table, action: 'gate', codeChanged: true, requireCode: true, ask: false },
      { actor: 'gm', table, action: 'end', reason: 'ended' },
    ]);
    for (const line of linesOf(test)) expect(Number.isNaN(Date.parse(line.at))).toBe(false);
    const journal = journalOf(test);
    for (const hidden of ['483912', '777111', secret, miraKey, code]) expect(journal).not.toContain(hidden);
  });

  it('says who stopped the relay and when a newer table replaced one', async () => {
    const test = await startTestRelay();
    relays.push(test);
    const first = await createTable(test.gmOrigin);
    await createTable(test.gmOrigin);
    await test.relay.stopping('signal', 'SIGTERM');
    await test.relay.stopping('idle');

    expect(linesOf(test)).toMatchObject([
      { event: 'start', actor: 'relay' },
      { event: 'table', actor: 'gm', table: tableRef(first.code), action: 'end', reason: 'superseded' },
      { event: 'stop', actor: 'operator', reason: 'signal' },
      { event: 'stop', actor: 'relay', reason: 'idle' },
    ]);
  });

  it('is still there after a restart, only added to, and served by no route', async () => {
    const first = await startTestRelay();
    // A new table's waiting room is open: closing it at the welcome and opening it again are two changes.
    const { gm } = await gmAt(first, { code: null, ask: false });
    gm.connection.sendGate({ code: null, ask: true });
    await until(() => tableLines(first).length === 2, 'gate lines');
    gm.connection.stop();
    const before = journalOf(first);
    await stopTestRelay(first, true);

    const second = await startTestRelay({ dataDir: first.dataDir });
    relays.push(second);
    expect(journalOf(second).startsWith(before)).toBe(true);
    expect(linesOf(second).at(-1)).toMatchObject({ event: 'start' });

    for (const route of [`/${EVENT_LOG_FILE}`, `/data/${EVENT_LOG_FILE}`, `/../${EVENT_LOG_FILE}`]) {
      const answer = await fetch(`http://127.0.0.1:${second.relay.publicPort}${route}`).then((response) => response.text());
      expect(answer).not.toContain('"actor"');
      const gmAnswer = await fetch(`${second.gmOrigin}${route}`).then((response) => response.text());
      expect(gmAnswer).not.toContain('"actor"');
    }
  });
});
