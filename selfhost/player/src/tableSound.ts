import type { AssetRef } from '../../../src/app/online/protocol/asset.ts';
import type { GmMessage } from '../../../src/app/online/protocol/game.ts';
import type { PlayerSoundState, SharedSoundInfo, SharedSoundLifecycle, SharedTableSound } from '../../../src/app/online/protocol/sound.ts';
import { SOUND_CONTEXT_OPTIONS } from '../../../src/app/sound/engine/soundMath.ts';
import { JOIN_SAMPLES, TableClockSync } from '../../../src/app/sound/engine/tableClockSync.ts';
import type { SoundBytes } from '../../../src/app/sound/soundTypes.ts';
import { SoundOutput, type OutputContext } from '../../../src/app/soundDirector/soundOutput.ts';
import { isPlaying } from '../../../src/app/soundDirector/tableSound.ts';
import type { AssetLoader } from './assets.ts';
import { asksForSound, audibleKeys } from './soundAsk.ts';
import { sameReport, soundReport } from './soundReport.ts';
import { localLevels, type SoundSettingsStore } from './soundSettings.ts';

/** As the GM's own output: a tick four times a second, and the watchdog's look every fourth. */
const PULSE_MS = 250;
const WATCH_EVERY_PULSES = 4;
/** Decoded short sounds kept for later: a phone keeps fewer (an estimate of what a phone's tab holds without trouble). */
const PHONE_SPARE_BYTES = 32 * 1024 * 1024;

export interface PlayerSoundPorts {
  readonly settings: SoundSettingsStore;
  readonly assets: AssetLoader;
  /** One time exchange with the relay; false while nothing can carry it. */
  sendTime(t1: number): boolean;
  /** Tells the GM how sound stands on this page. */
  report(state: PlayerSoundState): void;
  /** Whether the page should ask the player to let sound play now. */
  onPrompt(show: boolean): void;
  /** The output's lifecycle and whether the player let sound play, for the sound menu. */
  onChange(): void;
}

/** A sound's bytes as the engine reads them, from a checked Blob: read in ranges, never held whole in the JS heap. */
function blobBytes(blob: Blob): SoundBytes {
  return {
    byteLength: blob.size,
    read: async (start, end) => new Uint8Array(await blob.slice(start, end).arrayBuffer()),
  };
}

function refsOf(state: SharedTableSound): Map<string, AssetRef> {
  const sounds: SharedSoundInfo[] = [
    ...(state.music?.tracks ?? []), ...state.outgoing.flatMap((play) => play.tracks), ...state.layers.map((play) => play.sound), ...state.outgoingLayers.map((play) => play.sound),
  ];
  return new Map(sounds.flatMap((sound) => (sound.asset ? [[sound.key, sound.asset] as const] : [])));
}

/**
 * The table's sound on the player's page, on the GM's own engine: the state the GM sends, whole, on the
 * table's clock (measured against the relay), so a page that comes in the middle of a track hears it where
 * the table is. Nothing plays until the player lets it in a gesture; the levels and the switch are the
 * device's own (`SoundSettingsStore`). The GM is told how sound stands here (`sound-state`).
 */
export class PlayerSound {
  private readonly clock: TableClockSync;
  private readonly output: SoundOutput;
  private state: SharedTableSound | null = null;
  private stateRefs = new Map<string, AssetRef>();
  private preparedRefs = new Map<string, AssetRef>();
  private enabledNow = false;
  private lifecycle: SharedSoundLifecycle = 'off';
  /** The sounds the player put the question off for: it comes back only with another. */
  private putOff: ReadonlySet<string> = new Set();
  private prompting = false;
  private lastReport: PlayerSoundState | null = null;
  private timer: number | null = null;
  private pulses = 0;
  private unwatchVisibility: (() => void) | null = null;

