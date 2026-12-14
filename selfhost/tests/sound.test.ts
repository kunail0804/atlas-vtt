import { describe, expect, it } from 'vitest';
import { DEFAULT_SOUND_SETTINGS, SoundSettingsStore, diceVolume, localLevels, readSoundSettings, volumeDb } from '../player/src/soundSettings.ts';
import { sameReport, soundReport } from '../player/src/soundReport.ts';
import type { AssetRef } from '../../src/app/online/protocol/asset.ts';
import { MAX_SOUND_WAITING, parsePlayerSoundState, type SharedSoundInfo, type SharedTableSound } from '../../src/app/online/protocol/sound.ts';
import { asksForSound, audibleKeys, type SoundAsk } from '../player/src/soundAsk.ts';

// The page's own rules for the table's sound: the levels a device keeps, and what the GM is told.

/** A browser's storage reduced to a map. */
function memoryStorage(): Pick<Storage, 'getItem' | 'setItem'> & { readonly items: Map<string, string> } {
  const items = new Map<string, string>();
  return { items, getItem: (key) => items.get(key) ?? null, setItem: (key, value) => void items.set(key, value) };
}

describe('the sound settings of a device', () => {
  it('reads what it can of what was stored, and the default for the rest', () => {
    expect(readSoundSettings(null)).toEqual(DEFAULT_SOUND_SETTINGS);
    expect(readSoundSettings({ music: 40, ambience: 'loud', dice: 250, muted: 'yes' })).toEqual({ music: 40, ambience: 100, dice: 100, muted: false });
    expect(readSoundSettings({ music: -5, ambience: 33.4, dice: 0, muted: true })).toEqual({ music: 0, ambience: 33, dice: 0, muted: true });
  });

  it('keeps the levels and the switch in this browser, and reads them back on the next visit', () => {
    const storage = memoryStorage();
    const store = new SoundSettingsStore(storage);
    let heard = 0;
    store.subscribe(() => (heard += 1));
    store.update({ music: 50, muted: true });
    expect(heard).toBe(1);
    expect(new SoundSettingsStore(storage).get()).toEqual({ music: 50, ambience: 100, dice: 100, muted: true });
  });

  it('starts from the defaults where the stored settings cannot be read', () => {
    const storage = memoryStorage();
    storage.setItem('atlas-vtt:sound', '{not json');
    expect(new SoundSettingsStore(storage).get()).toEqual(DEFAULT_SOUND_SETTINGS);
  });
});

describe('how a volume sounds', () => {
  it('is the GM\'s level at full, half the gain at the middle of its travel squared, and off at 0', () => {
    expect(volumeDb(100)).toBe(0);
    expect(volumeDb(0)).toBe(Number.NEGATIVE_INFINITY);
    expect(volumeDb(50)).toBeCloseTo(-12.04, 2);
    expect(volumeDb(10)).toBeCloseTo(-40, 6);
  });

  it('gives the engine the music and ambience levels, and cuts everything at the master when muted', () => {
    expect(localLevels({ music: 100, ambience: 50, dice: 100, muted: false })).toEqual({ musicDb: 0, ambienceDb: volumeDb(50), masterDb: 0 });
    expect(localLevels({ music: 100, ambience: 100, dice: 100, muted: true }).masterDb).toBe(Number.NEGATIVE_INFINITY);
  });

  it('gives the dice their own volume, silent when muted', () => {
    expect(diceVolume({ music: 0, ambience: 0, dice: 30, muted: false })).toBeCloseTo(0.3);
    expect(diceVolume({ music: 100, ambience: 100, dice: 100, muted: true })).toBe(0);
  });
});

