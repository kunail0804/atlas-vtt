/**
 * The simple effects a compendium note names for a character who takes it, written by the build
 * script in `compendium/builder/` and read when a sheet takes the entry (`sheetPickEdits.ts`).
 * Nothing here imports other modules, because the build script runs this file directly in Node.
 *
 * A note lists them in its frontmatter under `atlas-effects`, one entry per effect, each a map with
 * one key:
 *
 * ```yaml
 * atlas-effects:
 *   - save: str    # proficiency in a saving throw: str, dex, con, int, wis or cha
 *   - speed: 30    # the walking speed, in feet
 * ```
 *
 * An entry of another key, or whose value is none of these, is left out, so a source written by a
 * newer build reads with what this Atlas knows. A note without the list (a source installed before
 * effects existed) has no effects: taking it does what it did before.
 */

export const EFFECTS_KEY = 'atlas-effects';

/** The abilities, as an effect names them: the order of a 5E sheet's ability scores. */
export const EFFECT_ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export type EffectAbility = (typeof EFFECT_ABILITIES)[number];

/** The fastest walking speed an effect may set, in feet. */
const MAX_SPEED = 1000;
/** The most effects a note's list is read for. */
const MAX_EFFECTS = 32;

export type SimpleEffect =
  | { readonly save: EffectAbility }
  | { readonly speed: number };

const isAbility = (value: unknown): value is EffectAbility => typeof value === 'string' && (EFFECT_ABILITIES as readonly string[]).includes(value);
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** One entry as an effect, or null where it is none this Atlas reads. */
function readEffect(entry: unknown): SimpleEffect | null {
  if (!isRecord(entry) || Object.keys(entry).length !== 1) return null;
  if (Object.hasOwn(entry, 'save')) return isAbility(entry.save) ? { save: entry.save } : null;
  if (Object.hasOwn(entry, 'speed')) {
    const speed = entry.speed;
    return typeof speed === 'number' && Number.isInteger(speed) && speed > 0 && speed <= MAX_SPEED ? { speed } : null;
  }
  return null;
}

/** The effects a note's frontmatter lists, in its order; none where it lists none. */
export function readEffects(frontmatter: Readonly<Record<string, unknown>>): SimpleEffect[] {
  const list = Object.hasOwn(frontmatter, EFFECTS_KEY) ? frontmatter[EFFECTS_KEY] : undefined;
  if (!Array.isArray(list)) return [];
  return list.slice(0, MAX_EFFECTS).map(readEffect).filter((effect): effect is SimpleEffect => effect !== null);
}
