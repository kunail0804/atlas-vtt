/**
 * How long a player's statblock may take on the GM's side before the player and the GM are told it
 * could not be prepared: a read of the note, a drawing, and storing one whole text it names (a
 * text that is not stored in time goes as its opening alone, and the statblock goes all the same).
 */
export const STATBLOCK_READ_MS = 15_000;
export const STATBLOCK_DRAW_MS = 30_000;
export const SHEET_TEXT_STORE_MS = 5_000;

/** A promise that did not settle in time. */
export class StatblockTimeout extends Error {}

/** `work`, or a `StatblockTimeout` once `ms` passed without it settling. */
export function withinTime<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new StatblockTimeout(`${what} took longer than ${ms} ms`)), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
