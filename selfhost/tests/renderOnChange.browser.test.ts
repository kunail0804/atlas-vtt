import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GmMessage } from '../../src/app/online/protocol/game.ts';
import { TestGm, createTable, startTestRelay, stopTestRelay, storeAsset, until, type TestRelay } from './helpers.ts';
import { png } from './png.ts';

// The player page renders only when something changed (#63): a still map draws nothing, and the
// fog, a token or a moved camera are drawn at once. Skipped where no Chromium is installed.
const CHROMIUM = '/usr/bin/chromium';
const BUILT = path.join(import.meta.dirname, '..', 'player', 'dist', 'index.html');
const MAP_W = 1000;
const MAP_H = 600;

/** Counts every WebGL draw call the page makes, before its own code runs. */
const COUNT_DRAWS = (): void => {
  const counter = { draws: 0 };
  Object.assign(window, { drawCounter: counter });
  for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype] as const) {
    for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'] as const) {
      const original = (proto as unknown as Record<string, ((...args: unknown[]) => unknown) | undefined>)[name];
      if (original === undefined) continue;
      (proto as unknown as Record<string, unknown>)[name] = function (this: unknown, ...args: unknown[]): unknown {
        counter.draws += 1;
        return original.apply(this, args);
      };
    }
  }
};

describe.skipIf(!existsSync(CHROMIUM) || !existsSync(BUILT))('the player page renders on change', () => {
  let test: TestRelay;
  let browser: Browser;
  let page: Page;
  let gm: TestGm;

  beforeAll(async () => {
    test = await startTestRelay();
    browser = await chromium.launch({ executablePath: CHROMIUM });
    page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    await page.addInitScript(COUNT_DRAWS);
  });

  afterAll(async () => {
    gm?.connection.stop();
    await browser?.close();
    await stopTestRelay(test);
  });

  const draws = (): Promise<number> => page.evaluate(() => (window as unknown as { drawCounter: { draws: number } }).drawCounter.draws);
  /** The draws made over `ms`. */
  const drawsDuring = async (ms: number): Promise<number> => {
    const before = await draws();
    await page.waitForTimeout(ms);
    return (await draws()) - before;
  };

  it('draws nothing while the map stands still, and the fog and a token as soon as they change', async () => {
    const created = await createTable(test.gmOrigin);
    gm = new TestGm(test.gmOrigin, created.code, created.secret);
    await until(() => gm.status === 'online', 'GM online');
    await page.goto(`http://127.0.0.1:${test.relay.publicPort}/#${created.code}`);
    await page.fill('.join-input >> nth=0', 'Bran');
    await page.click('.join-button');
    await until(() => gm.joined.length === 1, 'player seated', 10_000);
    const player = gm.joined[0]?.id ?? '';
    const send = (body: GmMessage): void => gm.connection.send(body, player);
    const mapRef = await storeAsset(test, png(MAP_W, MAP_H, () => [40, 120, 60]), 'image/png');
    send({ t: 'scene', scene: { id: 's1', map: mapRef, lit: false } } as GmMessage);
    send({ t: 'tokens', scene: 's1', seq: 1, cell: 70, snap: null, tokens: [] } as GmMessage);
    await page.waitForFunction(() => (document.querySelector('.status') as HTMLElement | null)?.hidden === true, null, { timeout: 10_000 });
    await page.waitForTimeout(1_000);

    // At rest: no frame drawn at all.
    expect(await drawsDuring(2_000)).toBe(0);

    // The fog changes: drawn at once, then still again.
    const before = await draws();
    send({ t: 'fog', scene: 's1', seq: 1, fog: [{ type: 'rectangle', erase: false, x: MAP_W / 2, y: 0, width: MAP_W / 2, height: MAP_H }] } as GmMessage);
    await page.waitForFunction((count) => (window as unknown as { drawCounter: { draws: number } }).drawCounter.draws > count, before, { timeout: 5_000 });
    await page.waitForTimeout(500);
    expect(await drawsDuring(1_500)).toBe(0);

    // A token comes, and the camera pans: each drawn.
    const beforeToken = await draws();
    send({ t: 'tokens', scene: 's1', seq: 2, cell: 70, snap: null, tokens: [{ id: 'f'.repeat(24), x: 200, y: 200, size: 70, cells: 1, rotation: 0, art: null, name: 'Gobelin', ring: null, claim: null, badge: null, ui: null }] } as GmMessage);
    await page.waitForFunction((count) => (window as unknown as { drawCounter: { draws: number } }).drawCounter.draws > count, beforeToken, { timeout: 5_000 });
    const beforePan = await draws();
    await page.mouse.move(600, 400);
    await page.mouse.wheel(0, -200);
    await page.waitForFunction((count) => (window as unknown as { drawCounter: { draws: number } }).drawCounter.draws > count, beforePan, { timeout: 5_000 });
  }, 60_000);
});
