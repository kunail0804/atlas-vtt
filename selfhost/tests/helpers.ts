import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { TableConnection, type GateEvents, type TableEvents, type TableStatus } from '../../src/app/online/gm/TableConnection.ts';
import type { Timers } from '../../src/app/online/gm/companionTimers.ts';
import type { GateFrame } from '../../src/app/online/gm/joinGate.ts';
import type { KnockInfo, PlayerInfo } from '../../src/app/online/protocol/index.ts';
import { startRelay, type RunningRelay } from '../relay/relay.ts';
import type { PlayerRateLimits } from '../relay/playerLimits.ts';
import { newTableCode } from '../relay/ids.ts';
import { createTable as askForTable } from '../../src/app/online/gm/createTable.ts';
import { obsidianHttp } from '../../src/app/account/obsidianHttp.ts';
import { createHash } from 'node:crypto';
import { assetIdOf } from '../../src/app/online/gm/assets/assetIds.ts';
import type { AssetRef } from '../../src/app/online/protocol/asset.ts';

export const PLAYER_ORIGIN = 'https://test-vtt.kunlab.cc';

export interface TestRelay {
  relay: RunningRelay;
  dataDir: string;
  gmOrigin: string;
  publicUrl: string;
}

export async function startTestRelay(options: { dataDir?: string; gmPort?: number; publicPort?: number; idleStopMs?: number | null; firstIdleStopMs?: number | null; onIdle?: () => void; playerLimits?: PlayerRateLimits } = {}): Promise<TestRelay> {
  const dataDir = options.dataDir ?? mkdtempSync(path.join(tmpdir(), 'atlas-relay-test-'));
  const relay = await startRelay({
    host: '127.0.0.1',
    gmPort: options.gmPort ?? 0,
    publicPort: options.publicPort ?? 0,
    dataDir,
    playerOrigin: PLAYER_ORIGIN,
    idleStopMs: options.idleStopMs ?? null,
    firstIdleStopMs: options.firstIdleStopMs ?? null,
    onIdle: options.onIdle ?? (() => undefined),
    ...(options.playerLimits !== undefined && { playerLimits: options.playerLimits }),
  });
  return { relay, dataDir, gmOrigin: `http://127.0.0.1:${relay.gmPort}`, publicUrl: `ws://127.0.0.1:${relay.publicPort}` };
}

export async function stopTestRelay(test: TestRelay, keepData = false): Promise<void> {
  await test.relay.close();
  if (!keepData) rmSync(test.dataDir, { recursive: true, force: true });
}

/** Signs in like the plugin does (device flow) and creates a table. */
/** A table on the campaign link `link`, asked for as the plugin asks (`createTable`, through Obsidian's `requestUrl`). */
export async function createTable(gmOrigin: string, link: string = newTableCode()): Promise<{ code: string; secret: string; maxPlayers: number; playerOrigin: string }> {
  const tokenResponse = await fetch(`${gmOrigin}/auth/device/token`, { method: 'POST' });
  const { access_token: token } = (await tokenResponse.json()) as { access_token: string };
  const created = await askForTable(obsidianHttp, gmOrigin, token, link);
  if ('message' in created) throw new Error(`table not created: ${created.status} ${created.message}`);
  return created;
}

export const nodeTimers: Timers = {
  now: () => Date.now(),
  setTimer: (run, ms) => Number(setTimeout(run, ms)),
  clearTimer: (timer) => clearTimeout(timer),
};

/** The plugin's GM connection with every event recorded. */
export class TestGm {
  readonly connection: TableConnection;
  readonly statuses: TableStatus[] = [];
  readonly joined: PlayerInfo[] = [];
  readonly left: string[] = [];
  /** Players the relay cut off for sending too fast. */
  readonly limited: string[] = [];
  readonly messages: { from: string; body: unknown }[] = [];
  readonly knocks: KnockInfo[] = [];
  readonly gone: { id: string; full: boolean }[] = [];
  readonly pauses: number[] = [];
  gateFrame: GateFrame = { code: null, ask: false };
  /** Told each player message as it arrives, after it is kept in `messages`. */
  onMessage: ((from: string, body: unknown) => void) | null = null;

