import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, it } from 'vitest';
import type { GmMessage } from '../../src/app/online/protocol/game.ts';
import { TestGm, createTable, startTestRelay, stopTestRelay, storeAsset, until, type TestRelay } from './helpers.ts';
import { png } from './png.ts';

// A browser without WebGL cannot draw a lit scene: the page says so from the first entry, the end of the
// map's load does not take the message away, and another scene does (#312). Skipped where no Chromium is installed.
const CHROMIUM = '/usr/bin/chromium';
const BUILT = path.join(import.meta.dirname, '..', 'player', 'dist', 'index.html');
const LIT_FAILED = 'L\'éclairage dynamique ne peut pas s\'afficher sur ce navigateur : la carte reste masquée.';

describe.skipIf(!existsSync(CHROMIUM) || !existsSync(BUILT))('a lit scene on a browser without WebGL', () => {
  let test: TestRelay;
  let browser: Browser;
  let page: Page;
  let gm: TestGm;

  beforeAll(async () => {
    test = await startTestRelay();
    browser = await chromium.launch({ executablePath: CHROMIUM, args: ['--disable-3d-apis', '--disable-webgl'] });
    page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
  });

  afterAll(async () => {
    gm?.connection.stop();
    await browser?.close();
    await stopTestRelay(test);
  });

  const status = (): Promise<string | null> => page.evaluate(() => {
    const element = document.querySelector<HTMLElement>('.status');
    return element === null || element.hidden || getComputedStyle(element).display === 'none' ? null : element.textContent;
  });

  it('says the lighting cannot be drawn after the map loaded, and no more once another scene shows', async () => {
    const created = await createTable(test.gmOrigin);
    gm = new TestGm(test.gmOrigin, created.code, created.secret);
    await until(() => gm.status === 'online', 'GM online');
    await page.goto(`http://127.0.0.1:${test.relay.publicPort}/#${created.code}`);
    await page.fill('.join-input >> nth=0', 'Kara');
    await page.click('.join-button');
    await until(() => gm.joined.length === 1, 'player seated', 10_000);
    const player = gm.joined[0]?.id ?? '';
    const send = (body: GmMessage): void => gm.connection.send(body, player);
    // A map this page never had: the first entry, nothing in the browser's cache.
    const mapRef = await storeAsset(test, png(800, 500, () => [200, 200, 200]), 'image/png');

    // The walls and what the tokens see come with the scene, before its map has loaded: the lighting is made, and fails, as the map arrives.
    send({ t: 'scene', scene: { id: 'lit', map: mapRef, lit: true } } as GmMessage);
    send({ t: 'lighting', scene: 'lit', cellSize: 70, unitDistance: 5, walls: [], zones: [], senses: [] } as GmMessage);
    send({ t: 'sight', scene: 'lit', lighting: { enabled: true, ambient: 0.1 }, lights: [], held: [], tokens: [] } as GmMessage);
    await page.waitForFunction((text) => document.querySelector('.status')?.textContent === text, LIT_FAILED, { timeout: 10_000 });
    // Well after the map came, it is still said.
    await page.waitForTimeout(1_500);
    if ((await status()) !== LIT_FAILED) throw new Error(`the page says ${String(await status())}`);

    send({ t: 'scene', scene: { id: 'plain', map: mapRef, lit: false } } as GmMessage);
    await page.waitForFunction((text) => {
      const element = document.querySelector<HTMLElement>('.status');
      return element === null || element.hidden || element.textContent !== text;
    }, LIT_FAILED, { timeout: 10_000 });
  }, 60_000);
});
