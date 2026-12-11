import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTable, startTestRelay, stopTestRelay, type TestRelay } from './helpers.ts';

// An invitation pasted into a tab already open on the players' page differs from it only after `#`,
// which loads nothing: the page follows it all the same (#240). Skipped where no Chromium is installed.
const CHROMIUM = '/usr/bin/chromium';
const BUILT = path.join(import.meta.dirname, '..', 'player', 'dist', 'index.html');

describe.skipIf(!existsSync(CHROMIUM) || !existsSync(BUILT))('an invitation pasted into an open tab', () => {
  let test: TestRelay;
  let browser: Browser;

  beforeAll(async () => {
    test = await startTestRelay();
    browser = await chromium.launch({ executablePath: CHROMIUM });
  });

  afterAll(async () => {
    await browser?.close();
    await stopTestRelay(test);
  });

  it('opens the table of the pasted code, and the same code again changes nothing', async () => {
    const created = await createTable(test.gmOrigin);
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${test.relay.publicPort}/`);
    await page.waitForFunction(() => document.querySelector('#app')?.textContent?.includes('ne contient pas de table') === true);

    // The link pasted: only the part after `#` changes.
    await page.evaluate((code) => { window.location.hash = code; }, created.code);
    await page.waitForSelector('.join-input', { timeout: 10_000 });
    expect(await page.locator('.join-title').textContent()).toBe('Rejoindre la table');

    // The same code once more: the page stays as it is, with what the player typed.
    await page.fill('.join-input >> nth=0', 'Bran');
    await page.evaluate(() => {
      (window as unknown as { stayed?: boolean }).stayed = true;
      window.location.hash = window.location.hash.slice(1);
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    });
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { stayed?: boolean }).stayed)).toBe(true);
    expect(await page.inputValue('.join-input >> nth=0')).toBe('Bran');

    // Another table's link, pasted over this one: its form, anew.
    const other = await createTable(test.gmOrigin);
    await page.evaluate((code) => { window.location.hash = code; }, other.code);
    await page.waitForFunction(() => (window as unknown as { stayed?: boolean }).stayed === undefined, null, { timeout: 10_000 });
    await page.waitForSelector('.join-input', { timeout: 10_000 });
    expect(await page.inputValue('.join-input >> nth=0')).toBe('');
  }, 60_000);
});