  constructor(gmOrigin: string, code: string, secret: string) {
    const events: TableEvents = {
      status: (status) => this.statuses.push(status),
      welcome: () => undefined,
      joined: (player) => this.joined.push(player),
      left: (id, limited) => {
        this.left.push(id);
        if (limited) this.limited.push(id);
      },
      message: (from, body) => {
        this.messages.push({ from, body });
        this.onMessage?.(from, body);
      },
      access: () => undefined,
    };
    const gate: GateEvents = {
      frame: () => this.gateFrame,
      welcomed: () => undefined,
      knocked: (player) => this.knocks.push(player),
      gone: (id, full) => this.gone.push({ id, full }),
      paused: (until) => this.pauses.push(until),
    };
    this.connection = new TableConnection(gmOrigin, code, secret, events, gate, nodeTimers);
    this.connection.start();
  }

  get status(): TableStatus | undefined {
    return this.statuses.at(-1);
  }
}

/** A player's page reduced to its socket: every frame it receives, and how it closed. */
export class TestPlayer {
  readonly socket: WebSocket;
  readonly frames: Record<string, unknown>[] = [];
  closeCode: number | null = null;

  constructor(publicUrl: string, code: string, hello: Record<string, unknown>) {
    this.socket = new WebSocket(`${publicUrl}/api/tables/${code}/socket`);
    this.socket.addEventListener('open', () => this.socket.send(JSON.stringify({ v: 1, t: 'hello', role: 'player', ...hello })));
    this.socket.addEventListener('message', (event) => {
      if (typeof event.data === 'string' && event.data !== 'pong') this.frames.push(JSON.parse(event.data) as Record<string, unknown>);
    });
    this.socket.addEventListener('close', (event) => (this.closeCode = event.code));
  }

  frame(t: string): Record<string, unknown> | undefined {
    return this.frames.find((frame) => frame.t === t);
  }

  send(body: unknown): void {
    this.socket.send(JSON.stringify({ v: 1, t: 'send', body }));
  }
}

/** Waits until `check` holds, polling: the relay and the clients talk over real sockets. */
export async function until(check: () => boolean, what: string, ms = 5_000): Promise<void> {
  const deadline = Date.now() + ms;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

/**
 * Puts `bytes` into the test relay's asset store as the GM's Atlas does (salt, offer, upload in one
 * body) and gives the reference players are sent: the page then fetches it from the relay by its id.
 */
export async function storeAsset(test: TestRelay, bytes: Uint8Array, mime: string, kind: 'image' | 'text' | 'audio' = 'image'): Promise<AssetRef> {
  const tokenResponse = await fetch(`${test.gmOrigin}/auth/device/token`, { method: 'POST' });
  const { access_token: token } = (await tokenResponse.json()) as { access_token: string };
  const authorization = `Bearer ${token}`;
  const saltText = ((await (await fetch(`${test.gmOrigin}/api/assets/salt`, { headers: { authorization } })).json()) as { salt: string }).salt;
  const hash = createHash('sha256').update(bytes).digest('hex');
  const id = await assetIdOf(new Uint8Array(Buffer.from(saltText, 'base64')), hash);
  const offered = await fetch(`${test.gmOrigin}/api/assets/offer`, { method: 'POST', headers: { authorization, 'content-type': 'application/json' }, body: JSON.stringify({ assets: [{ id, kind, size: bytes.length }] }) });
  if (offered.status !== 200) throw new Error(`asset not offered: ${offered.status}`);
  const put = await fetch(`${test.gmOrigin}/api/assets/${id}`, { method: 'PUT', headers: { authorization, 'content-type': mime, 'x-asset-sha256': hash }, body: bytes });
  if (put.status !== 200 && put.status !== 412) throw new Error(`asset not stored: ${put.status}`);
  return { hash, size: bytes.length, mime, id };
}
