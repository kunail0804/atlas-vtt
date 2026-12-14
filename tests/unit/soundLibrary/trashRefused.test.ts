import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { failure } from '../../../src/app/react/components/dm-screen/sound/library/useLibraryActions';
import { ExternalLocation } from '../../../src/app/soundLibrary/externalLocation';
import type { NodeFiles } from '../../../src/app/soundLibrary/nodeFiles';
import { TrashRefusedError, TrashUnavailableError } from '../../../src/app/soundLibrary/soundLocation';

let root: string;
const files = { fs, sep: path.sep, home: os.homedir() } as unknown as NodeFiles;
const at = (trashItem: ((absolute: string) => Promise<void>) | null): ExternalLocation =>
  new ExternalLocation(root, { files, trashItem, resourceUrl: null, vaultFolder: null });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-trash-'));
  fs.writeFileSync(path.join(root, 'odd sound.flac'), 'FLAC');
});

afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

// On tmpfs, a USB drive or a share, Electron's trashItem rejects; the GM read "the console has the reason" (#248).
describe('a folder the system has no trash for', () => {
  it('refuses with its own error and leaves the file where it is', async () => {
    const trashItem = vi.fn(() => Promise.reject(new Error('Failed to move item to trash')));
    const refused = await at(trashItem).trash('odd sound.flac').catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(TrashRefusedError);
    expect((refused as Error).cause).toEqual(new Error('Failed to move item to trash'));
    expect(trashItem).toHaveBeenCalledWith(path.join(root, 'odd sound.flac'));
    expect(fs.existsSync(path.join(root, 'odd sound.flac'))).toBe(true);
  });

  it('tells the GM why and what to do, without the console', () => {
    const message = failure(new TrashRefusedError('odd sound.flac', new Error('Failed to move item to trash')));
    expect(message).toBe('This folder has no trash (a removable drive, a network share or a temporary folder), so nothing was deleted. Delete the file in your file manager if you want it gone.');
    expect(message).not.toMatch(/console/i);
  });

  it('keeps its own message where Obsidian has no trash at all', async () => {
    await expect(at(null).trash('odd sound.flac')).rejects.toBeInstanceOf(TrashUnavailableError);
    expect(failure(new TrashUnavailableError())).toBe('This Obsidian has no system trash to move it to, so nothing was deleted.');
  });

  it('trashes where the system can', async () => {
    const trashItem = vi.fn(() => Promise.resolve());
    await at(trashItem).trash('odd sound.flac');
    expect(trashItem).toHaveBeenCalledOnce();
  });
});
