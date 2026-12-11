import type { DataAdapter } from 'obsidian';

/**
 * Copies a data file that cannot be read next to itself, under a name stamped with the time, so a
 * later save never destroys it and a second unreadable file never takes the first one's copy.
 * A name already taken gets a counter. Returns the copy's path.
 */
export async function preserveUnreadableFile(adapter: DataAdapter, path: string, now = new Date()): Promise<string> {
  const stamp = now.toISOString().replace(/[:.]/g, '-');
  const base = path.replace(/\.json$/, `.unreadable-${stamp}`);
  let copyPath = `${base}.json`;
  for (let n = 2; await adapter.exists(copyPath); n++) copyPath = `${base}-${n}.json`;
  await adapter.copy(path, copyPath);
  return copyPath;
}
