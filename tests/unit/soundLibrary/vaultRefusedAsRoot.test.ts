import { describe, expect, it } from 'vitest';
import type { SoundKind } from '../../../src/app/sound/soundTypes';
import { SoundRoots } from '../../../src/app/soundLibrary/SoundRoots';
import type { SharedSoundRoots } from '../../../src/app/soundLibrary/soundRootsStore';

const VAULT = '/home/gm/Vaults/Campaign';

interface Device {
  roots: SoundRoots;
  shared: () => SharedSoundRoots;
  local: Partial<Record<SoundKind, string | null>>;
}

/** One device's facts, its vault at `VAULT` unless told otherwise; `links` resolves symbolic links. */
function device(start: SharedSoundRoots = {}, local: Partial<Record<SoundKind, string | null>> = {}, links: Record<string, string> = {}): Device {
  let shared = start;
  const roots = new SoundRoots({
    shared: () => shared,
    setShared: (next) => { shared = next; },
    onSharedChange: () => () => undefined,
    local: (kind) => local[kind] ?? null,
    setLocal: (kind, path) => { local[kind] = path; },
    localOriginals: () => null,
    setLocalOriginals: () => undefined,
    vaultBase: () => VAULT,
    realPath: async (path) => links[path] ?? path,
  });
  return { roots, shared: () => shared, local };
}

// The whole vault was linked as the ambience folder, and Atlas offered to convert all its sound (#245).
describe('the vault is never a sound root', () => {
  it('refuses the vault itself, and links nothing', async () => {
    const { roots, shared, local } = device();
    expect(await roots.linkChosen('ambience', VAULT)).toBe('holds-vault');
    expect(await roots.linkChosen('music', `${VAULT}/`)).toBe('holds-vault');
    expect(shared()).toEqual({});
    expect(local.ambience ?? null).toBeNull();
    expect(roots.stateOf('ambience').status).toBe('unlinked');
  });

  it('refuses a folder that holds the vault', async () => {
    const { roots, shared, local } = device();
    expect(await roots.linkChosen('ambience', '/home/gm/Vaults')).toBe('holds-vault');
    expect(await roots.linkChosen('music', '/')).toBe('holds-vault');
    expect(shared()).toEqual({});
    expect(local.ambience ?? null).toBeNull();
  });

  it('refuses the vault reached through a symbolic link', async () => {
    const { roots, shared } = device({}, {}, { '/mnt/link-to-campaign': VAULT });
    expect(await roots.linkChosen('ambience', '/mnt/link-to-campaign')).toBe('holds-vault');
    expect(shared()).toEqual({});
  });

  it('refuses the vault from the vault\'s own folder list', () => {
    const { roots, shared } = device();
    expect(roots.linkVault('music', '')).toBe('holds-vault');
    expect(shared()).toEqual({});
  });

  it('still links a folder inside the vault, as a vault path', async () => {
    const { roots, shared } = device();
    expect(await roots.linkChosen('ambience', `${VAULT}/Sound/Ambience`)).toBe('linked');
    expect(shared().ambience).toEqual({ type: 'vault', path: 'Sound/Ambience' });
    expect(roots.stateOf('ambience')).toEqual({ kind: 'ambience', status: 'vault', path: 'Sound/Ambience' });
  });

  it('still links a folder outside the vault', async () => {
    const { roots, local } = device();
    expect(await roots.linkChosen('music', '/home/gm/Music')).toBe('linked');
    expect(local.music).toBe('/home/gm/Music');
    expect(roots.stateOf('music')).toEqual({ kind: 'music', status: 'external', path: '/home/gm/Music' });
  });

  it('reads a link to the vault an older version stored as no link, so nothing is converted there', () => {
    expect(device({ ambience: { type: 'vault', path: '' } }).roots.stateOf('ambience').status).toBe('unlinked');
    expect(device({ music: { type: 'external' } }, { music: '/home/gm' }).roots.stateOf('music').status).toBe('unlinked');
    expect(device({ music: { type: 'external' } }, { music: VAULT }).roots.stateOf('music').status).toBe('unlinked');
  });
});
