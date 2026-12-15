import type { Timers } from '../../../utils/workerTimers';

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

/** The timers a deadline is kept with: the table's own (`Timers`), so a page's popout or a test's clock keeps it too. */
export type DeadlineTimers = Pick<Timers, 'setTimer' | 'clearTimer'>;

/** `work`, or a `StatblockTimeout` once `ms` passed without it settling; without `timers`, `work` as it is. */
export function withinTime<T>(work: Promise<T>, ms: number, what: string, timers: DeadlineTimers | undefined): Promise<T> {
  if (timers === undefined) return work;
  let timer: number | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = timers.setTimer(() => reject(new StatblockTimeout(`${what} took longer than ${ms} ms`)), ms);
  });
  return Promise.race([work, late]).finally(() => {
    if (timer !== undefined) timers.clearTimer(timer);
  });
}
