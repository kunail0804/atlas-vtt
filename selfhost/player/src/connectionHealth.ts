import { SLOW_LINK_MS, type PlayerLinkState } from '../../../src/app/online/protocol/linkState.ts';
import { CLOSE } from '../../../src/app/online/protocol/relay.ts';
import type { ConnectionEvent } from './connection.ts';

/** How the page's link to the table stands, as the player is shown it. */
export type HealthState = 'connecting' | 'connected' | 'degraded' | 'reconnecting' | 'closed';

export { SLOW_LINK_MS };
/** A close this recent still marks the link as unsteady, though it is back. */
export const RECENT_CLOSE_MS = 60_000;

export interface HealthView {
  readonly state: HealthState;
  /** The last round trip to the relay, in ms; null before one was measured on this link. */
  readonly latencyMs: number | null;
  /** How many times the page came back after losing the link. */
  readonly reconnects: number;
  /** The relay's code for the last close, while it is recent or the link is down; null for none. */
  readonly lastClose: number | null;
  /** Whether that close was the relay's rate limit (too many messages at once). */
  readonly rateLimited: boolean;
}

/**
 * The page's link to the table, from what the connection already tells (connecting, welcome, close)
 * and the keep-alive's round trip: nothing more is asked of the relay, and nothing is sent elsewhere.
 */
export class ConnectionHealth {
  private connected = false;
  private welcomedOnce = false;
  private ended = false;
  private reconnects = 0;
  private latency: number | null = null;
  private close: { readonly code: number; readonly at: number } | null = null;
  /** What the GM was last told, as sent; every new link tells it anew. */
  private told: string | null = null;

  constructor(private readonly now: () => number = Date.now) {}

  /** Takes what the connection tells; true where it changes how the link stands. */
  hear(event: ConnectionEvent): boolean {
    switch (event.kind) {
      case 'connecting': this.connecting(); return true;
      case 'welcome': this.welcomed(); return true;
      case 'closed': this.closed(event.code, event.final); return true;
      case 'latency': this.roundTrip(event.ms); return true;
      default: return false;
    }
  }

  connecting(): void {
    this.connected = false;
    this.ended = false;
  }

  welcomed(): void {
    if (this.welcomedOnce && !this.connected) this.reconnects += 1;
    this.welcomedOnce = true;
    this.connected = true;
    this.latency = null;
    this.told = null;
  }

  /** The link closed; `final`: the page does not come back by itself (kicked, wrong code, table ended…). */
  closed(code: number, final: boolean): void {
    this.connected = false;
    this.ended = final;
    this.close = { code, at: this.now() };
    if (final) this.welcomedOnce = false;
  }

  roundTrip(ms: number): void {
    if (Number.isFinite(ms) && ms >= 0) this.latency = Math.round(ms);
  }

  /**
   * What the GM is to be told of this link (`link-state`), once each time it reads otherwise; null while
   * the link is down (nothing would reach the GM) or nothing changed since it was last told.
   */
  toTell(): PlayerLinkState | null {
    if (!this.connected) return null;
    const { latencyMs, reconnects, rateLimited } = this.view();
    const told: PlayerLinkState = { t: 'link-state', latencyMs, reconnects, rateLimited };
    const key = JSON.stringify(told);
    if (key === this.told) return null;
    this.told = key;
    return told;
  }

  view(): HealthView {
    const recent = this.close !== null && (!this.connected || this.now() - this.close.at < RECENT_CLOSE_MS);
    const lastClose = recent ? this.close!.code : null;
    const state: HealthState = this.ended ? 'closed'
      : !this.connected ? (this.welcomedOnce ? 'reconnecting' : 'connecting')
      : lastClose !== null || (this.latency !== null && this.latency > SLOW_LINK_MS) ? 'degraded' : 'connected';
    return { state, latencyMs: this.connected ? this.latency : null, reconnects: this.reconnects, lastClose, rateLimited: lastClose === CLOSE.rateLimited };
  }
}
