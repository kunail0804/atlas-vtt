/**
 * Whether a vault note shows as a statblock, for the places that choose
 * between a statblock and a plain note (the token hover preview, the DM
 * screen's statblock cards).
 */

import type { App, TFile } from 'obsidian';
import { hasCreatureForNotePath } from '../../services/FantasyStatblocksService';
import { FenceStatblockNotes } from '../notes/fenceStatblockNotes';
import { cachedFrontmatter, frontmatterSource, statblockSourceOf } from '../notes/statblockSource';

/**
 * True where the metadata cache, the notes known to hold a ```statblock fence
 * (`FenceStatblockNotes`) or Fantasy Statblocks' bestiary already say the note
 * shows as a statblock, without reading it. A fence note not read yet (before
 * the first scan ends) is not known. The bestiary counts a creature parsed from
 * the note and one of the note's name, which token links have always fallen back to.
 */
export function statblockNoteKnown(app: App, file: TFile): boolean {
  if (file.extension !== 'md') return false;
  const frontmatter = cachedFrontmatter(app, file);
  return frontmatterSource(frontmatter) !== null
    || frontmatter?.statblock === 'inline'
    || FenceStatblockNotes.forApp(app).has(file.path)
    || hasCreatureForNotePath(file.path);
}

/** Whether a vault note shows as a statblock: the predicate (`statblockSourceOf`) or the bestiary finds one for it. */
export async function isStatblockNote(app: App, file: TFile): Promise<boolean> {
  return statblockNoteKnown(app, file) || (await statblockSourceOf(app, file)) !== null;
}
