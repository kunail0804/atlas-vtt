import { describe, expect, it } from 'vitest';
import { CLOSE } from '../../src/app/online/protocol/relay.ts';
import { ConnectionHealth, RECENT_CLOSE_MS, SLOW_LINK_MS } from '../player/src/connectionHealth.ts';

// How the page shows its link to the table (#68): from what the connection tells, nothing asked of the relay.
describe('the page\'s link to the table', () => {
  const clock = { now: 0 };
  const health = (): ConnectionHealth => new ConnectionHealth(() => clock.now);

  it('connects, measures its round trip, and is slow beyond a limit', () => {
    clock.now = 0;
    const link = health();
    link.hear({ kind: 'connecting' });
    expect(link.view()).toMatchObject({ state: 'connecting', latencyMs: null, reconnects: 0 });
    link.hear({ kind: 'welcome', id: 'p', gmOnline: true });
    expect(link.view()).toMatchObject({ state: 'connected', latencyMs: null });
    link.hear({ kind: 'latency', ms: 42.4 });
    expect(link.view()).toMatchObject({ state: 'connected', latencyMs: 42 });
    link.hear({ kind: 'latency', ms: SLOW_LINK_MS + 1 });
    expect(link.view().state).toBe('degraded');
    expect(link.hear({ kind: 'gm', online: true })).toBe(false);
  });

  it('counts the times it came back, and shows the last close a while, the rate limit by name', () => {
    clock.now = 0;
    const link = health();
    link.hear({ kind: 'welcome', id: 'p', gmOnline: true });
    link.hear({ kind: 'closed', code: CLOSE.rateLimited, final: false });
    expect(link.view()).toMatchObject({ state: 'reconnecting', lastClose: CLOSE.rateLimited, rateLimited: true });
    link.hear({ kind: 'connecting' });
    link.hear({ kind: 'welcome', id: 'p', gmOnline: true });
    expect(link.view()).toMatchObject({ state: 'degraded', reconnects: 1, rateLimited: true });
    clock.now = RECENT_CLOSE_MS + 1;
    expect(link.view()).toMatchObject({ state: 'connected', reconnects: 1, lastClose: null, rateLimited: false });
  });

  it('is closed for good after a final close, and a new seat starts its count anew', () => {
    clock.now = 0;
    const link = health();
    link.hear({ kind: 'welcome', id: 'p', gmOnline: true });
    link.hear({ kind: 'closed', code: CLOSE.kicked, final: true });
    expect(link.view()).toMatchObject({ state: 'closed', lastClose: CLOSE.kicked });
    link.hear({ kind: 'connecting' });
    expect(link.view().state).toBe('connecting');
    link.hear({ kind: 'welcome', id: 'p', gmOnline: true });
    expect(link.view().reconnects).toBe(0);
  });

  it('tells the GM its link once each time it reads otherwise, and nothing while it is down', () => {
    clock.now = 0;
    const link = health();
    expect(link.toTell()).toBeNull();
    link.hear({ kind: 'welcome', id: 'p', gmOnline: true });
    link.hear({ kind: 'latency', ms: 30 });
    expect(link.toTell()).toEqual({ t: 'link-state', latencyMs: 30, reconnects: 0, rateLimited: false });
    expect(link.toTell()).toBeNull();
    link.hear({ kind: 'closed', code: CLOSE.rateLimited, final: false });
    expect(link.toTell()).toBeNull();
    link.hear({ kind: 'welcome', id: 'p', gmOnline: true });
    link.hear({ kind: 'latency', ms: 30 });
    expect(link.toTell()).toEqual({ t: 'link-state', latencyMs: 30, reconnects: 1, rateLimited: true });
  });
});
