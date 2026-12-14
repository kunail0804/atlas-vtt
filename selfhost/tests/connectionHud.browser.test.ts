import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page, type WebSocketRoute } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CLOSE } from '../../src/app/online/protocol/relay.ts';
import { TestGm, createTable, startTestRelay, stopTestRelay, until, type TestRelay } from './helpers.ts';

// The player sees how their link to the table stands without a console (#68): connected with its round
// trip, and a close by the relay's rate limit, then the page back, said as such.
const CHROMIUM = '/usr/bin/chromium';
const BUILT = path.join(import.meta.dirname, '..', 'player', 'dist', 'index.html');

describe.skipIf(!existsSync(CHROMIUM) || !existsSync(BUILT))('the connection HUD of the player page', () => {
  let test: TestRelay;
  let browser: Browser;
  let page: Page;
  let gm: TestGm;
  /** The page's sockets to the relay, passed through as they are, so a test can close one as the relay would. */
  const sockets: WebSocketRoute[] = [];

  beforeAll(async () => {
    test = await startTestRelay();
    browser = await chromium.launch({ executablePath: CHROMIUM });
    page = await browser.newPage();
    await page.routeWebSocket(/\/socket$/, (socket) => {
      socket.connectToServer();
      sockets.push(socket);
    });
  });

  afterAll(async () => {
    gm?.connection.stop();
    await browser?.close();
    await stopTestRelay(test);
  });

  const hud = (): Promise<{ state: string | undefined; text: string }> => page.evaluate(() => {
    const element = document.querySelector<HTMLElement>('.connection-hud');
    return { state: element?.dataset.state, text: element?.textContent ?? '' };
  });

  it('shows the link connected with its round trip, then a rate-limit close and the way back', async () => {
    const created = await createTable(test.gmOrigin);
    gm = new TestGm(test.gmOrigin, created.code, created.secret);
    await until(() => gm.status === 'online', 'GM online');
    await page.goto(`http://127.0.0.1:${test.relay.publicPort}/#${created.code}`);
    await page.fill('.join-input >> nth=0', 'Bran');
    await page.click('.join-button');
    await until(() => gm.joined.length === 1, 'player seated', 10_000);
    await page.waitForFunction(() => /Connecté · \d+ ms/.test(document.querySelector('.connection-hud')?.textContent ?? ''), null, { timeout: 10_000 });
    expect((await hud()).state).toBe('connected');
    // The GM hears how the link stands, beside the player in its panel.
    const linkStates = (): Record<string, unknown>[] => gm.messages.map((m) => m.body as Record<string, unknown>).filter((body) => body.t === 'link-state');
    await until(() => linkStates().length === 1, 'link state told', 5_000);
    expect(linkStates()[0]).toMatchObject({ reconnects: 0, rateLimited: false });

    // The relay closes the link for too many frames: said, and the page comes back by itself.
    await sockets.at(-1)!.close({ code: CLOSE.rateLimited, reason: 'too many frames' });
    await page.waitForFunction(() => {
      const element = document.querySelector<HTMLElement>('.connection-hud');
      return element?.dataset.state === 'degraded' && (element.textContent ?? '').includes('1 reconnexion');
    }, null, { timeout: 15_000 });
    const back = await hud();
    expect(back.text).toContain('Trop de messages envoyés d\'un coup.');
    expect(await page.evaluate(() => document.querySelector<HTMLElement>('.connection-hud')?.dataset.rateLimited)).toBe('true');
    await until(() => linkStates().some((state) => state.rateLimited === true && state.reconnects === 1), 'rate limit told to the GM', 5_000);
  }, 60_000);
});
