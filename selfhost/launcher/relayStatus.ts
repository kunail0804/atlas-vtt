/** What the relay of the running campaign answers on `GET /api/status` (selfhost/relay/status.ts). */
export interface RelayStatus {
  readonly startedAt: string;
  readonly connections: { readonly gm: number; readonly players: number };
  readonly tablesServed: number;
  readonly dataBytes: number;
  readonly logBytes: number;
  readonly freeBytes: number | null;
}

const count = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

/** The relay's answer, each field checked; null for anything else. */
export function readRelayStatus(value: unknown): RelayStatus | null {
  if (typeof value !== 'object' || value === null) return null;
  const { startedAt, connections, tablesServed, dataBytes, logBytes, freeBytes } = value as Record<string, unknown>;
  const sockets = (typeof connections === 'object' && connections !== null ? connections : {}) as Record<string, unknown>;
  if (typeof startedAt !== 'string' || Number.isNaN(Date.parse(startedAt))) return null;
  if (!count(sockets.gm) || !count(sockets.players) || !count(tablesServed) || !count(dataBytes) || !count(logBytes)) return null;
  if (freeBytes !== null && !count(freeBytes)) return null;
  return { startedAt, connections: { gm: sockets.gm, players: sockets.players }, tablesServed, dataBytes, logBytes, freeBytes };
}

/** A size as people read it, in French: « 512 o », « 3,4 Mo », « 12 Go ». */
export function bytesText(bytes: number): string {
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit === 0 || value >= 10 ? 0 : 1;
  return `${value.toLocaleString('fr-FR', { maximumFractionDigits: digits })} ${units[unit]}`;
}

/** How long since `from`, in French: « 3 min », « 2 h 05 », « 4 j 3 h ». */
export function durationText(fromMs: number, nowMs: number): string {
  const minutes = Math.max(0, Math.floor((nowMs - fromMs) / 60_000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ${String(minutes % 60).padStart(2, '0')}`;
  return `${Math.floor(hours / 24)} j ${hours % 24} h`;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n > 1 ? many : one}`;

/** The lines `atlas status` prints about the running campaign's relay. */
export function relayStatusLines(status: RelayStatus, nowMs: number): string[] {
  const since = new Date(status.startedAt);
  const date = since.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  const { gm, players } = status.connections;
  return [
    `Relais en marche depuis le ${date} (${durationText(since.getTime(), nowMs)}).`,
    `Connexions : ${plural(gm, 'MJ', 'MJ')}, ${plural(players, 'joueur', 'joueurs')} ; ${plural(status.tablesServed, 'table servie', 'tables servies')}.`,
    `Données : ${bytesText(status.dataBytes)}, dont journaux ${bytesText(status.logBytes)} ; place libre : ${status.freeBytes === null ? 'inconnue' : bytesText(status.freeBytes)}.`,
  ];
}
