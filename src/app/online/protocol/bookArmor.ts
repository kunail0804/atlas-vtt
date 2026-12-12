/** The armour values of a book item, beside its text: what an armour class is worked out from. Pure. */

import { isRecord } from './shape.ts';

/** The highest armour class an item's armour values may give. */
export const MAX_ARMOR_CLASS = 50;

/**
 * What an armour or a shield gives as numbers, beside its text: an armour its base armour class and
 * how much of the Dexterity modifier it adds (`dex`: none, all, or up to `maxDex`); a shield its bonus.
 */
export type BookArmor =
  | { readonly kind: 'armor'; readonly base: number; readonly dex: 'none' | 'full' }
  | { readonly kind: 'armor'; readonly base: number; readonly dex: 'capped'; readonly maxDex: number }
  | { readonly kind: 'shield'; readonly bonus: number };


const isArmorClass = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_ARMOR_CLASS;

/** An item's armour values; null where they are absent or malformed, so the item reads as one without. */
export function parseBookArmor(value: unknown): BookArmor | null {
  if (!isRecord(value)) return null;
  if (value.kind === 'shield') return isArmorClass(value.bonus) ? { kind: 'shield', bonus: value.bonus } : null;
  if (value.kind !== 'armor' || !isArmorClass(value.base)) return null;
  if (value.dex === 'none' || value.dex === 'full') return { kind: 'armor', base: value.base, dex: value.dex };
  return value.dex === 'capped' && isArmorClass(value.maxDex) ? { kind: 'armor', base: value.base, dex: 'capped', maxDex: value.maxDex } : null;
}

