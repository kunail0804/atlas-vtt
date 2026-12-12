import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { DEFAULT_BOOK_SLOTS } from '../../src/app/online/protocol/bookSlots.ts';
import type { PlayerBook } from '../../src/app/online/protocol/book.ts';
import type { GmMessage } from '../../src/app/online/protocol/game.ts';
import { TestGm, createTable, startTestRelay, stopTestRelay, until, type TestRelay } from './helpers.ts';

// The book's sheet tab says what became of the character's statblock (#309): coming until the GM's
// Atlas tells, none where the character has none, and failed where it could not be read or drawn.
const CHROMIUM = '/usr/bin/chromium';
const BUILT = path.join(import.meta.dirname, '..', 'player', 'dist', 'index.html');
const COMING = 'Ta fiche de personnage arrive…';
const NONE = 'Le MJ n\'a pas encore créé la fiche de ton personnage.';
const FAILED = 'La fiche de ton personnage n\'a pas pu être préparée chez le MJ ; il en a été averti.';

describe.skipIf(!existsSync(CHROMIUM) || !existsSync(BUILT))('the sheet tab of the player book', () => {
  let test: TestRelay;
  let browser: Browser;
  let page: Page;
  let gm: TestGm;

  beforeAll(async () => {
    test = await startTestRelay();
    browser = await chromium.launch({ executablePath: CHROMIUM });
    page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  });

  afterAll(async () => {
    gm?.connection.stop();
    await browser?.close();
    await stopTestRelay(test);
  });

  const sheetSays = (text: string): Promise<unknown> => page.waitForFunction((wanted) => document.querySelector('.sb-page .book-empty')?.textContent === wanted, text, { timeout: 5_000 });

  it('says coming, then none, then that it could not be prepared, as the GM tells', async () => {
    const created = await createTable(test.gmOrigin);
    gm = new TestGm(test.gmOrigin, created.code, created.secret);
    await until(() => gm.status === 'online', 'GM online');
    await page.goto(`http://127.0.0.1:${test.relay.publicPort}/#${created.code}`);
    await page.fill('.join-input >> nth=0', 'Bran');
    await page.click('.join-button');
    await until(() => gm.joined.length === 1, 'player seated', 10_000);
    const player = gm.joined[0]?.id ?? '';
    const send = (body: GmMessage): void => gm.connection.send(body, player);

    const book: PlayerBook = {
      character: { name: 'Mage recette', art: null, ring: '#3366ff', resources: [] },
      worldMap: null, items: [], notes: [], pins: [], quests: [], purse: [], slots: DEFAULT_BOOK_SLOTS, equipped: [],
    };
    send({ t: 'book', book } as GmMessage);
    await page.waitForSelector('.player-book button', { timeout: 5_000 });
    await page.click('.player-book button');
    await page.click('.book-tab[data-tab="sheet"]');
    await sheetSays(COMING);

    send({ t: 'book-statblock', statblock: null } as GmMessage);
    await sheetSays(NONE);

    send({ t: 'book-statblock', statblock: null, failed: true } as GmMessage);
    await sheetSays(FAILED);
  }, 60_000);
});
