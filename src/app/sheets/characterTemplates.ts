/**
 * Which notes are player character sheets: native statblocks of one of the two 5E character
 * templates, 2024 or 2014 rules, or of a template copied from one of them, however many copies
 * away (`derivedFrom`, kept by every copy): a GM who changes the character template keeps a
 * character sheet. Read from the metadata cache and the template library, which is in memory, so
 * menus can ask at once; a copy reads as a sheet once the library has read its file.
 */

import { TFile, type App } from 'obsidian';
import { TemplateLibrary } from '../statblocks/library/TemplateLibrary';
import type { LibraryTemplate, TemplateLookup } from '../statblocks/model/resolvedTypes';
import { frontmatterSource } from '../statblocks/notes/statblockSource';
import { FIVE_E_2014_CHARACTER_ID, FIVE_E_2024_CHARACTER_ID } from '../statblocks/presets/fiveECharacter';

export type CharacterTemplateId = typeof FIVE_E_2024_CHARACTER_ID | typeof FIVE_E_2014_CHARACTER_ID;

/** The rules each character template follows, as the GM picks them. */
export const EDITIONS: Readonly<Record<CharacterTemplateId, string>> = {
  [FIVE_E_2024_CHARACTER_ID]: 'D&D 5e (2024)',
  [FIVE_E_2014_CHARACTER_ID]: 'D&D 5e (2014)',
};

export const isCharacterTemplateId = (id: unknown): id is CharacterTemplateId => typeof id === 'string' && Object.hasOwn(EDITIONS, id);

/** The most copies a lineage is followed through, so a loop of copies naming each other ends. */
const MAX_LINEAGE = 16;

/** A character sheet's template: the one its note names, and the built-in character template it comes from. */
export interface CharacterSheetTemplate {
  readonly templateId: string;
  readonly edition: CharacterTemplateId;
}

/** The built-in character template `templateId` is or was copied from, through every copy (`derivedFrom`); null for any other. */
export function characterEditionOf(templateId: string, templates: TemplateLookup | null): CharacterTemplateId | null {
  const seen = new Set<string>();
  for (let id: string | undefined = templateId; id !== undefined && !seen.has(id) && seen.size < MAX_LINEAGE; id = templates?.get(id)?.template.derivedFrom?.templateId) {
    if (isCharacterTemplateId(id)) return id;
    seen.add(id);
  }
  return null;
}

/** The character template a note's frontmatter names, with its lineage read from `templates`; null for any other note. */
export function characterSheetTemplate(
  frontmatter: Readonly<Record<string, unknown>> | null | undefined, templates: TemplateLookup | null,
): CharacterSheetTemplate | null {
  const source = frontmatterSource(frontmatter);
  if (source?.kind !== 'atlas') return null;
  const edition = characterEditionOf(source.templateId, templates);
  return edition === null ? null : { templateId: source.templateId, edition };
}

/** The rules of the character template a note's frontmatter names (a copy's are those it was copied from); null for any other note. */
export function characterTemplateOf(frontmatter: Readonly<Record<string, unknown>> | null | undefined, templates: TemplateLookup | null): CharacterTemplateId | null {
  return characterSheetTemplate(frontmatter, templates)?.edition ?? null;
}

/** A template a character sheet may be put on: its id and what the GM's list calls it. */
export interface CharacterTemplateChoice {
  readonly id: string;
  readonly label: string;
}

/**
 * The templates a character sheet may follow, as the GM's list of rules names them: the two built-in
 * character templates by their rules, then every copy of one in the library by its name and the
 * rules it was copied from, so a sheet on a copy is never put on a built-in without the GM picking it
 * by name. Templates of a newer Atlas are left out.
 */
export function characterTemplateChoices(templates: readonly LibraryTemplate[], lookup: TemplateLookup): CharacterTemplateChoice[] {
  const copies = templates.flatMap((entry): CharacterTemplateChoice[] => {
    const edition = entry.builtIn || entry.status !== 'ok' ? null : characterEditionOf(entry.template.id, lookup);
    return edition === null ? [] : [{ id: entry.template.id, label: `${entry.name} (${EDITIONS[edition]})` }];
  });
  return [...Object.entries(EDITIONS).map(([id, label]) => ({ id, label })), ...copies];
}

/** The templates a character sheet's lineage is read from: the app's library, asked only for a template that is no built-in character template. */
export const characterTemplateLookup = (app: App): TemplateLookup => ({ get: (id) => TemplateLibrary.forApp(app).get(id) });

/** The Markdown note at a vault path. */
export function noteFile(app: App, path: string): TFile | null {
  const file = app.vault.getAbstractFileByPath(path);
  return file instanceof TFile && file.extension === 'md' ? file : null;
}

/** Whether the metadata cache reads the note at `path` as a character sheet. */
export function isCharacterNote(app: App, path: string | null | undefined): boolean {
  const file = path === null || path === undefined || path.trim() === '' ? null : noteFile(app, path);
  return file !== null && characterTemplateOf(app.metadataCache.getFileCache(file)?.frontmatter, characterTemplateLookup(app)) !== null;
}
