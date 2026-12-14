import { requireApiVersion, type Plugin } from 'obsidian';
import { CampaignPlay } from '../campaigns/campaignPlay';
import type { AtlasAccount } from '../account/AtlasAccount';
import { SECRET_STORAGE_VERSION } from '../account/tokenStore.ts';
import { ONLINE_COMMANDS } from '../online/gm/onlineCommands.ts';
import { setQuestGate } from '../online/gm/book/questGate.ts';
import { setRestGate } from '../online/gm/book/restGate.ts';
import { setStatblockGate } from '../online/gm/book/statblockGate.ts';
import { setWorldMapGate } from '../online/gm/book/worldMapGate.ts';
import { OnlineFeature } from '../online/gm/OnlineFeature.ts';
import type { TableChat } from '../online/gm/tableChat.ts';
import { onlineDataFile } from '../online/gm/onlineData.ts';
import type { SettingsService } from '../services/SettingsService';
import type { AtlasSettingSection } from '../settings/settingSections';
import { showNotice } from '../ui/notice';
import { campaignQuestGate } from './campaignQuestGate';
import { campaignWorldMapGate } from './campaignWorldMapGate';
import { characterRestGate } from './characterRestGate';
import { characterStatblockGate } from './characterStatblockGate';

/** Online play as the plugin holds it. */
export interface OnlinePlay {
  /** Its sections of Atlas's settings; none while it is switched off. */
  settingsSections(): AtlasSettingSection[];
  /** Calls `listener` whenever `settingsSections` may give another list (switched on and its data read, switched off); returns what stops it. */
  onSectionsChange(listener: () => void): () => void;
  /** The table's log for other plugins; null while online play is switched off. */
  chat(): TableChat | null;
  /** Settles once online play's data file holds what online play keeps in memory. */
  flush(): Promise<void>;
  /**
   * Runs `work` with online play unloaded, so nothing it holds in memory is saved over its data file
   * meanwhile, then loads it again from the file as `work` left it (a running table comes back).
   */
  paused<T>(work: () => Promise<T>): Promise<T>;
}

/**
 * Online play runs only while the GM has its experimental switch on: switching it on loads it,
 * switching it off closes the table's connection, ends the play of its campaign and takes its
 * controls away. Off, Atlas does no work for it and connects to nothing. It needs the Obsidian that
 * keeps the account token safe.
 */
export function registerOnlinePlay(plugin: Plugin, settings: SettingsService, account: AtlasAccount): OnlinePlay {
  let feature: OnlineFeature | null = null;
  let toldTooOld = false;
  /** True while `paused` runs: online play stays unloaded until its work is done, whatever the settings say meanwhile. */
  let pausing = false;
  const sectionListeners = new Set<() => void>();
  const sectionsChanged = (): void => {
    for (const listener of [...sectionListeners]) listener();
  };
  const sync = (): void => {
    if (pausing) return;
    const wanted = settings.isExperimentalOn('onlinePlay');
    const on = wanted && requireApiVersion(SECRET_STORAGE_VERSION);
    if (wanted && !on && !toldTooOld) {
      toldTooOld = true;
      showNotice(`Online play needs Obsidian ${SECRET_STORAGE_VERSION} or newer.`);
    }
    if (on !== (feature !== null)) {
      if (feature !== null) plugin.removeChild(feature);
      setWorldMapGate(on ? campaignWorldMapGate(plugin.app) : null);
      setQuestGate(on ? campaignQuestGate(plugin.app) : null);
      setStatblockGate(on ? characterStatblockGate(plugin.app) : null);
      setRestGate(on ? characterRestGate(plugin.app) : null);
      feature = on ? plugin.addChild(new OnlineFeature(plugin, onlineDataFile(plugin.app), account, sectionsChanged)) : null;
      // Switched off, its sections go at once; switched on, they come once its data was read (`sectionsChanged`).
      if (!on) sectionsChanged();
    }
    // A campaign is played only while its online table runs, and none runs while online play is off.
    // Only once the table's connection is closed, so players are never sent a book without the campaign first.
    if (!on) CampaignPlay.forApp(plugin.app).stop();
  };
  // Registered once: a command asks whichever feature is loaded, and is not offered while none is.
  for (const { id, name } of ONLINE_COMMANDS) {
    plugin.addCommand({ id, name, checkCallback: (checking) => feature?.runCommand(id, checking) ?? false });
  }
  plugin.register(settings.onChange(sync));
  plugin.register(() => {
    setWorldMapGate(null);
    setQuestGate(null);
    setStatblockGate(null);
    setRestGate(null);
  });
  sync();
  const paused = async <T>(work: () => Promise<T>): Promise<T> => {
    const running = feature;
    if (running === null) return work();
    await running.flush();
    // Unloading closes the table's connection only: the table stays on the server, and the next load comes back to it.
    plugin.removeChild(running);
    feature = null;
    sectionsChanged();
    pausing = true;
    try {
      return await work();
    } finally {
      pausing = false;
      sync();
    }
  };
  return {
    settingsSections: () => feature?.settingsSections() ?? [],
    onSectionsChange: (listener) => {
      sectionListeners.add(listener);
      return () => sectionListeners.delete(listener);
    },
    chat: () => feature?.chat ?? null,
    flush: () => feature?.flush() ?? Promise.resolve(),
    paused,
  };
}
