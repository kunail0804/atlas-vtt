import { isRecord, parsePlayerLinkState, type PlayerLinkState } from '../protocol/index.ts';

/**
 * How each player's link to the relay stands, as their page last told it (`link-state`, #68): what the
 * GM's panel shows beside the player, so a slow or rate-limited link is seen before anyone says it lags.
 * A player who leaves is forgotten; a page that tells nothing (an older one) has no entry.
 */
export class PlayerLinks {
  private readonly links = new Map<string, PlayerLinkState>();

  constructor(private readonly changed: () => void) {}

  /** Takes a page's `link-state`; false for any other message. */
  receive(from: string, body: unknown): boolean {
    if (!isRecord(body) || body.t !== 'link-state') return false;
    const state = parsePlayerLinkState(body);
    if (state === null) return true;
    const last = this.links.get(from);
    this.links.set(from, state);
    if (last === undefined || last.latencyMs !== state.latencyMs || last.reconnects !== state.reconnects || last.rateLimited !== state.rateLimited) this.changed();
    return true;
  }

  playerLeft(player: string): void {
    if (this.links.delete(player)) this.changed();
  }

  of(player: string): PlayerLinkState | null {
    return this.links.get(player) ?? null;
  }
}
