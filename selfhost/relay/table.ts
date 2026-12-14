import type { WebSocket } from 'ws';
import {
  ALL_PLAYERS, CLOSE, PROTOCOL_VERSION, isOtherVersion, parseClientFrame, samePlayerName, type PlayerHello, type PlayerInfo, type SendLane,
} from '../../src/app/online/protocol/relay.ts';
import type { CampaignSeat } from '../../src/app/online/protocol/seat.ts';
import { closeSocket, sendFrame, sendText } from './frames.ts';
import { JoinGate } from './gate.ts';
import { hashOf, matchesHash, newPlayerId, newSecret } from './ids.ts';
import type { TableAction } from './eventLog.ts';
import type { Link } from './link.ts';
import { PlayerOutbox } from './outbox.ts';
import { RateLimit } from './rateLimit.ts';
import type { SavedTable } from './tableStore.ts';

/** A player's page may send this many frames a second, after a burst of `PLAYER_BURST`. */
const PLAYER_FRAMES_PER_SECOND = 60;
const PLAYER_BURST = 120;
/**
 * A page acks every paced and bulk frame it receives, apart from the limit above. The GM sends at most 320
 * frames a second (`FRAMES_PER_SECOND` in the plugin's send queue), so a page never needs more.
 */
const ACKS_PER_SECOND = 400;
const ACK_BURST = 800;

interface Seat {
  readonly id: string;
  name: string;
  /** Changed in place when the seat takes a new key: the handlers of its pages hold this very seat. */
  keyHash: string;
  link: Link | null;
}

/** What a table needs of the relay around it. */
export interface TablePorts {
  /** The table's saved state changed. */
  changed(): void;
  /** The table is over: the relay forgets it. */
  ended(table: Table): void;
  /** Something the GM did that the relay's journal keeps (`EventLog`). */
  audit(action: TableAction): void;
}

/**
 * One table: the GM's socket, the seated players and the join gate. The relay carries game messages
 * without reading them: a GM's `send` goes to one player or all, a player's goes to the GM with the
 * sender's id stamped by the relay.
 */
export class Table {
  readonly code: string;
  private readonly secretHash: string;
  private readonly maxPlayers: number;
  private readonly seats = new Map<string, Seat>();
  /**
   * The players of the GM's campaign, each with a code of their own (`players`): one who comes with
   * their code passes the gate, and takes their seat from a new device once the GM admits them. The GM
   * sends it after every welcome, so it is not saved.
   */
  private campaign: readonly CampaignSeat[] = [];
  private gm: Link | null = null;
  /** Waiting newcomers keep their link and whether their page acks, so an admitted one is seated on it. */
  private readonly linksByKnockSocket = new WeakMap<WebSocket, { readonly link: Link; readonly acks: boolean }>();
  /** What goes to each seated player's link; a newer link of the same seat gets a new one. */
  private readonly outboxes = new WeakMap<Link, PlayerOutbox>();
  private readonly gate: JoinGate;
  private readonly ports: TablePorts;

  constructor(saved: SavedTable, ports: TablePorts) {
    this.code = saved.code;
    this.secretHash = saved.secretHash;
    this.maxPlayers = saved.maxPlayers;
    this.ports = ports;
    for (const player of saved.players) this.seats.set(player.id, { id: player.id, name: player.name, keyHash: player.keyHash, link: null });
    this.gate = new JoinGate(saved.gate, {
      toGm: (frame) => this.toGm(frame),
      changed: () => ports.changed(),
      seatConnected: (seat) => (this.seats.get(seat)?.link ?? null) !== null,
    });
  }

  saved(): SavedTable {
    const players = [...this.seats.values()].map((seat) => ({ id: seat.id, name: seat.name, keyHash: seat.keyHash }));
    return { code: this.code, secretHash: this.secretHash, maxPlayers: this.maxPlayers, gate: this.gate.saved(), players };
  }

  // ---- The GM ----

