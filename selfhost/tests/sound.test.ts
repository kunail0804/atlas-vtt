import { describe, expect, it } from 'vitest';
import { DEFAULT_SOUND_SETTINGS, SoundSettingsStore, diceVolume, localLevels, readSoundSettings, volumeDb } from '../player/src/soundSettings.ts';
import { sameReport, soundReport } from '../player/src/soundReport.ts';
import { MAX_SOUND_WAITING, parsePlayerSoundState } from '../../src/app/online/protocol/sound.ts';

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
