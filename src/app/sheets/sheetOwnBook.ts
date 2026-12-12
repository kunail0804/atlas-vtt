/**
 * The book of a character sheet that no library token is linked to: kept on the shelf like a
 * token's, under a key of its own that the sheet's note holds (`atlas-book`), so it survives the
 * note being renamed. Once a token is linked, its book takes the sheet's over where it is still
 * empty; otherwise both stay, the sheet's beside the token's, so nothing is lost or held twice.
 */

import type { App, TFile } from 'obsidian';
import { isEmptyBook, EMPTY_BOOK } from '../online/gm/book/bookStore.ts';
import type { BookShelf } from '../online/gm/book/BookShelf.ts';
import { NoteFieldWriter } from '../statblocks/notes/NoteFieldWriter';

/** The frontmatter key the sheet's own book id is kept under. */
export const SHEET_BOOK_KEY = 'atlas-book';
/** How the shelf names a sheet's own book, before its id. */
const SHEET_BOOK_PREFIX = 'sheet-';
const BOOK_ID = /^[0-9a-f]{24}$/;

/** 96 random bits in hex, as the book's ids are. */
const newId = (): string => [...crypto.getRandomValues(new Uint8Array(12))].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/** The shelf key of the sheet's own book its frontmatter names; null where it names none. */
export function sheetBookKey(frontmatter: Readonly<Record<string, unknown>> | undefined): string | null {
  const id = frontmatter?.[SHEET_BOOK_KEY];
  return typeof id === 'string' && BOOK_ID.test(id) ? `${SHEET_BOOK_PREFIX}${id}` : null;
}

/** The sheet's own book key, written into its note first where it has none; null where the note cannot be written. */
export async function ensureSheetBookKey(app: App, file: TFile): Promise<string | null> {
  const id = newId();
  let key = `${SHEET_BOOK_PREFIX}${id}`;
  const outcome = await NoteFieldWriter.forApp(app).patchNow(file.path, (note) => {
    const held = sheetBookKey(note ?? undefined);
    if (held !== null) key = held;
    return held !== null ? [] : [{ op: 'set', path: [SHEET_BOOK_KEY], base: undefined, next: id }];
  });
  return outcome.problem === null && outcome.conflicts.length === 0 ? key : null;
}

/**
 * Hands the sheet's own book (`sheetKey`) to the token's (`tokenKey`) where the token's is empty, and
 * says whether the sheet's still holds anything, so it is shown beside the token's.
 */
export function handSheetBookOver(shelf: BookShelf, sheetKey: string, tokenKey: string): boolean {
  const sheet = shelf.of(sheetKey);
  if (isEmptyBook(sheet)) return false;
  if (!isEmptyBook(shelf.of(tokenKey))) return true;
  shelf.keep(tokenKey, sheet, 'gm');
  shelf.keep(sheetKey, EMPTY_BOOK, 'gm');
  return false;
}