  /** A GM's hello with the table's secret. A second GM socket replaces the first. */
  attachGm(link: Link, secret: string): void {
    if (!matchesHash(secret, this.secretHash)) {
      closeSocket(link.socket, CLOSE.badSecret, 'bad secret');
      return;
    }
    const previous = this.gm;
    this.gm = link;
    if (previous !== null) closeSocket(previous.socket, CLOSE.replaced, 'replaced');
    link.onText((text) => this.fromGm(link, text));
    link.socket.on('close', () => {
      if (this.gm !== link) return;
      this.gm = null;
      this.toPlayers({ t: 'gm', online: false });
    });
    const waiting = this.gate.waiting();
    // `batch`: the GM may send the messages of one moment in one `sends` frame.
    sendFrame(link.socket, { t: 'welcome', role: 'gm', players: this.connectedPlayers(), ...(waiting.length === 0 ? {} : { waiting }), batch: true, clock: true });
    if (previous === null) this.toPlayers({ t: 'gm', online: true });
  }

  private fromGm(link: Link, text: string): void {
    if (isOtherVersion(text)) return closeSocket(link.socket, CLOSE.version, 'protocol version');
    const frame = parseClientFrame(text);
    if (frame === null || frame.t === 'hello') return closeSocket(link.socket, CLOSE.protocol, 'malformed frame');
    switch (frame.t) {
      case 'send':
        this.route(frame.to ?? ALL_PLAYERS, frame.body, frame.lane ?? null);
        return;
      case 'sends':
        for (const send of frame.sends) this.route(send.to, send.body, send.lane ?? null);
        return;
      case 'players':
        this.campaign = frame.players;
        return;
      case 'ack':
        return closeSocket(link.socket, CLOSE.protocol, 'malformed frame');
      case 'kick':
        this.kick(frame.id);
        return;
      case 'gate': {
        const changed = this.gate.set(frame.code, frame.ask);
        if (changed !== null) this.ports.audit({ action: 'gate', codeChanged: changed.codeChanged, requireCode: frame.code !== null, ask: frame.ask });
        return;
      }
      case 'admit':
      case 'decline': {
        const knock = this.gate.waiting().find((waiting) => waiting.id === frame.id);
        if (knock !== undefined) this.ports.audit({ action: frame.t, player: { id: knock.id, name: knock.name } });
        const admitted = this.gate.answer(frame.id, frame.t === 'admit');
        if (admitted !== null) this.seatAdmitted(admitted.socket, admitted.id, admitted.name, admitted.seat);
        return;
      }
      case 'time':
        answerTime(link.socket, frame.t1);
        return;
      case 'end':
        this.end(CLOSE.ended);
        return;
      default: {
        const unknown: never = frame;
        return unknown;
      }
    }
  }

  private route(to: string, body: unknown, lane: SendLane | null): void {
    // Serialised once, then sent as text to every reader: a scene goes to all players at once. A page
    // from before acks reads past `ack`.
    const acked = lane === 'paced' || lane === 'bulk';
    const text = JSON.stringify({ v: PROTOCOL_VERSION, t: 'game', body, ...(acked ? { ack: true } : {}) });
    const seats = to === ALL_PLAYERS ? [...this.seats.values()] : [this.seats.get(to)];
    for (const seat of seats) {
      const outbox = seat?.link ? this.outboxes.get(seat.link) : undefined;
      if (outbox === undefined) continue;
      if (lane === 'live') outbox.sendLive(text);
      else if (lane === 'bulk') outbox.sendBulk(text);
      else outbox.sendOrdered(text, lane === 'paced');
    }
  }

  private kick(id: string): void {
    const seat = this.seats.get(id);
    if (seat === undefined) return;
    this.ports.audit({ action: 'kick', player: { id, name: seat.name } });
    this.seats.delete(id);
    this.ports.changed();
    if (seat.link === null) return;
    const socket = seat.link.socket;
    seat.link = null;
    this.toGm({ t: 'player-left', id });
    closeSocket(socket, CLOSE.kicked, 'kicked');
  }

  /** Ends the table for everyone: `ended` when the GM ends it, `superseded` when a newer table replaces it. */
  end(gmCode: number): void {
    this.ports.audit({ action: 'end', reason: gmCode === CLOSE.ended ? 'ended' : 'superseded' });
    for (const seat of this.seats.values()) {
      if (seat.link !== null) closeSocket(seat.link.socket, CLOSE.ended, 'table ended');
      seat.link = null;
    }
    this.gate.closeAll(CLOSE.ended);
    if (this.gm !== null) closeSocket(this.gm.socket, gmCode, 'table ended');
    this.gm = null;
    this.ports.ended(this);
  }

  // ---- Players ----

