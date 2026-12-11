import type { App } from 'obsidian';
import { t } from '../../i18n';
import { ensureAdapterFolder } from '../../plugin/vaultFolders';
import { showNotice } from '../../ui/notice';
import { preserveUnreadableFile } from '../../utils/unreadableFile';

const DATA_FOLDER = 'atlas-vtt/.atlas-data';
/**
 * Online play's settings, the running table with its secret, and that table's log. They are facts
 * of this device, so they live in the folder no sync tool carries and never in the plugin's data.
 */
export const ONLINE_DATA_PATH = `${DATA_FOLDER}/online.json`;

/** Where online play keeps its data on this device. */
export interface OnlineDataFile {
  /** The stored data, or null when there is none or it cannot be read. */
  read(): Promise<unknown>;
  write(data: unknown): Promise<void>;
}

export function onlineDataFile(app: App): OnlineDataFile {
  const { adapter } = app.vault;
  return {
    read: async () => {
      if (!(await adapter.exists(ONLINE_DATA_PATH))) return null;
      try {
        return JSON.parse(await adapter.read(ONLINE_DATA_PATH)) as unknown;
      } catch (error) {
        console.error('[Atlas] Online play\'s data could not be read:', error);
        // The next save writes a new file, so the unreadable one is kept beside it first, under a
        // name of its own; without a copy nothing starts and nothing is saved over it.
        let copyPath: string;
        try {
          copyPath = await preserveUnreadableFile(adapter, ONLINE_DATA_PATH);
        } catch (copyError) {
          showNotice(t('online.data.untouched', { path: ONLINE_DATA_PATH }), 0);
          throw copyError;
        }
        showNotice(t('online.data.startedOver', { path: copyPath }), 0);
        return null;
      }
    },
    write: async (data) => {
      await ensureAdapterFolder(app, DATA_FOLDER);
      await adapter.write(ONLINE_DATA_PATH, JSON.stringify(data));
    },
  };
}
