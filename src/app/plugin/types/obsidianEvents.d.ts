import 'obsidian';
import type { EventRef } from 'obsidian';

declare module 'obsidian' {
  interface Workspace {
    /** Triggered by Atlas VTT when asset metadata changed and open asset lists should reload. */
    on(name: 'atlas-vtt:refresh-assets', callback: () => unknown, ctx?: unknown): EventRef;
    /** Triggered by Atlas VTT when a scene's thumbnail was written; open lists showing scenes should refresh it. */
    on(name: 'atlas-vtt:scene-thumbnail-updated', callback: (mapPath: string) => unknown, ctx?: unknown): EventRef;
    /** Triggered by Atlas VTT when a map view finished opening a scene; lists of recent scenes should reorder. */
    on(name: 'atlas-vtt:scene-opened', callback: (sceneId: string) => unknown, ctx?: unknown): EventRef;
    /** Triggered by Atlas VTT when a collection's settings (conditions, grid defaults, widgets…) changed. */
    on(name: 'atlas-vtt:collection-settings-changed', callback: (collectionId: string) => unknown, ctx?: unknown): EventRef;
    /** Triggered by Atlas VTT when collections were created, deleted or renamed; lists of collections should reload. */
    on(name: 'atlas-vtt:collections-changed', callback: () => unknown, ctx?: unknown): EventRef;
    /** Triggered by Atlas VTT when the statblock beside a note appeared or went (`NoteStatblockPanel`). */
    on(name: 'atlas-vtt:statblock-panel-changed', callback: () => unknown, ctx?: unknown): EventRef;
    /** Obsidian's own, undocumented: a code block processor came or went, as when a core plugin such as Bases is turned on or off. */
    on(name: 'post-processor-change', callback: () => unknown, ctx?: unknown): EventRef;
  }
}