describe('what the GM is told of a page\'s sound', () => {
  it('is off when the player cut it, a tap while they have not let it play, else the output\'s own state', () => {
    expect(soundReport({ muted: true, enabled: true, lifecycle: 'playing', waiting: ['a'.repeat(64)] })).toEqual({ t: 'sound-state', state: 'off', waiting: [] });
    expect(soundReport({ muted: false, enabled: false, lifecycle: 'off', waiting: [] }).state).toBe('needs-tap');
    expect(soundReport({ muted: false, enabled: true, lifecycle: 'joining', waiting: [] }).state).toBe('joining');
    expect(soundReport({ muted: false, enabled: true, lifecycle: 'needs-tap', waiting: [] }).state).toBe('needs-tap');
  });

  it('names the sounds it waits for once each, no more than the GM reads, in a message the GM takes', () => {
    const keys = Array.from({ length: MAX_SOUND_WAITING + 4 }, (_, index) => index.toString(16).padStart(64, '0'));
    const report = soundReport({ muted: false, enabled: true, lifecycle: 'playing', waiting: [keys[0]!, ...keys] });
    expect(report.waiting).toEqual(keys.slice(0, MAX_SOUND_WAITING));
    expect(parsePlayerSoundState({ ...report })).toEqual(report);
  });

  it('is sent again only when it changed', () => {
    const playing = soundReport({ muted: false, enabled: true, lifecycle: 'playing', waiting: [] });
    expect(sameReport(null, playing)).toBe(false);
    expect(sameReport(playing, soundReport({ muted: false, enabled: true, lifecycle: 'playing', waiting: [] }))).toBe(true);
    expect(sameReport(playing, soundReport({ muted: false, enabled: true, lifecycle: 'playing', waiting: ['b'.repeat(64)] }))).toBe(false);
  });
});

describe('when the page asks the player to let sound play (#239)', () => {
  const ref = (id: string): AssetRef => ({ id, hash: 'a'.repeat(64), size: 10, mime: 'audio/ogg' });
  const track = (key: string, asset = true): SharedSoundInfo => ({ key, frames: 48_000, gainDb: 0, ...(asset && { asset: ref(key) }) });
  const fade = { at: 0, ms: 0 };
  const EMPTY: SharedTableSound = { revision: 1, silenced: false, silenceFade: fade, music: null, outgoing: [], layers: [], outgoingLayers: [] };
  const playing = (...keys: string[]): SharedTableSound => ({ ...EMPTY, music: { tracks: keys.map((key) => track(key)), seed: 1, shuffle: false, startAt: 0, gainDb: 0, fade } });
  const ask = (state: SharedTableSound | null, extra: Partial<SoundAsk> = {}): boolean =>
    asksForSound({ audible: audibleKeys(state, 1000), putOff: new Set(), muted: false, enabled: false, lifecycle: 'needs-tap', ...extra });

  it('asks nothing of a table without sound, a silenced one, or one whose sounds players cannot fetch', () => {
    expect(ask(null)).toBe(false);
    expect(ask(EMPTY)).toBe(false);
    expect(ask({ ...EMPTY, music: { ...playing('a').music!, tracks: [] } })).toBe(false);
    expect(ask({ ...playing('a'), silenced: true })).toBe(false);
    expect(ask({ ...EMPTY, music: { ...playing('a').music!, tracks: [track('a', false)] } })).toBe(false);
    expect(ask({ ...EMPTY, music: { ...playing('a').music!, muted: true } })).toBe(false);
  });

  it('asks while something plays, and for an ambience layer too', () => {
    expect(ask(playing('a'))).toBe(true);
    expect(ask({ ...EMPTY, layers: [{ sound: track('rain'), startAt: 0, gainDb: 0, fade }] })).toBe(true);
  });

  it('after "Later" asks again only for a new sound, not for the same state told again', () => {
    const putOff = audibleKeys(playing('a'), 1000);
    expect(ask(playing('a'), { putOff })).toBe(false);
    expect(ask({ ...playing('a'), revision: 2 }, { putOff })).toBe(false);
    expect(ask(playing('a', 'b'), { putOff })).toBe(true);
  });

  it('asks nothing once sound plays, nor of a player who cut it; again where the browser stopped it', () => {
    expect(ask(playing('a'), { enabled: true, lifecycle: 'playing' })).toBe(false);
    expect(ask(playing('a'), { enabled: true, lifecycle: 'joining' })).toBe(false);
    expect(ask(playing('a'), { muted: true })).toBe(false);
    expect(ask(playing('a'), { enabled: true, lifecycle: 'needs-tap' })).toBe(true);
  });
});