  constructor(private readonly ports: PlayerSoundPorts) {
    this.clock = new TableClockSync({
      local: () => Date.now(),
      send: (t1) => ports.sendTime(t1),
      setTimer: (run, ms) => window.setTimeout(run, ms),
      clearTimer: (timer) => window.clearTimeout(timer),
    });
    const phone = window.matchMedia('(pointer: coarse)').matches;
    this.output = new SoundOutput({
      createContext: () => new AudioContext({ ...SOUND_CONTEXT_OPTIONS, latencyHint: 'playback' }) as OutputContext,
      tableNow: () => this.clock.now(),
      resolve: (key) => this.bytesOf(key),
      levels: () => localLevels(ports.settings.get()),
      onSoundError: () => undefined,
      onLifecycle: (state) => {
        this.lifecycle = state;
        this.changed();
      },
      wait: (ms) => new Promise((resolve) => window.setTimeout(resolve, ms)),
      ...(phone && { spareDecodedBytes: PHONE_SPARE_BYTES }),
    });
    ports.settings.subscribe(() => this.settingsChanged());
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') this.clock.measure(JOIN_SAMPLES);
    });
  }

  get enabled(): boolean {
    return this.enabledNow;
  }

  get standing(): SharedSoundLifecycle {
    return this.lastReport?.state ?? 'off';
  }

  /** Takes the GM's sound messages; false for any other. */
  receive(message: GmMessage): boolean {
    if (message.t === 'sound-prepare') {
      this.preparedRefs = new Map(message.assets.map((ref) => [ref.id, ref]));
      // Fetched ahead into the browser's cache while sound plays here; nothing is decoded.
      if (this.output.isOpen) for (const ref of message.assets) void this.ports.assets.sound(ref).catch(() => undefined);
      return true;
    }
    if (message.t !== 'sound') return false;
    this.state = message.state;
    this.stateRefs = refsOf(message.state);
    // A sound put off that the table stopped is forgotten: started again, it is a new sound, and asks again.
    const audible = this.audible();
    this.putOff = new Set([...this.putOff].filter((key) => audible.has(key)));
    this.follow();
    return true;
  }

  /** The relay welcomed this page: the clock is measured anew, and the GM told how sound stands here. */
  linked(): void {
    this.clock.measure(JOIN_SAMPLES);
    this.lastReport = null;
    this.changed();
  }

  linkLost(): void {
    this.clock.linkLost();
  }

  heardTime(t1: number, t2: number): void {
    const known = this.clock.known;
    this.clock.heard(t1, t2);
    // Until the first answer the page's own clock stands for the table's: nothing plays on it.
    if (!known && this.clock.known) this.follow();
  }

  /** In the player's gesture: what lets the browser play. Unmutes too, since the player asked to hear. */
  enable(): void {
    this.enabledNow = true;
    this.putOff = new Set();
    if (this.ports.settings.get().muted) this.ports.settings.update({ muted: false });
    else this.open();
    this.changed();
  }

  /** The player put the question off: it comes back with the next sound the table starts, not with the same state told again. */
  dismiss(): void {
    this.putOff = new Set([...this.putOff, ...this.audible()]);
    this.changed();
  }

  /** What the player could hear now; nothing before the table's clock is known. */
  private audible(): ReadonlySet<string> {
    return this.clock.known ? audibleKeys(this.state, this.clock.now()) : new Set();
  }

  private open(): void {
    this.output.unlock();
    this.unwatchVisibility ??= this.output.watchVisibility();
    this.follow();
    this.timer ??= window.setInterval(() => this.pulse(), PULSE_MS);
  }

  private close(): void {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    this.unwatchVisibility?.();
    this.unwatchVisibility = null;
    this.output.close();
    this.lifecycle = 'off';
  }

  private settingsChanged(): void {
    const settings = this.ports.settings.get();
    if (settings.muted) {
      if (this.output.isOpen) this.close();
    } else if (this.enabledNow && !this.output.isOpen) {
      // The switch is pressed in a gesture, which is what lets the output start again.
      this.open();
    }
    this.output.setLevels(localLevels(settings));
    this.changed();
  }

  private follow(): void {
    const playing = this.state !== null && isPlaying(this.state, this.clock.now());
    this.clock.setPlaying(playing);
    this.output.setState(this.state !== null && this.clock.known ? this.state : null);
    this.changed();
  }

  private pulse(): void {
    this.output.tick();
    this.pulses += 1;
    if (this.pulses % WATCH_EVERY_PULSES !== 0) return;
    void this.output.check();
    if (this.state !== null) this.clock.setPlaying(isPlaying(this.state, this.clock.now()));
    this.changed();
  }

  private bytesOf(key: string): Promise<SoundBytes> {
    const ref = this.stateRefs.get(key) ?? this.preparedRefs.get(key);
    // No reference yet (the GM's copy is still being made): the voice waits, and asks again in a few seconds.
    if (ref === undefined) return Promise.reject(new Error('This sound is not stored for players yet.'));
    return this.ports.assets.sound(ref).then(blobBytes);
  }

  /** Tells the GM and the page what changed, each only when it did. */
  private changed(): void {
    const settings = this.ports.settings.get();
    const report = soundReport({ muted: settings.muted, enabled: this.enabledNow, lifecycle: this.lifecycle, waiting: this.output.waitingKeys() });
    if (!sameReport(this.lastReport, report)) {
      this.lastReport = report;
      this.ports.report(report);
    }
    const prompt = asksForSound({ audible: this.audible(), putOff: this.putOff, muted: settings.muted, enabled: this.enabledNow, lifecycle: this.lifecycle });
    if (prompt !== this.prompting) {
      this.prompting = prompt;
      this.ports.onPrompt(prompt);
    }
    this.ports.onChange();
  }
}
