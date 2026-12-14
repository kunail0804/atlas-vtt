import type { App } from 'obsidian';
import { t } from '../../i18n';
import { ensureAdapterFolder } from '../../plugin/vaultFolders';
import { showNotice } from '../../ui/notice';
import { preserveUnreadableFile } from '../../utils/unreadableFile';
import { askOnlineRecovery, type OnlineRecoveryChoice } from './onlineRecoveryModal';
import { salvageOnlineData, type OnlineSalvage } from './onlineDataSalvage';

const DATA_FOLDER = 'atlas-vtt/.atlas-data';
/**
 * Online play's settings, the running table with its secret, and that table's log. They are facts
 * of this device, so they live in the folder no sync tool carries and never in the plugin's data.
 */
export const ONLINE_DATA_PATH = `${DATA_FOLDER}/online.json`;

/** Where online play keeps its data on this device. */
export interface OnlineDataFile {
  /** The stored data, or null when there is none or the GM chose to start without it. */
  read(): Promise<unknown>;
  write(data: unknown): Promise<void>;
}

/** Asks the GM what to do with the data that could still be read; null when the GM decides nothing. */
export type AskOnlineRecovery = (salvage: OnlineSalvage, copyPath: string) => Promise<OnlineRecoveryChoice | null>;

/** Online play waits for the GM's choice about its unreadable data: nothing started, nothing written. */
export class OnlineRecoveryPendingError extends Error {
  constructor() {
    super('Online play\'s data is unreadable and the GM has not chosen what to do with it');
  }
}

export function onlineDataFile(app: App, ask: AskOnlineRecovery = (salvage, copyPath) => askOnlineRecovery(app, salvage, copyPath)): OnlineDataFile {
  const { adapter } = app.vault;
  const write = async (data: unknown): Promise<void> => {
    await ensureAdapterFolder(app, DATA_FOLDER);
    await adapter.write(ONLINE_DATA_PATH, JSON.stringify(data));
  };
  return {
    read: async () => {
      if (!(await adapter.exists(ONLINE_DATA_PATH))) return null;
      const text = await adapter.read(ONLINE_DATA_PATH);
      try {
        return JSON.parse(text) as unknown;
      } catch (error) {
        console.error('[Atlas] Online play\'s data could not be read:', error);
      }
      // A copy is kept before the GM is asked, under a name of its own, so neither a repair nor a later
      // save can destroy the raw file; without a copy nothing starts and nothing is written.
      let copyPath: string;
      try {
        copyPath = await preserveUnreadableFile(adapter, ONLINE_DATA_PATH);
      } catch (copyError) {
        showNotice(t('online.data.untouched', { path: ONLINE_DATA_PATH }), 0);
        throw copyError;
      }
      const salvage = salvageOnlineData(text);
      const choice = await ask(salvage, copyPath);
      if (choice === null) {
        showNotice(t('online.data.pending', { path: copyPath }), 0);
        throw new OnlineRecoveryPendingError();
      }
      if (choice === 'discard') return null;
      await write(salvage.data);
      return salvage.data;
    },
    write,
  };
}
