import { describe, expect, it } from 'vitest';
import { EFFECTS_KEY, readEffects } from '../../../src/app/compendium/effectFormat';
import { pickResult } from '../../../src/app/compendium/sheetPickEdits';
import type { NotePatch } from '../../../src/app/statblocks/notes/patchTypes';

const FIGHTER = { 'hit-die': 'd10', [EFFECTS_KEY]: [{ save: 'str' }, { save: 'con' }] };
const WIZARD = { 'hit-die': 'd6', [EFFECTS_KEY]: [{ save: 'int' }, { save: 'wis' }] };
const DWARF = { speed: 25, [EFFECTS_KEY]: [{ speed: 25 }] };

const valueOf = (patches: readonly NotePatch[], key: string): unknown => patches.find((patch) => patch.path[0] === key && patch.op === 'set')?.next;

describe('the simple effects a compendium note lists', () => {
  it('reads saving throws and a speed, in their order', () => {
    expect(readEffects({ [EFFECTS_KEY]: [{ save: 'dex' }, { speed: 30 }, { save: 'cha' }] })).toEqual([{ save: 'dex' }, { speed: 30 }, { save: 'cha' }]);
  });

  it('reads none from a note without the list, or with something else under its key', () => {
    expect(readEffects({ 'saving-throws': ['STR', 'CON'], speed: 30 })).toEqual([]);
    expect(readEffects({ [EFFECTS_KEY]: 'save: str' })).toEqual([]);
    expect(readEffects({ [EFFECTS_KEY]: null })).toEqual([]);
  });

  it('leaves out entries it cannot read, keeping the others', () => {
    expect(readEffects({
      [EFFECTS_KEY]: [
        { save: 'STR' }, { save: 'luck' }, { speed: '30' }, { speed: 0 }, { speed: 12.5 }, { speed: 5000 },
        { save: 'str', speed: 30 }, { ac: 1 }, 'speed 30', null, [{ save: 'str' }], { speed: 40 },
      ],
    })).toEqual([{ speed: 40 }]);
  });
});

describe('taking a class or a species applies its effects', () => {
  it('makes a character proficient in its first class\'s saving throws', () => {
    const patches = pickResult('class', 'Guerrier', FIGHTER, { classes: [] }, null);
    expect(valueOf(patches, 'save_proficiencies')).toBe('Force, Constitution');
  });

  it('adds them to the saving throws already picked, once each, in the sheet\'s order', () => {
    const patches = pickResult('class', 'Guerrier', FIGHTER, { save_proficiencies: 'Constitution, Charisme' }, null);
    expect(valueOf(patches, 'save_proficiencies')).toBe('Force, Constitution, Charisme');
    expect(pickResult('class', 'Guerrier', FIGHTER, { save_proficiencies: ['Force', 'Constitution'] }, null)
      .some((patch) => patch.path[0] === 'save_proficiencies')).toBe(false);
  });

  it('gives no saving throws for a class taken after the first, and nothing for a class taken twice', () => {
    const note = { classes: [{ name: 'Guerrier', level: 3, die: 'd10' }], save_proficiencies: 'Force, Constitution' };
    expect(pickResult('class', 'Magicien', WIZARD, note, null).map((patch) => patch.path[0])).toEqual(['classes']);
    expect(pickResult('class', 'Guerrier', FIGHTER, note, null)).toEqual([]);
  });

  it('sets the species\' speed as a statblock writes it, and nothing more when taken again', () => {
    expect(valueOf(pickResult('species', 'Dwarf', DWARF, { speed: '30 ft.' }, null), 'speed')).toBe('25 ft.');
    expect(pickResult('species', 'Dwarf', DWARF, { species: 'Dwarf', speed: '25 ft.' }, null).map((patch) => patch.path[0])).toEqual(['species']);
  });

  it('keeps the name alone for a note of a source written before effects', () => {
    expect(pickResult('class', 'Guerrier', { 'hit-die': 'd10', 'saving-throws': ['STR', 'CON'] }, {}, null).map((patch) => patch.path[0])).toEqual(['classes']);
    expect(pickResult('species', 'Dwarf', { speed: 25 }, {}, null).map((patch) => patch.path[0])).toEqual(['species']);
  });
});
