import { isRecord } from './shape.ts';

/** A round trip longer than this is a slow link, on the GM's side and the players' alike (an estimate of what a player feels). */
export const SLOW_LINK_MS = 600;
/** The longest round trip and reconnection count a page reports; anything above is read as that much. */
const MAX_LATENCY_MS = 600_000;
const MAX_RECONNECTS = 10_000;

/**
 * A player's page telling the GM how its link to the relay stands (#68), whenever that changes: the last
 * keep-alive round trip, how often it came back after losing the link, and whether the relay's rate limit
 * closed it in the last minute. Link data only, nothing of the game; a GM that reads none ignores it.
 */
export interface PlayerLinkState {
  readonly t: 'link-state';
  /** Null before the page measured its link. */
  readonly latencyMs: number | null;
  readonly reconnects: number;
  readonly rateLimited: boolean;
}

const count = (value: unknown, max: number): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.min(Math.round(value), max) : null);

/** A page's link state as the GM reads it, or null for anything malformed. */
export function parsePlayerLinkState(value: unknown): PlayerLinkState | null {
  if (!isRecord(value) || value.t !== 'link-state' || typeof value.rateLimited !== 'boolean') return null;
  const latencyMs = value.latencyMs === null ? null : count(value.latencyMs, MAX_LATENCY_MS);
  const reconnects = count(value.reconnects, MAX_RECONNECTS);
  if ((latencyMs === null && value.latencyMs !== null) || reconnects === null) return null;
  return { t: 'link-state', latencyMs, reconnects, rateLimited: value.rateLimited };
}

/** Whether a link state tells of a link worth the GM's eye: slow, or closed by the rate limit. */
export const linkTroubled = (state: Pick<PlayerLinkState, 'latencyMs' | 'rateLimited'>): boolean => state.rateLimited || (state.latencyMs !== null && state.latencyMs > SLOW_LINK_MS);
