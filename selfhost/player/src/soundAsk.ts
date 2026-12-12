import type { SharedSoundLifecycle, SharedTableSound } from '../../../src/app/online/protocol/sound.ts';
import { isUnderWay } from '../../../src/app/soundDirector/tableSound.ts';

/**
 * The sounds a player could hear of the table's sound at `now`, by key: music tracks and ambience
 * layers that play and are not muted, and those still fading out, each only where it is stored for
 * players. None while the table is silenced: an empty or silent table asks the player nothing.
 */
export function audibleKeys(state: SharedTableSound | null, now: number): ReadonlySet<string> {
  if (state === null || state.silenced) return new Set();
  const music = state.music !== null && state.music.muted !== true ? state.music.tracks : [];
  const layers = state.layers.filter((play) => play.muted !== true).map((play) => play.sound);
  const outgoing = state.outgoing.filter((play) => play.muted !== true && isUnderWay(play.fade, now)).flatMap((play) => play.tracks);
  const outgoingLayers = state.outgoingLayers.filter((play) => play.muted !== true && isUnderWay(play.fade, now)).map((play) => play.sound);
  return new Set([...music, ...layers, ...outgoing, ...outgoingLayers].filter((sound) => sound.asset !== undefined).map((sound) => sound.key));
}

/** What decides whether the page asks the player to let sound play. */
export interface SoundAsk {
  /** What the player could hear now (`audibleKeys`); empty while the table's clock is not known yet. */
  readonly audible: ReadonlySet<string>;
  /** The sounds the player put the question off for ("Later"). */
  readonly putOff: ReadonlySet<string>;
  readonly muted: boolean;
  /** Whether the player let sound play in this page. */
  readonly enabled: boolean;
  readonly lifecycle: SharedSoundLifecycle;
}

/**
 * Whether the page asks: something sounds that the player has not put the question off for (so the
 * same state told again asks nothing, a new sound asks again), the player did not cut sound, and the
 * browser does not play it (not let yet, or it stopped and wants a tap).
 */
export function asksForSound({ audible, putOff, muted, enabled, lifecycle }: SoundAsk): boolean {
  if (muted || (enabled && lifecycle !== 'needs-tap')) return false;
  for (const key of audible) if (!putOff.has(key)) return true;
  return false;
}
