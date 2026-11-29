import type { LocalLevels } from '../../../src/app/sound/engine/mixerGraph.ts';

/**
 * How this device hears the table: the music, the ambience and the dice, each from 0 (silent) to 100 (as the
 * GM mixed it), and a switch that cuts all of it. Kept in this browser alone: another device of the same
 * player keeps its own.
 */
export interface SoundSettings {
  readonly music: number;
  readonly ambience: number;
  readonly dice: number;
  readonly muted: boolean;
}

export const SOUND_CHANNELS = ['music', 'ambience', 'dice'] as const;
export type SoundChannel = (typeof SOUND_CHANNELS)[number];

const KEY = 'atlas-vtt:sound';
export const DEFAULT_SOUND_SETTINGS: SoundSettings = { music: 100, ambience: 100, dice: 100, muted: false };

const volumeOr = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(100, Math.max(0, value))) : fallback);

/** Stored settings, anything unusable replaced by the default. */
export function readSoundSettings(raw: unknown): SoundSettings {
  const stored = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  return {
    music: volumeOr(stored.music, DEFAULT_SOUND_SETTINGS.music),
    ambience: volumeOr(stored.ambience, DEFAULT_SOUND_SETTINGS.ambience),
    dice: volumeOr(stored.dice, DEFAULT_SOUND_SETTINGS.dice),
    muted: stored.muted === true,
  };
}

/** A volume as a level: an audio taper (the gain is the square of the share), so the slider's middle sounds like half; 0 is off. */
export function volumeDb(volume: number): number {
  if (volume <= 0) return Number.NEGATIVE_INFINITY;
  return 40 * Math.log10(Math.min(100, volume) / 100);
}

/** The listener's levels the engine takes; the switch cuts everything at the master. */
export function localLevels(settings: SoundSettings): LocalLevels {
  return { musicDb: volumeDb(settings.music), ambienceDb: volumeDb(settings.ambience), masterDb: settings.muted ? Number.NEGATIVE_INFINITY : 0 };
}

/** The dice's own volume, 0 to 1, as the plugin's dice take it (`setDiceVolume`). */
export function diceVolume(settings: SoundSettings): number {
  return settings.muted ? 0 : settings.dice / 100;
}

/** The settings, kept in this browser, and who listens to them. */
export class SoundSettingsStore {
  private value: SoundSettings;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: Pick<Storage, 'getItem' | 'setItem'> = window.localStorage) {
    let raw: unknown;
    try {
      raw = JSON.parse(storage.getItem(KEY) ?? 'null');
    } catch {
      raw = undefined;
    }
    this.value = readSoundSettings(raw);
  }

  readonly get = (): SoundSettings => this.value;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  update(change: Partial<SoundSettings>): void {
    this.value = readSoundSettings({ ...this.value, ...change });
    try {
      this.storage.setItem(KEY, JSON.stringify(this.value));
    } catch {
      // A full or refused storage keeps the settings for this visit only.
    }
    for (const listener of [...this.listeners]) listener();
  }
}
