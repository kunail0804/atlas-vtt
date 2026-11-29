import { MAX_SOUND_WAITING, type PlayerSoundState, type SharedSoundLifecycle } from '../../../src/app/online/protocol/sound.ts';

/** Where the page's sound stands, as it tells the GM. */
export interface SoundStanding {
  /** The player cut the sound on this device. */
  readonly muted: boolean;
  /** The player let sound play in this visit (the browser asks a gesture for it). */
  readonly enabled: boolean;
  /** What the output's watchdog says, once enabled. */
  readonly lifecycle: SharedSoundLifecycle;
  /** Keys of the sounds the page still waits for. */
  readonly waiting: readonly string[];
}

/**
 * What the GM's line of players is told: cut means off; not yet let play means a tap is needed, which is what
 * the player must do to hear; otherwise the output's own lifecycle, with the sounds it waits for.
 */
export function soundReport(standing: SoundStanding): PlayerSoundState {
  if (standing.muted) return { t: 'sound-state', state: 'off', waiting: [] };
  if (!standing.enabled) return { t: 'sound-state', state: 'needs-tap', waiting: [] };
  return { t: 'sound-state', state: standing.lifecycle, waiting: [...new Set(standing.waiting)].slice(0, MAX_SOUND_WAITING) };
}

export const sameReport = (a: PlayerSoundState | null, b: PlayerSoundState): boolean => a !== null && a.state === b.state && a.waiting.join() === b.waiting.join();
