import type { App } from 'obsidian';
import { getLoadedAtlasView, openMapInView } from './atlasLeaves';

/** The scene tabs of the map view, in their order, and the one in front. */
interface RememberedTabs {
  readonly paths: readonly string[];
  readonly active: string | null;
}

/**
 * The map view's scene tabs while the library's folder is away: they close with it, since Atlas
 * reads nothing of a library that left, and open again in the same order once the folder is back,
 * the tab that was in front in front again. What players were shown is not shown to them again:
 * that waits for the GM.
 */
export class MapTabsAway {
  private remembered: RememberedTabs | null = null;

  /** Notes the tabs the map view has now; called before the folder's scenes close. */
  remember(app: App): void {
    const { tabs, activeTabId } = getLoadedAtlasView(app)?.tabMetaStore.getState() ?? { tabs: [], activeTabId: null };
    if (tabs.length === 0) return;
    this.remembered = { paths: tabs.map((tab) => tab.filePath), active: tabs.find((tab) => tab.id === activeTabId)?.filePath ?? null };
  }

  /** Whether tabs wait to be opened again. */
  get waiting(): boolean {
    return this.remembered !== null;
  }

  /** Opens the remembered tabs whose maps are back, in their order, and brings the one in front to the front. */
  async reopen(app: App): Promise<void> {
    const remembered = this.remembered;
    this.remembered = null;
    if (!remembered) return;
    const back = remembered.paths.flatMap((path) => app.vault.getFileByPath(path) ?? []);
    for (const file of back) await openMapInView(app, file);
    const active = remembered.active === null ? null : app.vault.getFileByPath(remembered.active);
    if (active && active.path !== back[back.length - 1]?.path) await openMapInView(app, active);
  }
}
