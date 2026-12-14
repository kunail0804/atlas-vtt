import { readdir, stat, statfs } from 'node:fs/promises';
import path from 'node:path';

/**
 * What `GET /api/status` answers on the GM side, for the operator (`atlas status`): never a table's
 * code, a seat's key or a player's name.
 */
export interface RelayStatus {
  /** When the relay started, ISO 8601. */
  readonly startedAt: string;
  readonly connections: { readonly gm: number; readonly players: number };
  /** Tables with at least one socket open. */
  readonly tablesServed: number;
  /** Bytes in the data folder, of which the logs (`*.jsonl` and their turned-over files). */
  readonly dataBytes: number;
  readonly logBytes: number;
  /** Bytes left for the data folder on its disk; null where the system cannot tell. */
  readonly freeBytes: number | null;
}

export interface StatusSources {
  readonly startedAt: number;
  readonly dataDir: string;
  gmSockets(): number;
  playerSockets(): number;
  tablesServed(): number;
}

const LOG_FILE = /\.jsonl(\.\d+)?$/;

/** Bytes of every file below `folder`, and of those that are logs. */
async function folderBytes(folder: string): Promise<{ all: number; logs: number }> {
  const total = { all: 0, logs: 0 };
  const entries = await readdir(folder, { withFileTypes: true, recursive: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const size = await stat(path.join(entry.parentPath, entry.name)).then((info) => info.size, () => 0);
    total.all += size;
    if (LOG_FILE.test(entry.name)) total.logs += size;
  }
  return total;
}

export async function relayStatus(sources: StatusSources): Promise<RelayStatus> {
  const bytes = await folderBytes(sources.dataDir);
  const disk = await statfs(sources.dataDir).catch(() => null);
  return {
    startedAt: new Date(sources.startedAt).toISOString(),
    connections: { gm: sources.gmSockets(), players: sources.playerSockets() },
    tablesServed: sources.tablesServed(),
    dataBytes: bytes.all,
    logBytes: bytes.logs,
    freeBytes: disk === null ? null : disk.bavail * disk.bsize,
  };
}
