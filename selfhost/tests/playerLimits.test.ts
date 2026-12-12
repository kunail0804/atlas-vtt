import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLOSE } from '../../src/app/online/protocol/relay.ts';
import { DEFAULT_PLAYER_RATE_LIMITS, LIMIT_LOG_INTERVAL_MS, LimitLog, readPlayerRateLimits } from '../relay/playerLimits.ts';
import { TestGm, TestPlayer, createTable, startTestRelay, stopTestRelay, until, type TestRelay } from './helpers.ts';

describe('the player limits as the operator sets them', () => {
  it('keeps the defaults when nothing is set, without a word', () => {
    const warn = vi.fn();
    expect(readPlayerRateLimits({}, warn)).toEqual(DEFAULT_PLAYER_RATE_LIMITS);
    expect(warn).not.toHaveBeenCalled();
  });

  it('takes valid values, up to the upper bounds', () => {
    const warn = vi.fn();
    expect(readPlayerRateLimits({ PLAYER_FRAMES_PER_SECOND: '1000', PLAYER_FRAME_BURST: '10000', PLAYER_ACKS_PER_SECOND: '500', PLAYER_ACK_BURST: '100000' }, warn))
      .toEqual({ framesPerSecond: 1000, frameBurst: 10_000, acksPerSecond: 500, ackBurst: 100_000 });
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps the default for a value that is no number or lies out of bounds, and warns', () => {
    const warn = vi.fn();
    expect(readPlayerRateLimits({ PLAYER_FRAMES_PER_SECOND: '1001', PLAYER_FRAME_BURST: 'many', PLAYER_ACKS_PER_SECOND: '0', PLAYER_ACK_BURST: '-5' }, warn)).toEqual(DEFAULT_PLAYER_RATE_LIMITS);
    expect(warn).toHaveBeenCalledTimes(4);
    expect(String(warn.mock.calls[0]?.[0])).toContain('PLAYER_FRAMES_PER_SECOND');
  });

  it('logs a page that keeps hitting a limit once a minute, counting the rest', () => {
    const print = vi.fn();
    let now = 0;
    const log = new LimitLog(DEFAULT_PLAYER_RATE_LIMITS, print, () => now);
    for (let hit = 0; hit < 100; hit += 1) log.hit('seat-a', 'frames');
    log.hit('seat-b', 'acks');
    expect(print).toHaveBeenCalledTimes(2);
    now = LIMIT_LOG_INTERVAL_MS;
    log.hit('seat-a', 'frames');
    expect(print).toHaveBeenCalledTimes(3);
    expect(String(print.mock.calls[2]?.[0])).toContain('99 more hits');
    expect(String(print.mock.calls[0]?.[0])).toContain('60 frames a second');
  });
});

describe('a page that sends faster than the relay allows', () => {
  let test: TestRelay;
  const closers: (() => void)[] = [];
  afterEach(async () => {
    for (const close of closers.splice(0)) close();
    await stopTestRelay(test);
    vi.restoreAllMocks();
  });

  async function seated(frameBurst: number): Promise<{ gm: TestGm; mira: TestPlayer }> {
    test = await startTestRelay({ playerLimits: { ...DEFAULT_PLAYER_RATE_LIMITS, framesPerSecond: 1, frameBurst } });
    const created = await createTable(test.gmOrigin);
    const gm = new TestGm(test.gmOrigin, created.code, created.secret);
    gm.gateFrame = { code: null, ask: false };
    closers.push(() => gm.connection.stop());
    await until(() => gm.status === 'online', 'GM online');
    const mira = new TestPlayer(test.publicUrl, created.code, { name: 'Mira' });
    closers.push(() => mira.socket.close());
    await until(() => mira.frame('welcome') !== undefined, 'Mira seated');
    return { gm, mira };
  }

  const flood = (player: TestPlayer, frames: number): void => {
    for (let index = 0; index < frames; index += 1) player.socket.send(JSON.stringify({ v: 1, t: 'send', body: { n: index } }));
  };

  it('is cut off under a low setting, and the GM and the relay\'s log say so', async () => {
    const print = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const { gm, mira } = await seated(3);
    flood(mira, 10);
    await until(() => mira.closeCode !== null, 'Mira cut off');
    expect(mira.closeCode).toBe(CLOSE.rateLimited);
    const id = String(mira.frame('welcome')?.id);
    await until(() => gm.limited.length === 1, 'GM told');
    expect(gm.limited).toEqual([id]);
    expect(gm.messages).toHaveLength(3);
    expect(print.mock.calls.filter(([line]) => String(line).includes(`rate limit: seat ${id}`))).toHaveLength(1);
  });

  it('passes under a higher setting', async () => {
    const { gm, mira } = await seated(50);
    flood(mira, 10);
    await until(() => gm.messages.length === 10, 'every frame arrives');
    expect(mira.closeCode).toBeNull();
    expect(gm.limited).toEqual([]);
  });
});
