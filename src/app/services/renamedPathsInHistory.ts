import { produce } from 'immer';
import { followPinPath, followTokenPaths, type MovedPath } from './renamedPaths';
import { getHistoryStore, type HistoryHost } from '../stores/history';
import { isKey, isPlainRecord } from '../stores/history/keyOrder';
import { trackedSliceOf, type HistorySnapshot } from '../stores/history/trackedSlice';

/** How an entity of each collection of `objects` follows moved files, in place. */
const FOLLOWERS: Readonly<Record<string, (draft: never, moved: MovedPath) => boolean>> = {
  tokens: followTokenPaths,
  pins: followPinPath,
};

/**
 * Runs `write`, which points the store at the new places of moved files outside the history,
 * and makes every snapshot the history keeps follow the same moves, so neither undo nor redo
 * ever points a token, a pin or the map back at a path that no longer exists. The rest of each
 * step is left as it was.
 */
export function followMovedPaths(store: HistoryHost, moved: MovedPath, write: () => void): void {
  const history = getHistoryStore(store);
  const before = trackedSliceOf(store.getState() as HistorySnapshot);
  write();
  if (!history) return;
  history.getState().rewriteSnapshots(movedSnapshot(moved, before, trackedSliceOf(store.getState() as HistorySnapshot)));
}

/**
 * Rewrites a snapshot for the moves, object by object and once per object: steps share the
 * objects they did not change, and must go on sharing them, or undo would read an entity the
 * step left alone as one it changed. An entity the store itself rewrote becomes the store's new
 * object, so a step whose side is the store's present stays the present.
 */
function movedSnapshot(moved: MovedPath, storeBefore: HistorySnapshot, storeAfter: HistorySnapshot): (snapshot: HistorySnapshot) => HistorySnapshot {
  const memo = new Map<unknown, unknown>();
  seed(memo, storeBefore.objects, storeAfter.objects);

  const entity = (collection: string, value: unknown): unknown => {
    const follow = FOLLOWERS[collection];
    if (!follow || !isPlainRecord(value)) return value;
    if (!memo.has(value)) memo.set(value, produce(value, (draft) => void follow(draft as never, moved)));
    return memo.get(value);
  };
  const records = (value: unknown, child: (key: string, item: unknown) => unknown): unknown => {
    if (!isPlainRecord(value)) return value;
    if (memo.has(value)) return memo.get(value);
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      next[key] = child(key, item);
      changed ||= next[key] !== item;
    }
    const result = changed ? next : value;
    memo.set(value, result);
    return result;
  };
  const objects = (value: unknown): unknown =>
    records(value, (collection, items) => (FOLLOWERS[collection] ? records(items, (_, item) => entity(collection, item)) : items));

  return (snapshot) => {
    const nextObjects = objects(snapshot.objects);
    const nextBackground = typeof snapshot.background === 'string' ? moved(snapshot.background) ?? snapshot.background : snapshot.background;
    if (nextObjects === snapshot.objects && nextBackground === snapshot.background) return snapshot;
    return { ...snapshot, objects: nextObjects, background: nextBackground };
  };
}

/** Notes the entities the store's own write replaced, so the history takes the very same objects. */
function seed(memo: Map<unknown, unknown>, before: unknown, after: unknown): void {
  if (!isPlainRecord(before) || !isPlainRecord(after)) return;
  for (const collection of Object.keys(FOLLOWERS)) {
    const was = before[collection];
    const now = after[collection];
    if (!isPlainRecord(was) || !isPlainRecord(now)) continue;
    for (const [id, value] of Object.entries(was)) {
      if (isKey(now, id) && now[id] !== value) memo.set(value, now[id]);
    }
  }
}
