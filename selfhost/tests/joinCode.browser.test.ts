import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestGm, createTable, startTestRelay, stopTestRelay, until, type TestRelay } from './helpers.ts';

// The join form says which code to type, and an empty field at a table that asks for one is told as such (#183).
const CHROMIUM = '/usr/bin/chromium';
const BUILT = path.join(import.meta.dirname, '..', 'player', 'dist', 'index.html');
const NEEDED = 'Cette table demande un code : tape le code de la table que le MJ t\'a donné, ou ton code personnel.';
const WRONG = 'Code incorrect. Tape le code de la table que le MJ t\'a donné, ou ton code personnel.';

describe.skipIf(!existsSync(CHROMIUM) || !existsSync(BUILT))('the code field of the join form', () => {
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

  it('names the codes it takes, and tells an empty field from a wrong code', async () => {
    const created = await createTable(test.gmOrigin);
    gm = new TestGm(test.gmOrigin, created.code, created.secret);
    await until(() => gm.status === 'online', 'GM online');
    gm.connection.sendGate({ code: '482913', ask: false });
    await page.goto(`http://127.0.0.1:${test.relay.publicPort}/#${created.code}`);
    const label = await page.locator('.join-label').nth(1).textContent();
    expect(label).toContain('Code de la table ou ton code personnel');
    expect(label).not.toContain('si le MJ t\'en a donné un');

    await page.fill('.join-input >> nth=0', 'Bran');
    await page.click('.join-button');
    await page.waitForFunction((text) => document.querySelector('.join-error')?.textContent === text, NEEDED, { timeout: 10_000 });

    await page.fill('.join-input >> nth=0', 'Bran');
    await page.fill('.join-input >> nth=1', '000000');
    await page.click('.join-button');
    await page.waitForFunction((text) => document.querySelector('.join-error')?.textContent === text, WRONG, { timeout: 10_000 });

    await page.fill('.join-input >> nth=0', 'Bran');
    await page.fill('.join-input >> nth=1', '482 913');
    await page.click('.join-button');
    await until(() => gm.joined.length === 1, 'player seated with the code', 10_000);
  }, 60_000);
});
