import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GmMessage } from '../../src/app/online/protocol/game.ts';
import { TestGm, createTable, startTestRelay, stopTestRelay, storeAsset, until, type TestRelay } from './helpers.ts';
import { png } from './png.ts';

// The player sees what the page's asset cache holds of its budget, and empties it without the
// browser's tools; what is shown next comes from the relay again (#66). Skipped where no Chromium is installed.
const CHROMIUM = '/usr/bin/chromium';
const BUILT = path.join(import.meta.dirname, '..', 'player', 'dist', 'index.html');

describe.skipIf(!existsSync(CHROMIUM) || !existsSync(BUILT))('the asset cache of the player page', () => {
  let test: TestRelay;
  let browser: Browser;
  let page: Page;
  let gm: TestGm;

  beforeAll(async () => {
    test = await startTestRelay();
    browser = await chromium.launch({ executablePath: CHROMIUM });
    page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  });

  afterAll(async () => {
    gm?.connection.stop();
    await browser?.close();
    await stopTestRelay(test);
  });

  const openMenu = async (): Promise<void> => {
    await page.locator('.player-sound').getByRole('button', { name: 'Son', exact: true }).click();
    await page.waitForSelector('.player-cache');
  };
  const usage = (): Promise<string | null> => page.locator('.player-cache-usage').textContent();
  const used = async (): Promise<number> => Number(/gardés : ([\d,]+) Mo/.exec((await usage()) ?? '')?.[1]?.replace(',', '.') ?? 'NaN');

  it('shows what it holds, empties it, and fills again as a scene is shown anew', async () => {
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
    // A map of noise, so its PNG weighs some megabytes.
    const map = await storeAsset(test, png(1400, 1000, (x, y) => [(x * 7919 + y * 104729) % 251, (x * 31 + y * 17) % 253, (x ^ y) % 255]), 'image/png');
    send({ t: 'scene', scene: { id: 's1', map, lit: false } } as GmMessage);
    send({ t: 'tokens', scene: 's1', seq: 1, cell: 70, snap: null, tokens: [] } as GmMessage);
    await page.waitForFunction(() => (document.querySelector('.status') as HTMLElement | null)?.hidden === true, null, { timeout: 10_000 });

    await openMenu();
    await page.waitForFunction(() => /gardés : [1-9]/.test(document.querySelector('.player-cache-usage')?.textContent ?? ''), null, { timeout: 5_000 });
    expect(await usage()).toMatch(/sur 200 Mo$|sur \d+ Mo$/);
    expect(await used()).toBeGreaterThan(0);

    await page.getByText('Vider le cache', { exact: true }).click();
    await page.waitForFunction(() => /gardés : 0 Mo/.test(document.querySelector('.player-cache-usage')?.textContent ?? ''), null, { timeout: 5_000 });
    expect(await page.evaluate(() => window.localStorage.getItem('atlas-vtt:asset-cache-v1'))).toBeNull();
    expect(await page.evaluate(async () => (await (await caches.open('atlas-vtt-assets-v1')).keys()).length)).toBe(0);
    await page.keyboard.press('Escape');

    // The page shown again after a reload fetches its map from the relay and keeps it once more.
    const before = fetched.filter((id) => id === map.id).length;
    await page.reload();
    // Back on its kept seat once the toolbar shows (the welcome came).
    await page.waitForSelector('.player-sound', { timeout: 10_000 });
    send({ t: 'scene', scene: { id: 's1', map, lit: false } } as GmMessage);
    send({ t: 'tokens', scene: 's1', seq: 1, cell: 70, snap: null, tokens: [] } as GmMessage);
    await until(() => fetched.filter((id) => id === map.id).length > before, 'map fetched again', 10_000);
    await openMenu();
    await page.waitForFunction(() => /gardés : [1-9]/.test(document.querySelector('.player-cache-usage')?.textContent ?? ''), null, { timeout: 5_000 });
  }, 60_000);
});
