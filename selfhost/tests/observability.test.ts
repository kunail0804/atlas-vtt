import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FEEDBACK_PATH } from '../../src/app/online/protocol/diagnostics.ts';
import { EVENT_LOG_FILE } from '../relay/eventLog.ts';
import { MAX_LOG_FILE, RotatingLog } from '../relay/rotatingLog.ts';
import type { RelayStatus } from '../relay/status.ts';
import { TestGm, createTable, startTestRelay, stopTestRelay, until, type TestRelay } from './helpers.ts';

const FEEDBACK = { v: 1, source: 'companion', text: 'Le livre marche bien', diagnostics: null };
const lines = (file: string): Record<string, unknown>[] => readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);

describe('logs that turn over', () => {
  const folders: string[] = [];
  afterEach(() => {
    for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
  });

  it('turns a full file over, keeps as many as asked, and writes every line', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'atlas-log-'));
    folders.push(folder);
    const file = path.join(folder, 'feedback.jsonl');
    const log = new RotatingLog(file, { maxBytes: 40, keep: 2 });

    // Each line is 16 bytes with its newline: two fit in a file, the third turns it over.
    await Promise.all(Array.from({ length: 9 }, (_, index) => log.append(JSON.stringify({ n: `line-${index}` }).slice(0, 15))));

    expect(readFileSync(file, 'utf8').split('\n').filter(Boolean)).toHaveLength(1);
    expect(readFileSync(`${file}.1`, 'utf8').split('\n').filter(Boolean)).toHaveLength(2);
    expect(readFileSync(`${file}.2`, 'utf8').split('\n').filter(Boolean)).toHaveLength(2);
    expect(existsSync(`${file}.3`)).toBe(false);
    expect(readFileSync(file, 'utf8')).toContain('line-8');
  });

  it('keeps no older file when asked for none', async () => {
    const folder = mkdtempSync(path.join(tmpdir(), 'atlas-log-'));
    folders.push(folder);
    const file = path.join(folder, 'reports.jsonl');
    const log = new RotatingLog(file, { maxBytes: 10, keep: 0 });
    await log.append('first-line');
    await log.append('second-line');
    expect(readFileSync(file, 'utf8')).toBe('second-line\n');
    expect(existsSync(`${file}.1`)).toBe(false);
  });
});

describe('the relay for its operator', () => {
  let test: TestRelay;
  const closers: (() => void)[] = [];
  afterEach(async () => {
    for (const close of closers.splice(0)) close();
    await stopTestRelay(test);
  });

  it('takes feedback into a full file: it turns over and the write succeeds', async () => {
    const dataDir = mkdtempSync(path.join(tmpdir(), 'atlas-relay-test-'));
    writeFileSync(path.join(dataDir, 'feedback.jsonl'), `${'x'.repeat(MAX_LOG_FILE - 1)}\n`);
    test = await startTestRelay({ dataDir });

    const response = await fetch(`${test.gmOrigin}${FEEDBACK_PATH}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(FEEDBACK) });

    expect(response.status).toBe(202);
    expect(lines(path.join(dataDir, 'feedback.jsonl')).map((line) => line.text)).toEqual(['Le livre marche bien']);
    expect(readFileSync(path.join(dataDir, 'feedback.jsonl.1'), 'utf8')).toHaveLength(MAX_LOG_FILE);
  });

  it('leaves a dated line in its journal when it starts and when it stops', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    test = await startTestRelay();
    await test.relay.stopping('idle');
    await test.relay.stopping('signal', 'SIGTERM');

    const events = lines(path.join(test.dataDir, EVENT_LOG_FILE));
    expect(events).toMatchObject([
      { event: 'start', gmPort: test.relay.gmPort, publicPort: test.relay.publicPort },
      { event: 'stop', reason: 'idle' },
      { event: 'stop', reason: 'signal', detail: 'SIGTERM' },
    ]);
    for (const event of events) expect(Number.isNaN(Date.parse(String(event.at)))).toBe(false);
    vi.restoreAllMocks();
  });

  it('tells the operator since when it runs, who is connected and the room left, and nothing of the tables', async () => {
    test = await startTestRelay();
    const status = async (): Promise<RelayStatus> => (await fetch(`${test.gmOrigin}/api/status`)).json() as Promise<RelayStatus>;

    const idle = await status();
    expect(idle).toMatchObject({ connections: { gm: 0, players: 0 }, tablesServed: 0 });
    expect(Date.now() - Date.parse(idle.startedAt)).toBeLessThan(60_000);
    expect(idle.freeBytes).toBeGreaterThan(0);
    expect(idle.logBytes).toBeGreaterThan(0);

    const created = await createTable(test.gmOrigin);
    const gm = new TestGm(test.gmOrigin, created.code, created.secret);
    closers.push(() => gm.connection.stop());
    await until(() => gm.status === 'online', 'GM online');
    const served = await fetch(`${test.gmOrigin}/api/status`).then((response) => response.text());
    expect(JSON.parse(served)).toMatchObject({ connections: { gm: 1, players: 0 }, tablesServed: 1 });
    expect(served).not.toContain(created.code);
    expect(served).not.toContain(created.secret);
  });

  it('answers its state only on the GM side, never to a web page', async () => {
    test = await startTestRelay();
    expect((await fetch(`${test.gmOrigin}/api/status`, { headers: { origin: 'https://evil.example' } })).status).toBe(403);
    expect((await fetch(`${test.gmOrigin}/api/status`, { method: 'POST' })).status).toBe(405);
    const publicSide = await fetch(`http://127.0.0.1:${test.relay.publicPort}/api/status`).then((response) => response.text());
    expect(publicSide).not.toContain('startedAt');
  });
});
