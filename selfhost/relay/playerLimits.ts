/** How fast a player's page may send, and how many acks it may give (see `table.ts`). */
export interface PlayerRateLimits {
  /** Frames a second a page may send, after a burst of `frameBurst`. */
  readonly framesPerSecond: number;
  readonly frameBurst: number;
  /**
   * Acks a second, apart from the frames above, after a burst of `ackBurst`. The GM sends at most 320
   * frames a second (`FRAMES_PER_SECOND` in the plugin's send queue), so a page never needs more than 400.
   */
  readonly acksPerSecond: number;
  readonly ackBurst: number;
}

export const DEFAULT_PLAYER_RATE_LIMITS: PlayerRateLimits = { framesPerSecond: 60, frameBurst: 120, acksPerSecond: 400, ackBurst: 800 };

/** Each limit's variable and the values it may take; anything else keeps the default, with a warning. */
const SETTINGS: Readonly<Record<keyof PlayerRateLimits, { readonly name: string; readonly min: number; readonly max: number }>> = {
  framesPerSecond: { name: 'PLAYER_FRAMES_PER_SECOND', min: 1, max: 1000 },
  frameBurst: { name: 'PLAYER_FRAME_BURST', min: 1, max: 10_000 },
  acksPerSecond: { name: 'PLAYER_ACKS_PER_SECOND', min: 1, max: 10_000 },
  ackBurst: { name: 'PLAYER_ACK_BURST', min: 1, max: 100_000 },
};

/**
 * The player limits from the relay's environment. A variable that is absent keeps its default; one that
 * is no number or lies outside its bounds keeps it too, and `warn` says so once, at start.
 */
export function readPlayerRateLimits(env: Readonly<Record<string, string | undefined>>, warn: (message: string) => void): PlayerRateLimits {
  const limits: Record<string, number> = { ...DEFAULT_PLAYER_RATE_LIMITS };
  for (const [key, { name, min, max }] of Object.entries(SETTINGS)) {
    const value = env[name];
    if (value === undefined || value.trim() === '') continue;
    const parsed = Number(value);
    if (Number.isFinite(parsed) && parsed >= min && parsed <= max) limits[key] = parsed;
    else warn(`${name} must be a number from ${min} to ${max}, got: ${value}; keeping ${limits[key]}`);
  }
  return limits as unknown as PlayerRateLimits;
}

/** One line a minute at most per seat, however often its page hits a limit. */
export const LIMIT_LOG_INTERVAL_MS = 60_000;

/**
 * Logs on the standard output (Docker's logs) that a seat's page hit a limit: the seat, the kind of
 * frame and the rate allowed. A page that keeps flooding after each reconnect gives one line a minute,
 * which counts the hits since the last one.
 */
export class LimitLog {
  private readonly seen = new Map<string, { last: number; since: number }>();

  constructor(private readonly limits: PlayerRateLimits, private readonly print: (line: string) => void = console.log, private readonly now: () => number = Date.now) {}

  hit(seat: string, kind: 'frames' | 'acks'): void {
    const now = this.now();
    const entry = this.seen.get(seat);
    if (entry !== undefined && now - entry.last < LIMIT_LOG_INTERVAL_MS) {
      entry.since += 1;
      return;
    }
    const allowed = kind === 'acks' ? `${this.limits.acksPerSecond} acks a second, bursts of ${this.limits.ackBurst}` : `${this.limits.framesPerSecond} frames a second, bursts of ${this.limits.frameBurst}`;
    const more = entry === undefined || entry.since === 0 ? '' : `; ${entry.since} more hits since the last line`;
    this.print(`${new Date(now).toISOString()} rate limit: seat ${seat} sent ${kind} faster than ${allowed}: disconnected${more}`);
    this.seen.set(seat, { last: now, since: 0 });
  }
}
