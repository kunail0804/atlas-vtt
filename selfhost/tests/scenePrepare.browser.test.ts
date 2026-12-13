import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GmMessage } from '../../src/app/online/protocol/game.ts';
import { TestGm, createTable, startTestRelay, stopTestRelay, storeAsset, until, type TestRelay } from './helpers.ts';
import { png } from './png.ts';

// A scene the GM has open in a tab is fetched ahead (#70): shown later, it appears without the wait,
// and its map comes over the network once in all. Skipped where no Chromium is installed.
const CHROMIUM = '/usr/bin/chromium';
const BUILT = path.join(import.meta.dirname, '..', 'player', 'dist', 'index.html');

describe.skipIf(!existsSync(CHROMIUM) || !existsSync(BUILT))('a scene fetched ahead', () => {
  let test: TestRelay;
  let browser: Browser;
  let page: Page;
  let gm: TestGm;

  beforeAll(async () => {
    test = await startTestRelay();
    browser = await chromium.launch({ executablePath: CHROMIUM });
    page = await browser.newPage();
  });

  afterAll(async () => {
    gm?.connection.stop();
    await browser?.close();
    await stopTestRelay(test);
  });

  it('is fetched once ahead, then shown from the cache without asking the relay again', async () => {
    const created = await createTable(test.gmOrigin);
    gm = new TestGm(test.gmOrigin, created.code, created.secret);
    await until(() => gm.status === 'online', 'GM online');
    const fetched: string[] = [];
    page.on('request', (request) => {
      const match = /\/api\/assets\/([0-9a-f]{64})$/.exec(new URL(request.url()).pathname);
      if (match) fetched.push(match[1]!);
    });
    await page.goto(`http://127.0.0.1:${test.relay.publicPort}/#${created.code}`);
    await page.fill('.join-input >> nth=0', 'Bran');
    await page.click('.join-button');
    await until(() => gm.joined.length === 1, 'player seated', 10_000);
    const player = gm.joined[0]?.id ?? '';
    const send = (body: GmMessage): void => gm.connection.send(body, player);
    const first = await storeAsset(test, png(600, 400, () => [40, 120, 60]), 'image/png');
    const next = await storeAsset(test, png(1600, 1000, () => [120, 60, 40]), 'image/png');
    send({ t: 'scene', scene: { id: 's1', map: first, lit: false } } as GmMessage);
    await until(() => fetched.includes(first.id), 'first map fetched', 10_000);

    // The GM has the next scene open in a tab: its map is named to fetch ahead.
    send({ t: 'scene-prepare', assets: [next] } as GmMessage);
    await until(() => fetched.includes(next.id), 'next map fetched ahead', 10_000);
    await page.waitForTimeout(500);
    // Fetching ahead showed nothing: the first scene stays.
    expect(await page.evaluate(() => (document.querySelector('.status') as HTMLElement | null)?.hidden)).toBe(true);

    const shownAt = Date.now();
    send({ t: 'scene', scene: { id: 's2', map: next, lit: false } } as GmMessage);
    await page.waitForFunction(() => (document.querySelector('.status') as HTMLElement | null)?.hidden === true, null, { timeout: 5_000 });
    await page.waitForTimeout(300);
    expect(Date.now() - shownAt).toBeLessThan(3_000);
    // Its bytes came once in all: ahead, never again when shown.
    expect(fetched.filter((id) => id === next.id)).toHaveLength(1);
  }, 60_000);
});
