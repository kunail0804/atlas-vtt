import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SoundRecord } from '../../../src/app/sound/soundTypes';
import { shelfOf } from '../../../src/app/react/components/dm-screen/sound/library/rowModel';
import { LibraryCopyFolder } from '../../../src/app/soundLibrary/libraryCopyFolder';
import { SoundLibrary } from '../../../src/app/soundLibrary/SoundLibrary';
import { externalAudioPath } from '../../../src/app/soundLibrary/soundPaths';
import type { StoredSound } from '../../../src/app/soundLibrary/soundRecords';
import { SoundRoots } from '../../../src/app/soundLibrary/SoundRoots';
import { FakeSoundLocation } from '../../helpers/fakeSoundLocation';
import { keyOf, plainCopy, taggedCopy } from '../../helpers/atlasCopies';

const at = (path: string): string => externalAudioPath('music', path);

let location: FakeSoundLocation;
let library: SoundLibrary;
let stored: StoredSound[];
let folder: LibraryCopyFolder;

const records = {
  whenLoaded: (): Promise<void> => Promise.resolve(),
  rewrite: (change: (sound: StoredSound) => StoredSound | null): boolean => {
    let changed = false;
    stored = stored.map((one) => {
      const next = change(one);
      changed ||= next !== null;
      return next ?? one;
    });
    return changed;
  },
};

const record = (path: string): SoundRecord => ({ id: `sound-${path}`, name: path, kind: 'music', filePath: at(path) });
const storedAs = (name: string, path: string): StoredSound => ({ id: `sound-${path}`, name, tags: [], createdAt: 1, modifiedAt: 1, audioPath: at(path), kind: 'music' });
const stat = (path: string): { size: number; mtime: number } => {
  const entry = location.files.get(path)!;
  return { size: entry.size, mtime: entry.mtime };
};
const listed = (): string[] => library.filesOf('music').map(({ entry }) => entry.path).sort();

beforeEach(() => {
  vi.stubGlobal('window', globalThis);
  location = new FakeSoundLocation();
  location.blobOf = (path) => Promise.reject(new Error(`${path} is not there`));
  stored = [];
  const roots = new SoundRoots({
    shared: () => ({ music: { type: 'external' } }),
    setShared: () => undefined,
    onSharedChange: () => () => undefined,
    local: (kind) => (kind === 'music' ? '/Music' : null),
    setLocal: () => undefined,
    localOriginals: () => 'keep',
    setLocalOriginals: () => undefined,
    vaultBase: () => '/vault',
    realPath: async (path) => path,
  });
  library = new SoundLibrary({ roots, open: () => location, probeSeconds: async () => null });
  folder = new LibraryCopyFolder(() => library, records, () => 5);
});

afterEach(() => {
  library.destroy();
  vi.unstubAllGlobals();
});

// An Opus file not made by Atlas, in a folder whose originals are kept, became `Ton 1 2.opus`: listed under that
// name, counted twice, and records named after their file were renamed with it (#246).
describe('an Opus source converted beside itself, its original kept', () => {
  it('lists the sound once, under the source\'s name, and counts it once', async () => {
    location.put('Ton 1.opus', plainCopy());
    location.put('Rain.mp3', new Blob(['MP3']));
    await library.reread('music');
    expect(library.countOf('music', '')).toBe(2);

    await folder.store(record('Ton 1.opus'), await taggedCopy({ key: keyOf('a'), from: 'Ton 1.opus' }), 'keep', stat('Ton 1.opus'));
    await folder.store(record('Rain.mp3'), await taggedCopy({ key: keyOf('b'), from: 'Rain.mp3' }), 'keep', stat('Rain.mp3'));

    // The copies are listed as soon as they are stored, without a rescan
    expect(listed()).toEqual(['Rain.mp3', 'Rain.opus', 'Ton 1 2.opus', 'Ton 1.opus']);
    expect(library.countOf('music', '')).toBe(2);
    const rows = shelfOf(library, [], new Map(), 'music').rows;
    expect(rows.map((row) => row.name).sort()).toEqual(['Rain', 'Ton 1']);
    expect(rows.find((row) => row.name === 'Ton 1')).toMatchObject({ type: 'file', file: { path: 'Ton 1 2.opus' } });
  });

  it('gives a record its copy and keeps the name the GM knows it by', async () => {
    location.put('Ton 1.opus', plainCopy());
    stored = [storedAs('Ton 1', 'Ton 1.opus'), storedAs('Long track', 'Long track.opus')];
    await folder.store(record('Ton 1.opus'), await taggedCopy({ key: keyOf('a'), from: 'Ton 1.opus' }), 'keep', stat('Ton 1.opus'));
    expect(stored[0]).toMatchObject({ name: 'Ton 1', audioPath: at('Ton 1 2.opus') });
    expect(stored[1]).toEqual(storedAs('Long track', 'Long track.opus'));
  });

  it('names a copy by itself once its source is gone', async () => {
    location.put('Ton 1.opus', plainCopy());
    await folder.store(record('Ton 1.opus'), await taggedCopy({ key: keyOf('a'), from: 'Ton 1.opus' }), 'keep', stat('Ton 1.opus'));
    await location.trash('Ton 1.opus');
    await library.reread('music');
    expect(shelfOf(library, [], new Map(), 'music').rows.map((row) => row.name)).toEqual(['Ton 1 2']);
    expect(library.countOf('music', '')).toBe(1);
  });
});
