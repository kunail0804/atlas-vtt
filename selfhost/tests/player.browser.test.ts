import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { GmMessage } from '../../src/app/online/protocol/game.ts';
import { TestGm, createTable, startTestRelay, stopTestRelay, storeAsset, until, type TestRelay } from './helpers.ts';
import { png } from './png.ts';

// The page as players get it: built (`npm run player:build`), served by a real relay, driven in
// Chromium, with the plugin's own connection code as the GM. Skipped where no Chromium is installed.
const CHROMIUM = '/usr/bin/chromium';
const BUILT = path.join(import.meta.dirname, '..', 'player', 'dist', 'index.html');
const MAP_W = 1000;
const MAP_H = 600;
const TOKEN = 'a1b2c3d4e5f6a1b2c3d4e5f6';
const TOKEN_AT = { x: 200, y: 300 };

describe.skipIf(!existsSync(CHROMIUM) || !existsSync(BUILT))('the player page in a browser', () => {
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

  it('joins, shows the map under the fog, moves the own token and chats', async () => {
    const created = await createTable(test.gmOrigin);
    gm = new TestGm(test.gmOrigin, created.code, created.secret);
    await until(() => gm.status === 'online', 'GM online');

    // A map: left half green, right half red. The GM's fog covers the right half.
    const mapBytes = png(MAP_W, MAP_H, (x) => (x < MAP_W / 2 ? [40, 160, 60] : [200, 40, 40]));
    const mapRef = await storeAsset(test, mapBytes, 'image/png');
    const send = (body: GmMessage, to: string): void => gm.connection.send(body, to);

    await page.goto(`http://127.0.0.1:${test.relay.publicPort}/#${created.code}`);
    await page.fill('.join-input >> nth=0', 'Mira');
    await page.click('.join-button');
    await until(() => gm.joined.length === 1, 'player seated', 10_000);
    const player = gm.joined[0]?.id ?? '';

    send({ t: 'scene', scene: { id: 's1', map: mapRef, lit: false } }, player);
    // A goblin with 2 of 10 hit points left: its bar must be red by the plugin's rule, under a 'heart' condition.
    const goblin = { id: 'b1b2c3d4e5f6a1b2c3d4e5f6', x: 300, y: 150, size: 70, cells: 1, rotation: 0, art: null, name: 'Gobelin', ring: { colour: '#aa3333', size: 80 }, claim: null, badge: null,
      ui: { nameplate: true, downed: false, bars: [{ colour: '#22c55e', direction: 'drains', defeats: true, current: 2, max: 10 }], conditions: [{ colour: '#3b82f6', glyph: { kind: 'icon', icon: 'heart' }, value: 2 }] } } as const;
    send({ t: 'tokens', scene: 's1', seq: 1, cell: 70, snap: null, tokens: [{ id: TOKEN, ...TOKEN_AT, size: 70, cells: 1, rotation: 0, art: null, name: 'Mira', ring: { colour: '#3366ff', size: 80 }, claim: 'taken', badge: null, ui: null }, goblin] }, player);
    send({ t: 'mine', scene: 's1', tokens: [TOKEN] }, player);
    send({ t: 'fog', scene: 's1', seq: 1, fog: [{ type: 'rectangle', erase: false, x: MAP_W / 2, y: 0, width: MAP_W / 2, height: MAP_H }] }, player);

    // The page asks for the map by hash; the GM answers with the plugin's own chunks.
    await page.waitForFunction(() => (document.querySelector('.status') as HTMLElement | null)?.hidden === true, null, { timeout: 10_000 });

    // Where the map lies on screen: the page frames it with a 5 % margin, centred.
    const scale = Math.min(1200 / (MAP_W * 1.05), 800 / (MAP_H * 1.05));
    const screen = (x: number, y: number): { x: number; y: number } => ({ x: 600 + (x - MAP_W / 2) * scale, y: 400 + (y - MAP_H / 2) * scale });
    await page.waitForTimeout(300);
    const shot = await page.screenshot();
    // Decoded through an <img>: the page's policy allows data: images but no fetch of them.
    const pixel = async (x: number, y: number): Promise<number[]> => page.evaluate(async ({ data, px, py }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d');
      context?.drawImage(image, 0, 0);
      return [...(context?.getImageData(Math.round(px), Math.round(py), 1, 1).data ?? [])];
    }, { data: shot.toString('base64'), px: x, py: y });
    const visible = await pixel(screen(100, 100).x, screen(100, 100).y);
    const fogged = await pixel(screen(900, 300).x, screen(900, 300).y);
    expect(visible[1]).toBeGreaterThan(120);
    expect(fogged.slice(0, 3)).toEqual([0, 0, 0]);
    // The goblin's bar: below its ring (outer 80), 20 % filled from the left, in the plugin's critical red.
    const bar = await pixel(screen(268, 150 + 43 + 3).x, screen(268, 150 + 43 + 3).y);
    expect(bar.slice(0, 3)).toEqual([0xef, 0x44, 0x44]);
    const track = await pixel(screen(330, 150 + 43 + 3).x, screen(330, 150 + 43 + 3).y);
    expect(track.slice(0, 3)).toEqual([0x1b, 0x1d, 0x22]);

    const from = screen(TOKEN_AT.x, TOKEN_AT.y);
    const to = screen(TOKEN_AT.x + 100, TOKEN_AT.y);
    // Out of turn the GM holds the own token (#310): the forbidden pointer over it, and a drag takes nothing up.
    const own = { id: TOKEN, ...TOKEN_AT, size: 70, cells: 1, rotation: 0, art: null, name: 'Mira', ring: { colour: '#3366ff', size: 80 }, claim: 'taken', badge: null, ui: null } as const;
    const cursors = (): Promise<string[]> => page.evaluate(() => [...document.querySelectorAll('canvas')].map((canvas) => canvas.style.cursor));
    send({ t: 'tokens', scene: 's1', seq: 2, cell: 70, snap: null, tokens: [{ ...own, held: true }, goblin] }, player);
    await page.waitForTimeout(200);
    await page.mouse.move(from.x, from.y);
    await page.waitForFunction(() => [...document.querySelectorAll('canvas')].some((canvas) => canvas.style.cursor === 'not-allowed'), null, { timeout: 5_000 });
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(300);
    expect(gm.messages.some((m) => ['drag', 'move'].includes((m.body as { t?: string }).t ?? ''))).toBe(false);
    // Its turn: the hand again, and the drag below goes as before.
    send({ t: 'tokens', scene: 's1', seq: 3, cell: 70, snap: null, tokens: [own, goblin] }, player);
    await page.mouse.move(from.x + 1, from.y);
    await page.waitForFunction(() => [...document.querySelectorAll('canvas')].some((canvas) => canvas.style.cursor === 'grab'), null, { timeout: 5_000 });
    expect(await cursors()).not.toContain('not-allowed');

    // Drag the own token 100 px right: the GM gets drags, then the move.
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await page.mouse.up();
    await until(() => gm.messages.some((m) => (m.body as { t?: string }).t === 'move'), 'move sent', 5_000);
    const move = gm.messages.find((m) => (m.body as { t?: string }).t === 'move')?.body as { id: string; x: number; y: number };
    expect(move.id).toBe(TOKEN);
    expect(move.x).toBeGreaterThan(TOKEN_AT.x + 80);
    expect(gm.messages.some((m) => (m.body as { t?: string }).t === 'drag')).toBe(true);

    // Chat through the plugin's own log panel.
    await page.click('.atlas-bottom-toolbar-row__start button');
    const field = page.locator('textarea').first();
    await field.fill('Bonjour la table');
    await field.press('Enter');
    await until(() => gm.messages.some((m) => (m.body as { t?: string; text?: string }).t === 'chat'), 'chat sent', 5_000);
    const chat = gm.messages.find((m) => (m.body as { t?: string }).t === 'chat')?.body as { text: string };
    expect(chat.text).toBe('Bonjour la table');
    await page.click('.atlas-bottom-toolbar-row__start button');
    // A second press on the button closes the panel (it is the host's toggle, not a press outside).
    expect(await page.locator('textarea').count()).toBe(0);

    // The GM's measurement, drawn by the plugin's own overlay: a white line across the green half.
    const measurement = { mode: 'metric', unitType: 'meters', unitDistance: 1.5, ruleDistance: 1.5, diagonalRule: 'equidistant', rangeBands: [], coneAngle: 53 } as const;
    send({ t: 'rules', scene: 's1', grid: { type: 'square', size: 70, offsetX: 0, offsetY: 0 }, snap: true, measurement, accent: '#ffffff' } as GmMessage, player);
    send({ t: 'marks', scene: 's1', lasers: [], measures: [{ who: 'gm', color: '#ffffff', live: null, kept: [{ shape: 'line', a: [60, 520], b: [440, 520] }] }] }, player);
    // Read from new screenshots until the line is drawn: the messages pass the relay and the page
    // draws them in its next frame, which takes far longer than a fixed pause with WebGL in software (CI).
    const lineAt = screen(420, 520);
    let onLine: number[] = [];
    for (const deadline = Date.now() + 15_000; ;) {
      const marked = await page.screenshot();
      onLine = await page.evaluate(async ({ data, px, py }) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = new OffscreenCanvas(image.width, image.height);
        const context = canvas.getContext('2d');
        context?.drawImage(image, 0, 0);
        return [...(context?.getImageData(Math.round(px), Math.round(py), 1, 1).data ?? [])];
      }, { data: marked.toString('base64'), px: lineAt.x, py: lineAt.y });
      if ((onLine[0] ?? 0) > 150 || Date.now() > deadline) break;
      await page.waitForTimeout(250);
    }
    expect(onLine[0]).toBeGreaterThan(150);

    // The player's own ruler: a drag sends the measurement while it lasts, and its end on release.
    const sentOf = (t: string): Record<string, unknown>[] => gm.messages.map((m) => m.body as Record<string, unknown>).filter((body) => body.t === t);
    await page.keyboard.press('m');
    const start = screen(350, 400);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(screen(470, 400).x, start.y, { steps: 6 });
    await until(() => sentOf('measure').some((body) => body.live !== null), 'live measurement sent', 5_000);
    await page.mouse.up();
    await until(() => sentOf('measure').at(-1)?.live === null, 'measurement ended', 5_000);
    const live = sentOf('measure').find((body) => body.live !== null)?.live as { shape: string; a: number[] };
    expect(live.shape).toBe('line');
    expect(live.a[0]).toBeCloseTo(350, -1);

    // The laser: pointing with the button down sends it on.
    await page.keyboard.press('v');
    await page.keyboard.press('v');
    await page.mouse.move(screen(380, 200).x, screen(380, 200).y);
    await page.mouse.down();
    await page.mouse.move(screen(450, 240).x, screen(450, 240).y, { steps: 6 });
    await until(() => sentOf('laser').some((body) => body.on === true), 'laser sent', 5_000);
    await page.mouse.up();
    // Back to moving: the own token drags again.
    await page.keyboard.press('Escape');

    // One Escape does one thing (#307): with the draw tool's menu open it closes the menu and keeps the tool; the next goes back to moving.
    const drawButton = page.locator('.player-toolbar .atlas-tool-group').nth(1).locator('.btn--toolbar').first();
    const activeTools = (): Promise<number> => page.locator('.player-toolbar .btn--toolbar.is-active').count();
    await page.keyboard.press('b');
    await page.locator('.player-toolbar .atlas-tool-group .atlas-dropdown-trigger').nth(1).click();
    await page.locator('.atlas-dropdown-content').first().waitFor({ state: 'visible' });
    expect(await drawButton.getAttribute('class')).toContain('is-active');
    await page.keyboard.press('Escape');
    await page.locator('.atlas-dropdown-content').first().waitFor({ state: 'detached' });
    expect(await drawButton.getAttribute('class')).toContain('is-active');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelectorAll('.player-toolbar .atlas-tool-group')[1]?.querySelector('.btn--toolbar')?.classList.contains('is-active'));
    expect(await activeTools()).toBe(1);

    // An image the GM shows: fetched by hash, shown over the map, closed by the player for good.
    const pictureBytes = png(200, 100, () => [30, 90, 200]);
    const pictureRef = await storeAsset(test, pictureBytes, 'image/png');
    const asked = gm.messages.length;
    const showing = (id: string): GmMessage => ({ t: 'shown-image', shown: { id, image: pictureRef, width: 200, height: 100 } });
    send(showing('c'.repeat(24)), player);
    await page.waitForFunction(() => (document.querySelector('.viewer-image') as HTMLImageElement | null)?.naturalWidth === 200, null, { timeout: 5_000 });
    await page.click('.viewer-close');
    expect(await page.locator('.viewer').count()).toBe(0);
    send(showing('c'.repeat(24)), player);
    await page.waitForTimeout(300);
    expect(await page.locator('.viewer').count()).toBe(0);
    send(showing('d'.repeat(24)), player);
    await page.waitForSelector('.viewer');
    send({ t: 'shown-image', shown: null }, player);
    await page.waitForSelector('.viewer', { state: 'detached', timeout: 5_000 });

    // The initiative list: the GM's order, the turn marked, a name the player view hides shown as '?'.
    const combatant = (name: string | null, initiative: number, turn: boolean, side: 'players' | 'opponents'): Record<string, unknown> => ({ initiative, name, turn, sitsOut: false, art: null, ring: null, side, hp: null });
    const list = { isActive: true, round: 2, bySides: false, firstSide: 'players', activeSide: null, combatants: [combatant('Mira', 18, false, 'players'), combatant(null, 12, true, 'opponents'), combatant('Bran', 7, false, 'players')] };
    send({ t: 'initiative', scene: 's1', list } as GmMessage, player);
    await page.waitForSelector('.initiative:not([hidden])');
    expect(await page.locator('.combatant-name').allTextContents()).toEqual(['Mira', '?', 'Bran']);
    expect(await page.locator('.combatant[data-turn="true"] .combatant-number').textContent()).toBe('12');
    expect(await page.locator('.initiative-title').textContent()).toContain('round 2');
    send({ t: 'initiative', scene: 's1', list: { ...list, bySides: true, firstSide: 'opponents', activeSide: 'players' } } as GmMessage, player);
    await page.waitForFunction(() => document.querySelectorAll('.initiative-side').length === 2);
    expect(await page.locator('.initiative-side').allTextContents()).toEqual(['Adversaires', 'Joueurs']);
    expect(await page.locator('.initiative-side[data-turn="true"]').textContent()).toBe('Joueurs');
    send({ t: 'initiative', scene: 's1', list: null } as GmMessage, player);
    await page.waitForSelector('.initiative', { state: 'hidden' });

    // A drawing with the plugin's own layer: a thick red stroke across the green half.
    send({ t: 'annotations', scene: 's1', drawings: [{ type: 'pen', points: [60, 560, 440, 560], colour: '#ff0000', width: 12, opacity: 1 }], texts: [{ x: 300, y: 450, text: 'Taverne', fontSize: 24, fontFamily: 'sans-serif', colour: '#ffffff', background: null, padding: 8, radius: 0, opacity: 1, align: 'center', bold: true, italic: false, rotation: 0, scale: 1 }] } as GmMessage, player);
    await page.waitForTimeout(400);
    const drawn = await page.screenshot();
    const stroke = await page.evaluate(async ({ data, px, py }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${data}`;
      await image.decode();
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d');
      context?.drawImage(image, 0, 0);
      return [...(context?.getImageData(Math.round(px), Math.round(py), 1, 1).data ?? [])];
    }, { data: drawn.toString('base64'), px: screen(100, 560).x, py: screen(100, 560).y });
    expect(stroke.slice(0, 3)).toEqual([255, 0, 0]);

    // A readable pin: opening it finds it.
    const pinId = 'e1e2e3e4e5e6e7e8e9e0eaeb';
    send({ t: 'pins', scene: 's1', pins: [{ id: pinId, x: 420, y: 100, icon: 'location', found: null }] } as GmMessage, player);
    await page.waitForTimeout(300);
    await page.mouse.click(screen(420, 100).x, screen(420, 100).y);
    await until(() => sentOf('pin-found').some((body) => body.pin === pinId), 'pin found sent', 5_000);

    // Widgets: a counter, a clock with its count, and a running timer that counts down on its own.
    send({ t: 'widgets', scene: 's1', bar: { scale: 1, widgets: [
      { kind: 'counter', label: 'Or', icon: 'coin', colour: null, value: 3 },
      { kind: 'clock', label: 'Rituel', icon: 'star', colour: null, value: 2, segments: 6, showCount: true },
      { kind: 'timer', label: 'Torche', icon: 'hourglass', colour: null, value: 5, since: 0 },
    ] } } as GmMessage, player);
    await page.waitForSelector('.widgets:not([hidden])');
    expect(await page.locator('.widget-value').allTextContents()).toEqual(['3', '2/6', '0:05']);
    await page.waitForTimeout(2_600);
    const later = (await page.locator('.widget-value').allTextContents())[2];
    expect(['0:02', '0:03']).toContain(later);

    // A roll thrown in 3D with the plugin's own stack, named by who rolled.
    const pageErrors: string[] = [];
    page.on('pageerror', (error) => pageErrors.push(String(error)));
    send({ t: 'roll', who: 'gm', token: null, result: { id: 'roll-1', timestamp: Date.now(), formula: '1d20+3', rolls: [{ die: 'd20', value: 17, max: 20 }], modifiers: 3, total: 20 } } as GmMessage, player);
    // The first roll builds the dice's 3D stage, which takes seconds with WebGL in software (CI, a headless Chromium).
    await page.waitForSelector('.dice-area > *', { timeout: 20_000 });
    await page.waitForTimeout(2_500);
    await page.screenshot({ path: '/tmp/atlas-dice-shot.png' });
    expect(pageErrors).toEqual([]);
  }, 60_000);
});
