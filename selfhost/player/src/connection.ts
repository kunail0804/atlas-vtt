import type { PlayerMessage } from '../../../src/app/online/protocol/game.ts';
import { CLOSE, FINAL_CLOSE_CODES, KEEPALIVE_MS, KEEPALIVE_PING, KEEPALIVE_PONG, PROTOCOL_VERSION, parseRelayFrame } from '../../../src/app/online/protocol/relay.ts';

/** What the player typed on the join screen. */
export interface JoinRequest {
  readonly name: string;
  /** The six-digit join code, or null when the GM asks for none. */
  readonly code: string | null;
  /** The page comes back on the seat this browser keeps, without the player asking (`PlayerHello.resume`). */
  readonly resume?: true;
}

export type ConnectionEvent =
  | { readonly kind: 'connecting' }
  | { readonly kind: 'waiting' }
  | { readonly kind: 'welcome'; readonly id: string; readonly gmOnline: boolean }
  | { readonly kind: 'gm'; readonly online: boolean }
  | { readonly kind: 'game'; readonly body: unknown }
  /** The round trip of a keep-alive to the relay and back, in ms. */
  | { readonly kind: 'latency'; readonly ms: number }
  /** The relay's answer to a time exchange (`sendTime`): `t1` as sent, `t2` the table's clock. */
  | { readonly kind: 'time'; readonly t1: number; readonly t2: number }
  /** `final`: the relay closed for good (kicked, wrong code, table ended…); otherwise the page reconnects by itself. */
  | { readonly kind: 'closed'; readonly code: number; readonly final: boolean };

const MAX_BACKOFF_MS = 15_000;
/** A socket that hears nothing for this long after a keep-alive is dead, even without a close. */
const SILENCE_LIMIT_MS = KEEPALIVE_MS + 20_000;

const keyName = (table: string): string => `atlas-vtt:key:${table}`;
/** The name the seat of this table was taken under, kept beside its key. */
const seatNameKey = (table: string): string => `atlas-vtt:seat-name:${table}`;

/** Close codes after which the key this browser keeps seats nobody: it is forgotten, so a reload asks the player again. */
const SEAT_GONE: readonly number[] = [CLOSE.kicked, CLOSE.ended, CLOSE.movedAway, CLOSE.unknownKey];

/**
 * The seat this browser keeps at `table`, as the request that takes it back: the name it was
 * taken under, without a code. Null when it keeps none, so the player is asked.
 */
export function keptSeat(table: string): JoinRequest | null {
  const key = window.localStorage.getItem(keyName(table));
  const name = window.localStorage.getItem(seatNameKey(table));
  return key === null || name === null ? null : { name, code: null, resume: true };
}

/**
 * The player's socket to the table on this same origin. The key the relay gives on the first
 * welcome is kept in the browser with the seat's name, so a reload or a new tab takes the same seat
 * back without the player typing anything, the join code or the GM's answer (`keptSeat`).
 */
export class PlayerConnection {
  private readonly table: string;
  private readonly request: JoinRequest;
  private readonly listener: (event: ConnectionEvent) => void;
  private socket: WebSocket | null = null;
  /** Frames marked `ack` this socket received: the relay sends more as the page acks them. */
  private ackedReceived = 0;
  /** The relay answers time exchanges (`welcome.clock`); an older one would close the socket on one. */
  private clock = false;
  private wait: string | null = null;
  private attempts = 0;
  private stopped = false;
  private keepAlive: number | undefined;
  private silence: number | undefined;
  private retry: number | undefined;
  /** When the keep-alive awaiting its answer was sent; null while none is. */
  private pingAt: number | null = null;

  constructor(table: string, request: JoinRequest, listener: (event: ConnectionEvent) => void) {
    this.table = table;
    this.request = request;
    this.listener = listener;
  }

