import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AssetRef } from '../../src/app/online/protocol/asset.ts';
import type { SharedTableSound } from '../../src/app/online/protocol/sound.ts';
import { TestGm, createTable, startTestRelay, stopTestRelay, storeAsset, until, type TestRelay } from './helpers.ts';

// The table's sound on the built page: nothing plays before the player says so, then the GM's own engine
// plays the state the GM sends on the table's clock, at the place the table is; the GM hears how it stands,
// and the device keeps its switch. The GM is the plugin's own connection code; the sound is an Atlas copy.
const CHROMIUM = '/usr/bin/chromium';
const BUILT = path.join(import.meta.dirname, '..', 'player', 'dist', 'index.html');
const TONE = path.join(import.meta.dirname, '..', '..', 'tests', 'fixtures', 'sound', 'tone220-3s.ogg');
const SECONDS = 3;
const SHOTS = process.env.ATLAS_SHOTS;

/** What the page's audio does, recorded before its own code runs: every context made, and every sound started with where in it. */
const RECORD_AUDIO = (): void => {
  const record = { contexts: 0, starts: [] as { offset: number; at: number; length: number }[] };
  Object.assign(window, { audioRecord: record });
  const Original = window.AudioContext;
  window.AudioContext = class extends Original {
    constructor(options?: AudioContextOptions) {
      super(options);
      record.contexts += 1;
    }
  };
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, when = 0, offset = 0, duration?: number) {
    // When it sounds, on this page's own clock.
    const at = Date.now() + Math.max(0, when - this.context.currentTime) * 1000;
    record.starts.push({ offset, at, length: this.buffer?.duration ?? 0 });
    return duration === undefined ? start.call(this, when, offset) : start.call(this, when, offset, duration);
  };
};

interface AudioRecord {
  readonly contexts: number;
  readonly starts: readonly { readonly offset: number; readonly at: number; readonly length: number }[];
}

function tableSound(ref: AssetRef, startAt: number, silenced = false, revision = 1): SharedTableSound {
  return {
    revision, silenced, silenceFade: { at: startAt, ms: 0 },
    music: { tracks: [{ key: ref.id, frames: SECONDS * 48_000, gainDb: 0, asset: ref }], seed: 1, shuffle: false, startAt, gainDb: 0, fade: { at: startAt, ms: 0 } },
    outgoing: [], layers: [], outgoingLayers: [],
  };
}

