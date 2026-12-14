import { TFile, type App, type EventRef, type TAbstractFile } from 'obsidian';
import { hasStatblockFence } from './statblockSource';
import { workSlices } from '../../utils/workSlices';

/**
 * The vault's notes whose text holds a ```statblock fence, known without reading a file, for menus
 * that open at once. Filled once by reading the notes the metadata cache shows with a code block,
 * then kept by the metadata cache's `changed` event (which hands over the note's text), renames and
 * deletions. Until that first read a note may be missing; nothing ever throws.
 *
 * One per app; released when the plugin unloads.
 */
export class FenceStatblockNotes {
  private static readonly instances = new WeakMap<App, FenceStatblockNotes>();

  static forApp(app: App): FenceStatblockNotes {
    let notes = FenceStatblockNotes.instances.get(app);
    if (!notes) {
      notes = new FenceStatblockNotes(app);
      FenceStatblockNotes.instances.set(app, notes);
    }
    return notes;
  }

  /** Stops following the vault and forgets the notes; called when the plugin unloads. */
  static release(app: App): void {
    FenceStatblockNotes.instances.get(app)?.destroy();
    FenceStatblockNotes.instances.delete(app);
  }

  private readonly paths = new Set<string>();
  /** Notes whose text the `changed` event handed over, which a read still under way must not overwrite. */
  private readonly seen = new Set<string>();
  private readonly refs: Array<{ source: { offref(ref: EventRef): void }; ref: EventRef }> = [];
  private destroyed = false;

  private constructor(private readonly app: App) {
    const { metadataCache, vault } = app;
    this.refs.push(
      { source: metadataCache, ref: metadataCache.on('changed', (file: TFile, data: string) => this.noteRead(file.path, data)) },
      { source: vault, ref: vault.on('delete', (file: TAbstractFile) => this.forget(file.path)) },
      { source: vault, ref: vault.on('rename', (file: TAbstractFile, oldPath: string) => this.moved(file.path, oldPath)) },
    );
  }

  /** Whether the note at `path` holds a ```statblock fence, as far as is known now. */
  has(path: string): boolean {
    return this.paths.has(path);
  }

  /** Reads every note the metadata cache shows with a code block, a slice at a time. */
  async scan(): Promise<void> {
    const nextSlice = workSlices();
    for (const file of this.app.vault.getMarkdownFiles()) {
      if (this.destroyed) return;
      if (this.seen.has(file.path) || !this.hasCodeBlock(file)) continue;
      let text: string;
      try {
        text = await this.app.vault.cachedRead(file);
      } catch {
        continue;
      }
      if (!this.seen.has(file.path) && this.app.vault.getAbstractFileByPath(file.path) !== null) this.record(file.path, text);
      await nextSlice();
    }
  }

  private hasCodeBlock(file: TFile): boolean {
    return this.app.metadataCache.getFileCache(file)?.sections?.some((section) => section.type === 'code') === true;
  }

  private noteRead(path: string, text: string): void {
    if (typeof text !== 'string') return;
    this.seen.add(path);
    this.record(path, text);
  }

  private record(path: string, text: string): void {
    if (hasStatblockFence(text)) this.paths.add(path);
    else this.paths.delete(path);
  }

  private forget(path: string): void {
    this.paths.delete(path);
    this.seen.delete(path);
  }

  private moved(path: string, oldPath: string): void {
    const had = this.paths.has(oldPath);
    const read = this.seen.has(oldPath);
    this.forget(oldPath);
    if (had) this.paths.add(path);
    if (read) this.seen.add(path);
  }

  private destroy(): void {
    this.destroyed = true;
    for (const { source, ref } of this.refs) source.offref(ref);
    this.refs.length = 0;
    this.paths.clear();
    this.seen.clear();
  }
}
