/**
 * The simple effects of a compendium entry (`effectFormat.ts`) as patches of a 5E character's note:
 * a class's saving throws join `save_proficiencies`, a species' speed sets `speed`. Each effect writes
 * what the note would hold once it applied, so taking an entry again changes nothing. Pure.
 */

import type { FieldValue } from '../statblocks/model/templateTypes';
import type { NotePatch } from '../statblocks/notes/patchTypes';
import { ABILITY_NAMES } from '../statblocks/presets/fiveECharacterFields';
import { choiceText, newPick, readChoice, type ChoiceShape } from '../statblocks/values/choicePicks';
import { toFieldValue } from '../statblocks/values/fieldValueOf';
import { EFFECT_ABILITIES, readEffects, type EffectAbility } from './effectFormat';

type Frontmatter = Readonly<Record<string, unknown>>;

/** The saving throws field of the sheet, as its picks are read and written. */
const SAVES: ChoiceShape = { options: [...ABILITY_NAMES], several: true };

const abilityName = (ability: EffectAbility): string => ABILITY_NAMES[EFFECT_ABILITIES.indexOf(ability)]!;

function setField(note: Frontmatter, key: string, next: FieldValue): NotePatch {
  return { op: 'set', path: [key], base: Object.hasOwn(note, key) ? toFieldValue(note[key]) : undefined, next };
}

/** `save_proficiencies` with the abilities of `saves` picked too; null where every one already is. */
function withSaves(note: Frontmatter, saves: readonly EffectAbility[]): NotePatch | null {
  const read = readChoice(SAVES, toFieldValue(note.save_proficiencies));
  const held = new Set(read.picks.map((pick) => pick.option.toLowerCase()));
  const added = saves.map(abilityName).filter((name, index, all) => !held.has(name.toLowerCase()) && all.indexOf(name) === index);
  if (added.length === 0) return null;
  return setField(note, 'save_proficiencies', choiceText(SAVES, { picks: [...read.picks, ...added.map((name) => newPick(SAVES, name))], unread: read.unread }));
}

/**
 * The patches a class's effects make: its saving throws, only where it is the character's first
 * class, since a class taken later gives none (multiclassing, 2014 and 2024 rules alike).
 */
export function classEffectPatches(entry: Frontmatter, note: Frontmatter, firstClass: boolean): NotePatch[] {
  if (!firstClass) return [];
  const saves = readEffects(entry).flatMap((effect) => ('save' in effect ? [effect.save] : []));
  const patch = withSaves(note, saves);
  return patch === null ? [] : [patch];
}

/** The patches a species' effects make: its walking speed, as a statblock writes it ("30 ft."). */
export function speciesEffectPatches(entry: Frontmatter, note: Frontmatter): NotePatch[] {
  const speed = readEffects(entry).flatMap((effect) => ('speed' in effect ? [effect.speed] : []))[0];
  if (speed === undefined) return [];
  const text = `${speed} ft.`;
  return note.speed === text ? [] : [setField(note, 'speed', text)];
}
