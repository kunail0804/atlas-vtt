import path from 'node:path';
import { RotatingLog, type RotatingLogOptions } from './rotatingLog.ts';

/** The relay's dated journal of what happened to it, in its data folder; turned over like the other logs. */
export const EVENT_LOG_FILE = 'relay.jsonl';

/** Why the relay stopped: a signal (Docker, Ctrl+C), nobody connected for the idle time, or its tunnel ended. */
export type StopReason = 'signal' | 'idle' | 'tunnel';

/** What the journal records. Never a table's code, a seat's key or a player's name. */
export type RelayEvent =
  | { readonly event: 'start'; readonly gmPort: number; readonly publicPort: number }
  | { readonly event: 'stop'; readonly reason: StopReason; readonly detail?: string };

function describe(event: RelayEvent): string {
  if (event.event === 'start') return `relay started (GM side ${event.gmPort}, public side ${event.publicPort})`;
  const why = { signal: 'asked to stop', idle: 'nobody connected for the idle time', tunnel: 'the tunnel stopped' }[event.reason];
  return `stopping: ${why}${event.detail === undefined ? '' : ` (${event.detail})`}`;
}

/**
 * Records each event as a dated JSON line in `relay.jsonl` and as a dated line on the standard output,
 * which Docker keeps with the container's logs. A line that cannot be written is still printed.
 */
export class EventLog {
  private readonly log: RotatingLog;

  constructor(dataDir: string, logs: RotatingLogOptions = {}, private readonly now: () => number = Date.now) {
    this.log = new RotatingLog(path.join(dataDir, EVENT_LOG_FILE), logs);
  }

  async record(event: RelayEvent): Promise<void> {
    const at = new Date(this.now()).toISOString();
    console.log(`${at} ${describe(event)}`);
    await this.log.append(JSON.stringify({ at, ...event })).catch((error: unknown) => console.error(`${at} the relay's journal could not be written:`, error));
  }
}