  start(): void {
    if (this.stopped) return;
    this.listener({ kind: 'connecting' });
    const url = `${window.location.origin.replace(/^http/, 'ws')}/api/tables/${this.table}/socket`;
    const socket = new WebSocket(url);
    this.socket = socket;
    this.ackedReceived = 0;
    socket.addEventListener('open', () => {
      socket.send(JSON.stringify({ v: PROTOCOL_VERSION, t: 'hello', role: 'player', ...this.hello() }));
      // One keep-alive at once measures the link; the rest keep it open and measure it again.
      this.ping(socket);
      this.keepAlive = window.setInterval(() => this.ping(socket), KEEPALIVE_MS);
      this.heard();
    });
    socket.addEventListener('message', (event) => {
      if (typeof event.data !== 'string') return;
      this.heard();
      this.receive(event.data);
    });
    socket.addEventListener('close', (event) => this.closed(socket, event.code));
  }

  /** Sends a game message to the GM; dropped while the socket is not open. */
  send(body: PlayerMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ v: PROTOCOL_VERSION, t: 'send', body }));
  }

  /** One time exchange with the relay; false while the socket is not open or the relay answers none. */
  sendTime(t1: number): boolean {
    if (!this.clock || this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify({ v: PROTOCOL_VERSION, t: 'time', t1 }));
    return true;
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
    this.socket?.close(1000, 'left');
  }

  private hello(): Record<string, unknown> {
    const key = window.localStorage.getItem(keyName(this.table));
    return {
      name: this.request.name,
      ...(key === null ? {} : { key }),
      ...(this.request.code === null ? {} : { code: this.request.code }),
      waits: true,
      ...(this.wait === null ? {} : { wait: this.wait }),
      acks: true,
      ...(this.request.resume === true && key !== null ? { resume: true } : {}),
    };
  }

  private ping(socket: WebSocket): void {
    if (socket.readyState !== WebSocket.OPEN) return;
    this.pingAt = performance.now();
    socket.send(KEEPALIVE_PING);
  }

  private receive(text: string): void {
    if (text === KEEPALIVE_PONG) {
      if (this.pingAt !== null) this.listener({ kind: 'latency', ms: performance.now() - this.pingAt });
      this.pingAt = null;
      return;
    }
    const frame = parseRelayFrame(text);
    if (frame === null) return;
    switch (frame.t) {
      case 'welcome':
        if (frame.role !== 'player') return;
        this.attempts = 0;
        this.wait = null;
        this.clock = frame.clock === true;
        window.localStorage.setItem(keyName(this.table), frame.key);
        window.localStorage.setItem(seatNameKey(this.table), this.request.name);
        this.listener({ kind: 'welcome', id: frame.id, gmOnline: frame.gmOnline });
        return;
      case 'waiting':
        if (frame.wait !== undefined) this.wait = frame.wait;
        this.listener({ kind: 'waiting' });
        return;
      case 'gm':
        this.listener({ kind: 'gm', online: frame.online });
        return;
      case 'time':
        this.listener({ kind: 'time', t1: frame.t1, t2: frame.t2 });
        return;
      case 'game':
        // Acked at once, before the message is handled: the relay holds the next part or asset chunk until then.
        if (frame.ack === true) this.ackFrame();
        this.listener({ kind: 'game', body: frame.body });
        return;
      default:
        return;
    }
  }

  private ackFrame(): void {
    this.ackedReceived += 1;
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ v: PROTOCOL_VERSION, t: 'ack', n: this.ackedReceived }));
  }

  private heard(): void {
    window.clearTimeout(this.silence);
    this.silence = window.setTimeout(() => this.socket?.close(), SILENCE_LIMIT_MS);
  }

  private closed(socket: WebSocket, code: number): void {
    if (socket !== this.socket) return;
    this.clearTimers();
    this.socket = null;
    this.clock = false;
    this.pingAt = null;
    const final = FINAL_CLOSE_CODES.includes(code);
    // A seat that is gone for good must not be tried again with its key.
    if (SEAT_GONE.includes(code)) {
      window.localStorage.removeItem(keyName(this.table));
      window.localStorage.removeItem(seatNameKey(this.table));
    }
    this.listener({ kind: 'closed', code, final });
    if (final || this.stopped) return;
    this.attempts += 1;
    const delay = Math.min(MAX_BACKOFF_MS, 500 * 2 ** this.attempts) * (0.5 + Math.random() / 2);
    this.retry = window.setTimeout(() => this.start(), delay);
  }

  private clearTimers(): void {
    window.clearInterval(this.keepAlive);
    window.clearTimeout(this.silence);
    window.clearTimeout(this.retry);
  }
}