  /** A player's hello on the public side. */
  attachPlayer(link: Link, hello: PlayerHello): void {
    if (hello.key !== undefined) {
      const seat = this.seatWithKey(hello.key);
      if (seat !== null) return this.seat(link, seat, hello.key, hello.name, hello.acks === true);
    }
    // A page that came back by itself on its kept key asks for that seat alone: the player decides what to do next.
    if (hello.resume === true) return closeSocket(link.socket, CLOSE.unknownKey, 'unknown key');
    if (hello.wait !== undefined && this.gate.resume(link.socket, hello.wait)) {
      link.onText(() => closeSocket(link.socket, CLOSE.protocol, 'waiting'));
      // The knock now holds this socket: an admission seats the newcomer on its link.
      this.linksByKnockSocket.set(link.socket, { link, acks: hello.acks === true });
      return;
    }
    // A player of the campaign with their own code passes the gate, whatever it says. A seat this table never
    // gave a key (a player the GM added, on their first visit) is theirs at once; a seat that has a key moves
    // to this page only once the GM admits it, since the page on that key (another browser) loses it.
    const own = hello.code === undefined ? undefined : this.campaign.find((player) => player.code === hello.code);
    if (own !== undefined) {
      if (!this.seats.has(own.id)) return this.seatCampaignPlayer(link, own, hello.acks === true);
      return this.knock(link, hello, own.id);
    }
    // A newcomer under the name of a player of the campaign, without that player's key or code (a cleared
    // browser, another device), asks for that player's seat: past the gate like any newcomer, then always
    // the GM's answer, whatever the gate says, since an admission moves the seat away from the key it had.
    const claimed = this.campaign.find((player) => samePlayerName(player.name, hello.name));
    const check = this.gate.check(hello.code);
    if (check === 'paused') return closeSocket(link.socket, CLOSE.paused, 'joins paused');
    if (check === 'wrong') return closeSocket(link.socket, CLOSE.wrongCode, 'wrong code');
    if (claimed !== undefined || this.gate.asksTheGm()) return this.knock(link, hello, claimed?.id ?? null);
    this.seatNewcomer(link, newPlayerId(), hello.name, hello.acks === true);
  }

  /** Holds a page at the gate until the GM answers. `seat`: the campaign player whose seat it asks for, or null. */
  private knock(link: Link, hello: PlayerHello, seat: string | null): void {
    // A waiting newcomer only sends keep-alives until the GM answers.
    link.onText(() => closeSocket(link.socket, CLOSE.protocol, 'waiting'));
    this.gate.knock(link.socket, hello.name, seat, hello.waits === true, link.source);
    this.linksByKnockSocket.set(link.socket, { link, acks: hello.acks === true });
  }

  /**
   * Seats a player of the campaign under the id the GM knows them by, with a new key for this device:
   * the seat keeps its id (the campaign's name, characters and tokens follow it), the key it had
   * seats nobody any more, and a page still on the seat is closed as `movedAway`.
   */
  private seatCampaignPlayer(link: Link, player: CampaignSeat, acks: boolean): void {
    const known = this.seats.get(player.id);
    if (known === undefined) return this.seatNewcomer(link, player.id, player.name, acks);
    const key = newSecret();
    known.keyHash = hashOf(key);
    this.ports.changed();
    this.seat(link, known, key, player.name, acks, CLOSE.movedAway);
  }

  /** `seat`: the campaign player whose seat the newcomer asked for; one the campaign no longer has leaves them a newcomer. */
  private seatAdmitted(socket: WebSocket, id: string, name: string, seat: string | null): void {
    const knock = this.linksByKnockSocket.get(socket);
    if (knock === undefined) return;
    const claimed = seat === null ? undefined : this.campaign.find((player) => player.id === seat);
    // A seat taken back from a page still on it frees as many places as it takes.
    const seated = claimed === undefined ? undefined : this.seats.get(claimed.id);
    const takesAPlace = seated === undefined || seated.link === null;
    if (takesAPlace && this.connectedCount() >= this.maxPlayers) {
      this.toGm({ t: 'knock-gone', id, full: true });
      closeSocket(socket, CLOSE.full, 'table full');
      return;
    }
    this.toGm({ t: 'knock-gone', id });
    if (claimed !== undefined) return this.seatCampaignPlayer(knock.link, claimed, knock.acks);
    this.seatNewcomer(knock.link, id, name, knock.acks);
  }

