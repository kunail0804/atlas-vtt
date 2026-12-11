import { t } from '../../i18n';
import { salvageJson } from '../../utils/jsonSalvage';
import { readSavedLog } from './log/logEntries.ts';
import { readSavedTable } from './savedTable.ts';

/** What could be read of an `online.json` that does not parse, and what repairing it writes. */
export interface OnlineSalvage {
  /** The data a repair writes: only the parts that were read, each checked as on any start. */
  readonly data: Record<string, unknown>;
  /** What was read, one line per part, for the GM. */
  readonly recovered: readonly string[];
  /** What could not be read, one line per part, for the GM. */
  readonly lost: readonly string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Reads what is left of online play's data: the longest beginning of the text that parses, then each
 * part checked by the reader online play starts with (settings, the running table, its log). A part
 * that is missing or does not pass is lost; a table no longer running is neither.
 */
export function salvageOnlineData(text: string): OnlineSalvage {
  const salvaged = salvageJson(text);
  const record = isRecord(salvaged) ? salvaged : {};
  const data: Record<string, unknown> = {};
  const recovered: string[] = [];
  const lost: string[] = [];

  if (typeof record.reportErrors === 'boolean') {
    data.reportErrors = record.reportErrors;
    recovered.push(t('online.data.part.settings'));
  } else lost.push(t('online.data.part.settings'));

  const table = readSavedTable(record.table);
  data.table = table;
  if (table !== null) {
    recovered.push(t('online.data.part.table', { code: table.code }));
    const log = readSavedLog(record.tableLog);
    const written = isRecord(record.tableLog) && Array.isArray(record.tableLog.entries) ? record.tableLog.entries.length : 0;
    if (isRecord(record.tableLog)) {
      data.tableLog = log;
      recovered.push(t('online.data.part.log', { count: log.entries.length }));
    }
    if (!isRecord(record.tableLog)) lost.push(t('online.data.part.logAll'));
    else if (written > log.entries.length) lost.push(t('online.data.part.logEntries', { count: written - log.entries.length }));
  } else if (record.table !== null) lost.push(t('online.data.part.tableAll'));

  return { data, recovered, lost };
}