describe.skipIf(!existsSync(CHROMIUM) || !existsSync(BUILT))('the table\'s sound on the player page', () => {
  let test: TestRelay;
  let browser: Browser;
  let page: Page;
  let gm: TestGm;

  beforeAll(async () => {
    test = await startTestRelay();
    browser = await chromium.launch({ executablePath: CHROMIUM });
    page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    await page.addInitScript(RECORD_AUDIO);
    page.on('pageerror', (error) => console.log('PAGEERROR', String(error)));
  });

  afterAll(async () => {
    gm?.connection.stop();
    await browser?.close();
    await stopTestRelay(test);
  });

  const shot = async (name: string): Promise<void> => {
    if (SHOTS !== undefined) await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  };

  it('asks before it plays, plays where the table is, tells the GM, and keeps the device\'s switch', async () => {
    const created = await createTable(test.gmOrigin);
    gm = new TestGm(test.gmOrigin, created.code, created.secret);
    await until(() => gm.status === 'online', 'GM online');
    const states = (): { state: string; waiting: string[] }[] => gm.messages.map((m) => m.body as Record<string, unknown>).filter((body) => body.t === 'sound-state') as never;
    const last = (): { state: string; waiting: string[] } | undefined => states().at(-1);
    const audio = (): Promise<AudioRecord> => page.evaluate(() => (window as unknown as { audioRecord: AudioRecord }).audioRecord);
    const prompt = page.locator('.sound-prompt');

    await page.goto(`http://127.0.0.1:${test.relay.publicPort}/#${created.code}`);
    await page.fill('.join-input >> nth=0', 'Mira');
    await page.click('.join-button');
    await until(() => gm.joined.length === 1, 'player seated', 10_000);
    const player = gm.joined[0]?.id ?? '';
    // Seated: the GM's line hears at once that this player would have to tap.
    await until(() => last()?.state === 'needs-tap', 'needs-tap told', 10_000);

    const ref = await storeAsset(test, new Uint8Array(readFileSync(TONE)), 'audio/ogg', 'audio');
    // The track began 1.5 s ago on the table's clock (the relay's, on this machine the same as Date.now()).
    const startAt = Date.now() - 1500;
    gm.connection.send({ t: 'sound', state: tableSound(ref, startAt) }, player);
    await prompt.waitFor({ state: 'visible', timeout: 10_000 });
    // Asked, and nothing made to play before the answer.
    expect((await audio()).contexts).toBe(0);
    expect(await prompt.textContent()).toContain('Activer le son');
    await shot('sound-prompt');

    await page.click('.sound-prompt-enable');
    await until(() => last()?.state === 'playing' && last()?.waiting.length === 0, 'playing told', 15_000);
    await prompt.waitFor({ state: 'hidden' });
    const { starts } = await audio();
    const track = starts.find((started) => started.length > 2);
    expect(track).toBeDefined();
    // Where the table is when it sounds, within what a listener could tell.
    const expected = (((track!.at - startAt) / 1000) % SECONDS + SECONDS) % SECONDS;
    expect(Math.abs(track!.offset - expected)).toBeLessThan(0.1);
    expect(track!.offset).toBeGreaterThan(0.5);

    // The switch on the toolbar cuts the sound on this device, and the GM hears so.
    await page.locator('.player-sound').getByRole('button', { name: 'Couper le son', exact: true }).click();
    await until(() => last()?.state === 'off', 'off told');
    expect(await page.evaluate(() => JSON.parse(window.localStorage.getItem('atlas-vtt:sound') ?? '{}').muted)).toBe(true);

    // Kept by this browser: a reload stays silent, asks nothing, and tells the GM again.
    const told = states().length;
    await page.reload();
    await until(() => states().length > told && last()?.state === 'off', 'off told after reload', 10_000);
    gm.connection.send({ t: 'sound', state: tableSound(ref, startAt, false, 2) }, player);
    await page.waitForTimeout(500);
    expect(await prompt.isVisible()).toBe(false);
    expect((await audio()).contexts).toBe(0);

    // The switch gives it back in the press that the browser asks for.
    await page.locator('.player-sound').getByRole('button', { name: 'Activer le son', exact: true }).click();
    await until(() => last()?.state === 'playing', 'playing again', 15_000);
    expect(await page.evaluate(() => JSON.parse(window.localStorage.getItem('atlas-vtt:sound') ?? '{}').muted)).toBe(false);

    // The menu's levels are the device's too: the ambience down to nothing, the music and the dice untouched.
    await page.locator('.player-sound').getByRole('button', { name: 'Son', exact: true }).click();
    const ambience = page.getByRole('slider', { name: 'Ambiance' });
    await ambience.focus();
    await page.keyboard.press('Home');
    await shot('sound-menu');
    expect(await page.evaluate(() => JSON.parse(window.localStorage.getItem('atlas-vtt:sound') ?? '{}'))).toEqual({ music: 100, ambience: 0, dice: 100, muted: false });
    await page.keyboard.press('Escape');

    // Stop all: a page that has not let sound play is asked nothing while the table is silent; Bring back asks it again.
    await page.reload();
    await until(() => last()?.state === 'needs-tap', 'needs-tap after reload', 10_000);
    const stoppedAt = Date.now();
    gm.connection.send({ t: 'sound', state: { ...tableSound(ref, startAt, true, 3), silenceFade: { at: stoppedAt, ms: 0 } } }, player);
    await page.waitForTimeout(500);
    expect(await prompt.isVisible()).toBe(false);
    gm.connection.send({ t: 'sound', state: { ...tableSound(ref, startAt, false, 4), silenceFade: { at: Date.now(), ms: 0 } } }, player);
    await prompt.waitFor({ state: 'visible', timeout: 5_000 });
  }, 90_000);

  it('asks again after "Later" only for a new sound, and leaves the toolbar\'s menus usable (#239)', async () => {
    const created = await createTable(test.gmOrigin);
    const host = new TestGm(test.gmOrigin, created.code, created.secret);
    await until(() => host.status === 'online', 'GM online');
    const other = await browser.newPage({ viewport: { width: 1200, height: 800 } });
    const prompt = other.locator('.sound-prompt');
    try {
      await other.goto(`http://127.0.0.1:${test.relay.publicPort}/#${created.code}`);
      await other.fill('.join-input >> nth=0', 'Bran');
      await other.click('.join-button');
      await until(() => host.joined.length === 1, 'player seated', 10_000);
      const player = host.joined[0]?.id ?? '';
      const ref = await storeAsset(test, new Uint8Array(readFileSync(TONE)), 'audio/ogg', 'audio');
      const second = await storeAsset(test, new Uint8Array([...readFileSync(TONE), 0]), 'audio/ogg', 'audio');
      const startAt = Date.now();

      // Nothing plays at the table: nothing is asked.
      host.connection.send({ t: 'sound', state: { ...tableSound(ref, startAt), music: null } }, player);
      await other.waitForTimeout(500);
      expect(await prompt.isVisible()).toBe(false);

      host.connection.send({ t: 'sound', state: tableSound(ref, startAt, false, 2) }, player);
      await prompt.waitFor({ state: 'visible', timeout: 10_000 });
      // A toolbar menu opens while the question stands.
      await other.locator('.player-toolbar .atlas-tool-group .atlas-dropdown-trigger').first().click();
      await other.locator('.atlas-dropdown-content').first().waitFor({ state: 'visible', timeout: 5_000 });
      await other.keyboard.press('Escape');

      await other.click('.sound-prompt-later');
      await prompt.waitFor({ state: 'hidden' });
      // The same state told again, and a gesture on the page: still nothing asked.
      host.connection.send({ t: 'sound', state: tableSound(ref, startAt, false, 3) }, player);
      await other.locator('.player-toolbar .atlas-tool-group .atlas-dropdown-trigger').first().click();
      await other.keyboard.press('Escape');
      await other.waitForTimeout(500);
      expect(await prompt.isVisible()).toBe(false);

      // A new sound the GM starts asks again.
      const both = tableSound(ref, startAt, false, 4);
      host.connection.send({ t: 'sound', state: { ...both, layers: [{ sound: { key: second.id, frames: SECONDS * 48_000, gainDb: 0, asset: second }, startAt: Date.now(), gainDb: 0, fade: { at: Date.now(), ms: 0 } }] } }, player);
      await prompt.waitFor({ state: 'visible', timeout: 5_000 });
    } finally {
      await other.close();
      host.connection.stop();
    }
  }, 60_000);
});
