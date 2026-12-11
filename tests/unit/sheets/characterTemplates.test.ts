import { describe, expect, it } from 'vitest';
import { characterEditionOf, characterSheetTemplate, characterTemplateChoices } from '../../../src/app/sheets/characterTemplates';
import type { LibraryTemplate, TemplateLookup } from '../../../src/app/statblocks/model/resolvedTypes';
import { TEMPLATE_FORMAT, TEMPLATE_VERSION, type StatblockTemplate } from '../../../src/app/statblocks/model/templateTypes';
import { FIVE_E_2014_CHARACTER, FIVE_E_2024_CHARACTER, FIVE_E_2024_CHARACTER_ID } from '../../../src/app/statblocks/presets/fiveECharacter';

function template(id: string, derivedFrom?: string): StatblockTemplate {
  return {
    format: TEMPLATE_FORMAT, version: TEMPLATE_VERSION, id, fields: [], layout: { maxColumns: 1, blocks: [] },
    ...(derivedFrom !== undefined && { derivedFrom: { templateId: derivedFrom } }),
  };
}

const entry = (name: string, body: StatblockTemplate, status: LibraryTemplate['status'] = 'ok'): LibraryTemplate => ({ template: body, name, status, builtIn: false, path: `${name}.atlastemplate` });
const builtIn = (name: string, body: StatblockTemplate): LibraryTemplate => ({ template: body, name, status: 'ok', builtIn: true, path: null });

const ENTRIES: LibraryTemplate[] = [
  builtIn('Personnage 5E (règles 2024)', FIVE_E_2024_CHARACTER.template),
  builtIn('Personnage 5E (règles 2014)', FIVE_E_2014_CHARACTER.template),
  entry('Personnage recette', template('copy-aaaaaa', FIVE_E_2024_CHARACTER_ID)),
  entry('Copie de la recette', template('copy-bbbbbb', 'copy-aaaaaa')),
  entry('Monstre', template('monster-cccccc')),
  entry('Boucle A', template('loop-aaaaaa', 'loop-bbbbbb')),
  entry('Boucle B', template('loop-bbbbbb', 'loop-aaaaaa')),
  entry('Plus récent', template('newer-dddddd', FIVE_E_2024_CHARACTER_ID), 'newer'),
];
const LOOKUP: TemplateLookup = { get: (id) => ENTRIES.find((each) => each.template.id === id) ?? null };
const note = (templateId: string): Record<string, unknown> => ({ statblock: true, 'atlas-template': templateId });

describe('which templates are character templates', () => {
  it('reads a note on a copy of the character template as a character sheet, with its rules', () => {
    expect(characterSheetTemplate(note('copy-aaaaaa'), LOOKUP)).toEqual({ templateId: 'copy-aaaaaa', edition: FIVE_E_2024_CHARACTER_ID });
  });

  it('follows a copy of a copy', () => {
    expect(characterEditionOf('copy-bbbbbb', LOOKUP)).toBe(FIVE_E_2024_CHARACTER_ID);
  });

  it('reads a note on a template copied from nothing of the kind as no sheet', () => {
    expect(characterSheetTemplate(note('monster-cccccc'), LOOKUP)).toBeNull();
    expect(characterSheetTemplate(note('unknown-eeeeee'), LOOKUP)).toBeNull();
    expect(characterSheetTemplate({ statblock: true }, LOOKUP)).toBeNull();
  });

  it('ends a lineage whose copies name each other', () => {
    expect(characterEditionOf('loop-aaaaaa', LOOKUP)).toBeNull();
  });

  it('knows the built-ins without a library, and a copy only once the library has it', () => {
    expect(characterEditionOf(FIVE_E_2024_CHARACTER_ID, null)).toBe(FIVE_E_2024_CHARACTER_ID);
    expect(characterEditionOf('copy-aaaaaa', null)).toBeNull();
  });

  it('offers the built-ins by their rules, then each copy by its name, never a template of a newer Atlas', () => {
    expect(characterTemplateChoices(ENTRIES, LOOKUP)).toEqual([
      { id: FIVE_E_2024_CHARACTER_ID, label: 'D&D 5e (2024)' },
      { id: FIVE_E_2014_CHARACTER.template.id, label: 'D&D 5e (2014)' },
      { id: 'copy-aaaaaa', label: 'Personnage recette (D&D 5e (2024))' },
      { id: 'copy-bbbbbb', label: 'Copie de la recette (D&D 5e (2024))' },
    ]);
  });
});
