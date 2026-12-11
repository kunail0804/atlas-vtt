import { createHash } from 'node:crypto';
import path from 'node:path';
import { RotatingLog, type RotatingLogOptions } from './rotatingLog.ts';

/**
 * The relay's dated journal in its data folder: its starts and stops and every administration action
 * (the audit). Players' feedback and reports have files of their own; no route serves this one, and
 * the relay only ever appends to it. Turned over like the other logs.
 */
export const EVENT_LOG_FILE = 'relay.jsonl';

/** Why the relay stopped: a signal (Docker, Ctrl+C), nobody connected for the idle time, or its tunnel ended. */
export type StopReason = 'signal' | 'idle' | 'tunnel';

/** Who acted: the table's GM, the operator of the machine (a signal), or the relay itself. */
export type Actor = 'gm' | 'operator' | 'relay';

/** A player as the journal names them: the seat's id and the name shown, never a key. */
export interface NamedPlayer {
  readonly id: string;
  readonly name: string;
}

/** What a table's GM did, as `Table` reports it. */
export type TableAction =
  | { readonly action: 'kick'; readonly player: NamedPlayer }
  | { readonly action: 'admit' | 'decline'; readonly player: NamedPlayer }
  | { readonly action: 'gate'; readonly codeChanged: boolean; readonly requireCode: boolean; readonly ask: boolean }
  | { readonly action: 'end'; readonly reason: 'ended' | 'superseded' };

/**
 * What the journal records, each with its actor. Never a join code, a seat's key, a secret or a token:
 * a table is named by `tableRef`, a player by id and name.
 */
export type RelayEvent =
  | { readonly event: 'start'; readonly gmPort: number; readonly publicPort: number }
  | { readonly event: 'stop'; readonly reason: StopReason; readonly detail?: string }
  | ({ readonly event: 'table'; readonly table: string } & TableAction);

/** A table as the journal names it: the start of its code's hash, so lines of one table go together. */
export const tableRef = (code: string): string => createHash('sha256').update(code).digest('hex').slice(0, 12);

function actorOf(event: RelayEvent): Actor {
  if (event.event === 'start') return 'relay';
  if (event.event === 'stop') return event.reason === 'signal' ? 'operator' : 'relay';
  return 'gm';
}

function describe(event: RelayEvent): string {
  if (event.event === 'start') return `relay started (GM side ${event.gmPort}, public side ${event.publicPort})`;
  if (event.event === 'stop') {
    const why = { signal: 'asked to stop', idle: 'nobody connected for the idle time', tunnel: 'the tunnel stopped' }[event.reason];
    return `stopping: ${why}${event.detail === undefined ? '' : ` (${event.detail})`}`;
  }
  const where = `table ${event.table}`;
  switch (event.action) {
    case 'kick': return `${where}: the GM removed ${event.player.name} (${event.player.id})`;
    case 'admit': return `${where}: the GM let in ${event.player.name} (${event.player.id})`;
    case 'decline': return `${where}: the GM turned away ${event.player.name} (${event.player.id})`;
    case 'gate': return `${where}: the GM ${event.codeChanged ? 'changed the join code' : 'changed the waiting room'} (code ${event.requireCode ? 'required' : 'not required'}, waiting room ${event.ask ? 'open' : 'closed'})`;
    case 'end': return `${where}: ${event.reason === 'ended' ? 'the GM ended it' : 'a newer table replaced it'}`;
  }
}

/**
 * Records each event as a dated JSON line in `relay.jsonl`, naming its actor, and as a dated line on the
 * standard output, which Docker keeps with the container's logs. A line that cannot be written is still printed.
 */
export class EventLog {
  private readonly log: RotatingLog;

  constructor(dataDir: string, logs: RotatingLogOptions = {}, private readonly now: () => number = Date.now) {
    this.log = new RotatingLog(path.join(dataDir, EVENT_LOG_FILE), logs);
  }

  async record(event: RelayEvent): Promise<void> {
    const at = new Date(this.now()).toISOString();
    console.log(`${at} ${describe(event)}`);
    await this.log.append(JSON.stringify({ at, actor: actorOf(event), ...event })).catch((error: unknown) => console.error(`${at} the relay's journal could not be written:`, error));
  }
}