  private seatNewcomer(link: Link, id: string, name: string, acks: boolean): void {
    if (this.connectedCount() >= this.maxPlayers) return closeSocket(link.socket, CLOSE.full, 'table full');
    const key = newSecret();
    const seat: Seat = { id, name, keyHash: hashOf(key), link: null };
    this.seats.set(id, seat);
    this.ports.changed();
    this.seat(link, seat, key, name, acks);
  }

  /** `closesPrevious`: how a page still on the seat is told: `replaced` for one on the same key, `movedAway` once the key moved. */
  private seat(link: Link, seat: Seat, key: string, name: string, acks: boolean, closesPrevious: number = CLOSE.replaced): void {
    if (seat.link === null && this.connectedCount() >= this.maxPlayers) return closeSocket(link.socket, CLOSE.full, 'table full');
    const previous = seat.link;
    seat.link = link;
    if (seat.name !== name) {
      seat.name = name;
      this.ports.changed();
    }
    if (previous !== null) closeSocket(previous.socket, closesPrevious, closesPrevious === CLOSE.movedAway ? 'moved away' : 'replaced');
    const outbox = new PlayerOutbox({ send: (text) => sendText(link.socket, text) }, acks);
    this.outboxes.set(link, outbox);
    const limits = { frames: new RateLimit(PLAYER_FRAMES_PER_SECOND, PLAYER_BURST), acks: new RateLimit(ACKS_PER_SECOND, ACK_BURST) };
    link.onText((text) => this.fromPlayer(seat, link, limits, text));
    link.socket.on('close', () => {
      outbox.close();
      if (seat.link !== link) return;
      seat.link = null;
      this.toGm({ t: 'player-left', id: seat.id });
    });
    sendFrame(link.socket, { t: 'welcome', role: 'player', id: seat.id, key, gmOnline: this.gm !== null, clock: true });
    this.toGm({ t: 'player-joined', id: seat.id, name: seat.name });
  }

  private fromPlayer(seat: Seat, link: Link, limits: { readonly frames: RateLimit; readonly acks: RateLimit }, text: string): void {
    // A player's frame is at most 4 KiB (`MAX_PLAYER_FRAME`), so reading it before the limit costs little.
    const frame = parseClientFrame(text);
    const limit = frame?.t === 'ack' ? limits.acks : limits.frames;
    if (!limit.take()) return closeSocket(link.socket, CLOSE.rateLimited, 'too many frames');
    if (isOtherVersion(text)) return closeSocket(link.socket, CLOSE.version, 'protocol version');
    if (frame?.t === 'ack') return this.outboxes.get(link)?.ack(frame.n);
    if (frame?.t === 'time') return answerTime(link.socket, frame.t1);
    // Otherwise a player only ever sends game messages, and they always go to the GM.
    if (frame === null || frame.t !== 'send' || frame.to !== undefined) return closeSocket(link.socket, CLOSE.protocol, 'malformed frame');
    this.toGm({ t: 'game', from: seat.id, body: frame.body });
  }

  private seatWithKey(key: string): Seat | null {
    for (const seat of this.seats.values()) if (matchesHash(key, seat.keyHash)) return seat;
    return null;
  }

  // ---- Shared ----

  /** Open sockets at this table: the GM, seated players and waiting newcomers. */
  socketCount(): number {
    return (this.gm === null ? 0 : 1) + this.connectedCount() + this.gate.socketCount();
  }

  private connectedCount(): number {
    let count = 0;
    for (const seat of this.seats.values()) if (seat.link !== null) count += 1;
    return count;
  }

  private connectedPlayers(): PlayerInfo[] {
    const players: PlayerInfo[] = [];
    for (const seat of this.seats.values()) if (seat.link !== null) players.push({ id: seat.id, name: seat.name });
    return players;
  }

  private toGm(frame: Readonly<Record<string, unknown>>): void {
    if (this.gm !== null) sendFrame(this.gm.socket, frame);
  }

  private toPlayers(frame: Readonly<Record<string, unknown>>): void {
    for (const seat of this.seats.values()) if (seat.link !== null) sendFrame(seat.link.socket, frame);
  }
}

/** The answer to a time exchange: the relay's clock is the table's, one clock for the GM and every player. */
function answerTime(socket: WebSocket, t1: number): void {
  sendFrame(socket, { t: 'time', t1, t2: Date.now() });
}
