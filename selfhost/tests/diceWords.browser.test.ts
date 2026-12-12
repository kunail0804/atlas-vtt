import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GmMessage } from '../../src/app/online/protocol/game.ts';
import { TestGm, createTable, startTestRelay, stopTestRelay, storeAsset, until, type TestRelay } from './helpers.ts';
import { png } from './png.ts';

// A side written after a formula in the player's dice tray goes to the GM as the GM's own tray takes it (#241).
const CHROMIUM = '/usr/bin/chromium';
const BUILT = path.join(import.meta.dirname, '..', 'player', 'dist', 'index.html');

describe.skipIf(!existsSync(CHROMIUM) || !existsSync(BUILT))('advantage written in the player\'s dice tray', () => {
  let test: TestRelay;
  let browser: Browser;
  let page: Page;
  let gm: TestGm;

  beforeAll(async () => {
    test = await startTestRelay();
    browser = await chromium.launch({ executablePath: CHROMIUM });
    page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  });

  afterAll(async () => {
    gm?.connection.stop();
    await browser?.close();
    await stopTestRelay(test);
  });

  it('rolls `1d20+7 adv` and `1d20 dis`, and keeps an unknown word in the tray', async () => {
    const created = await createTable(test.gmOrigin);
    gm = new TestGm(test.gmOrigin, created.code, created.secret);
    await until(() => gm.status === 'online', 'GM online');
    const rolls = (): Record<string, unknown>[] => gm.messages.map((m) => m.body as Record<string, unknown>).filter((body) => body.t === 'roll');
    await page.goto(`http://127.0.0.1:${test.relay.publicPort}/#${created.code}`);
    await page.fill('.join-input >> nth=0', 'Bran');
    await page.click('.join-button');
    await until(() => gm.joined.length === 1, 'player seated', 10_000);
    const player = gm.joined[0]?.id ?? '';
    const send = (body: GmMessage): void => gm.connection.send(body, player);
    const map = await storeAsset(test, png(400, 300, () => [40, 120, 60]), 'image/png');
    send({ t: 'scene', scene: { id: 's1', map, lit: false } } as GmMessage);
    send({ t: 'tokens', scene: 's1', seq: 1, cell: 70, snap: null, tokens: [] } as GmMessage);
    await page.waitForFunction(() => (document.querySelector('.status') as HTMLElement | null)?.hidden === true, null, { timeout: 10_000 });
    await page.waitForSelector('.player-toolbar');

    const type = async (formula: string): Promise<void> => {
      await page.keyboard.press('r');
      await page.waitForSelector('.atlas-dice-tray__formula');
      await page.fill('.atlas-dice-tray__formula', formula);
      await page.press('.atlas-dice-tray__formula', 'Enter');
    };
    await type('1d20+7 adv');
    await until(() => rolls().length === 1, 'adv roll sent', 5_000);
    expect(rolls()[0]).toMatchObject({ scene: 's1', formula: '1d20+7 adv' });
    await type('1d20 dis');
    await until(() => rolls().length === 2, 'dis roll sent', 5_000);
    expect(rolls()[1]).toMatchObject({ formula: '1d20 dis' });

    // A word that is no side stays in the tray, marked, and nothing goes.
    await type('1d20+7 foo');
    await page.waitForSelector('.atlas-dice-tray__formula[aria-invalid="true"]', { timeout: 5_000 });
    await page.waitForTimeout(300);
    expect(rolls()).toHaveLength(2);
  }, 60_000);
});
