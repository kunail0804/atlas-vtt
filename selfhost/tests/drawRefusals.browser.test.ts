import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GmMessage } from '../../src/app/online/protocol/game.ts';
import { TestGm, createTable, startTestRelay, stopTestRelay, storeAsset, until, type TestRelay } from './helpers.ts';
import { png } from './png.ts';

// A player's drawing that is not taken is said to them (#237): while the GM does not let players draw,
// and when the GM shows another scene during the stroke. Skipped where no Chromium is installed.
const CHROMIUM = '/usr/bin/chromium';
const BUILT = path.join(import.meta.dirname, '..', 'player', 'dist', 'index.html');
const MAP_W = 1000;
const MAP_H = 600;
const OFF = 'Le MJ ne laisse pas dessiner pour l\'instant.';
const SCENE = 'Le MJ a changé de scène : ton dessin n\'a pas été pris.';
const MEASUREMENT = { mode: 'metric', unitType: 'feet', unitDistance: 5, ruleDistance: 5, diagonalRule: 'equidistant', rangeBands: [], coneAngle: 53 } as const;

describe.skipIf(!existsSync(CHROMIUM) || !existsSync(BUILT))('a player\'s drawing that is not taken', () => {
  let test: TestRelay;
  let browser: Browser;
  let page: Page;
  let gm: TestGm;
  let player = '';
  let mapRef = '';

  const send = (body: GmMessage): void => gm.connection.send(body, player);
  const sentOf = (type: string): Record<string, unknown>[] => gm.messages.map((m) => m.body as Record<string, unknown>).filter((body) => body.t === type);
  const show = (scene: string, draw: boolean): void => {
    send({ t: 'scene', scene: { id: scene, map: mapRef, lit: false } } as GmMessage);
    send({ t: 'tokens', scene, seq: 1, cell: 70, snap: null, tokens: [] } as GmMessage);
    send({ t: 'rules', scene, grid: { type: 'square', size: 70, offsetX: 0, offsetY: 0 }, snap: true, measurement: MEASUREMENT, accent: '#7c8cff', ...(draw && { draw: { cell: 70 } }) } as GmMessage);
  };
  /** Waits until the page's notice shows `text`. */
  const noticeShows = async (text: string): Promise<void> => {
    await page.waitForFunction((wanted) => {
      const element = document.querySelector<HTMLElement>('.notice');
      return element !== null && !element.hidden && element.textContent === wanted;
    }, text, { timeout: 5_000 });
  };
  const scale = Math.min(1400 / (MAP_W * 1.05), 900 / (MAP_H * 1.05));
  const screen = (x: number, y: number): { x: number; y: number } => ({ x: 700 + (x - MAP_W / 2) * scale, y: 450 + (y - MAP_H / 2) * scale });

  beforeAll(async () => {
    test = await startTestRelay();
    browser = await chromium.launch({ executablePath: CHROMIUM });
    page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    page.on('pageerror', (error) => console.log('PAGEERROR', String(error)));
    const created = await createTable(test.gmOrigin);
    gm = new TestGm(test.gmOrigin, created.code, created.secret);
    await until(() => gm.status === 'online', 'GM online');
    await page.goto(`http://127.0.0.1:${test.relay.publicPort}/#${created.code}`);
    await page.fill('.join-input >> nth=0', 'Bran');
    await page.click('.join-button');
    await until(() => gm.joined.length === 1, 'player seated', 10_000);
    player = gm.joined[0]?.id ?? '';
    mapRef = await storeAsset(test, png(MAP_W, MAP_H, () => [40, 120, 60]), 'image/png');
  }, 60_000);

  afterAll(async () => {
    gm?.connection.stop();
    await browser?.close();
    await stopTestRelay(test);
  });

  it('tells the player that the GM does not let players draw', async () => {
    show('s1', false);
    await page.waitForFunction(() => (document.querySelector('.status') as HTMLElement | null)?.hidden === true, null, { timeout: 10_000 });
    await page.waitForSelector('.player-toolbar');
    await page.keyboard.press('b');
    const from = screen(200, 300);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(screen(600, 300).x, from.y, { steps: 10 });
    await page.mouse.up();
    await noticeShows(OFF);
    expect(sentOf('draw-add')).toHaveLength(0);
  }, 60_000);

  it('tells the player when the GM shows another scene during the stroke', async () => {
    show('s1', true);
    await page.waitForTimeout(300);
    await page.evaluate(() => document.querySelector<HTMLElement>('.notice')?.setAttribute('hidden', ''));
    const from = screen(200, 300);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(screen(400, 300).x, from.y, { steps: 10 });
    show('s2', true);
    await noticeShows(SCENE);
    await page.mouse.move(screen(600, 300).x, from.y, { steps: 5 });
    await page.mouse.up();
    // Nothing of the old scene's stroke went to the GM.
    await page.waitForTimeout(300);
    expect(sentOf('draw-add')).toHaveLength(0);
  }, 60_000);

  it('asks for a text on the scene it was placed on, though the GM shows another meanwhile (#308)', async () => {
    await page.keyboard.press('t');
    const at = screen(300, 200);
    await page.mouse.click(at.x, at.y);
    await page.waitForSelector('.player-text-input input');
    show('s3', true);
    await page.waitForTimeout(300);
    await page.fill('.player-text-input input', 'Ici');
    await page.press('.player-text-input input', 'Enter');
    await until(() => sentOf('draw-text').length === 1, 'text sent', 5_000);
    expect(sentOf('draw-text')[0]).toMatchObject({ scene: 's2', text: 'Ici' });
    await page.keyboard.press('Escape');
  }, 30_000);

  it('tells the player a refusal for the scene that is no longer shown', async () => {
    await page.evaluate(() => document.querySelector<HTMLElement>('.notice')?.setAttribute('hidden', ''));
    send({ t: 'draw-refused', scene: 's1', n: 1, reason: 'scene' } as GmMessage);
    await noticeShows(SCENE);
  }, 30_000);
});
