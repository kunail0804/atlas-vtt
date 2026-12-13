import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { App, WorkspaceLeaf } from 'obsidian';
import { stagedAssets } from '../../../../src/app/online/gm/assets/assetGather.ts';
import { OpenScenes, type OpenScenesStore } from '../../../../src/app/online/gm/assets/tableAssets.ts';
import type { AssetRef, ScenePrepare } from '../../../../src/app/online/protocol/index.ts';
import { parseGmMessage } from '../../../../src/app/online/protocol/index.ts';

// The scenes open in the GM's map tabs are named to players to fetch ahead (#70): only those, never the
// presented one, never a hidden token's art, and only what the store holds.
const scenes = vi.hoisted(() => new Map<string, unknown>());
vi.mock('../../../../src/app/online/gm/assets/assetGather.ts', async (original) => {
  const actual = await original<typeof import('../../../../src/app/online/gm/assets/assetGather.ts')>();
  return { ...actual, stagedSceneAssets: (_app: unknown, path: string) => Promise.resolve(scenes.has(path) ? actual.stagedAssets(scenes.get(path) as never) : []) };
});
vi.mock('../../../../src/app/online/gm/presentedScene.ts', () => ({ tabSourceOf: (view: { paths: string[] }) => ({ getState: () => ({ tabs: view.paths.map((filePath) => ({ filePath })) }) }) }));

const hex = (text: string): string => createHash('sha256').update(text).digest('hex');
const refOf = (path: string): AssetRef => ({ hash: hex(path), size: 10, mime: 'image/png', id: hex(`id:${path}`) });
const idOf = (path: string): string => refOf(path).id;
const tabs = (...paths: string[]): WorkspaceLeaf[] => [{ view: { paths } } as unknown as WorkspaceLeaf];
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function setup(ready: (id: string) => boolean = () => true): { open: OpenScenes; sent: { body: ScenePrepare; to?: string }[] } {
  const sent: { body: ScenePrepare; to?: string }[] = [];
  const store: OpenScenesStore = {
    stage: (assets) => Promise.resolve(assets.map((asset) => refOf(asset.path))),
    copyState: (id) => (ready(id) ? { state: 'ready' } : { state: 'uploading', share: 0.5 }),
  };
  return { open: new OpenScenes({} as App, store, (body, to) => void sent.push({ body, ...(to !== undefined && { to }) })), sent };
}

describe('the scenes open in the GM\'s tabs, fetched ahead by players', () => {
  scenes.set('Cave.atlasmap', { background: 'maps/cave.png', objects: { tokens: { a: { imagePath: 'art/goblin.png' }, b: { imagePath: 'art/lich.png', isHidden: true } } } });
  scenes.set('Town.atlasmap', { background: 'maps/town.png' });
  scenes.set('Shown.atlasmap', { background: 'maps/shown.png' });

  it('names the stored images of the open scenes but the presented one, never a hidden token\'s art', async () => {
    const { open, sent } = setup();
    open.check(tabs('Cave.atlasmap', 'Shown.atlasmap'), 'Shown.atlasmap');
    await settled();
    open.check(tabs('Cave.atlasmap', 'Shown.atlasmap'), 'Shown.atlasmap');
    const ids = sent.at(-1)?.body.assets.map((ref) => ref.id);
    expect(ids).toEqual([idOf('maps/cave.png'), idOf('art/goblin.png')]);
    expect(stagedAssets(scenes.get('Cave.atlasmap') as never).map((asset) => asset.path)).not.toContain('art/lich.png');
    // Told again only when it changed; a page that comes is told what there is.
    const told = sent.length;
    open.check(tabs('Cave.atlasmap', 'Shown.atlasmap'), 'Shown.atlasmap');
    expect(sent).toHaveLength(told);
    open.resend('ben');
    expect(sent.at(-1)).toMatchObject({ to: 'ben' });
    expect(parseGmMessage(JSON.parse(JSON.stringify(sent.at(-1)?.body)))).toMatchObject({ t: 'scene-prepare' });
  });

  it('names nothing of a scene open in no tab, and nothing the store does not hold yet', async () => {
    const { open, sent } = setup((id) => id !== idOf('maps/town.png'));
    open.check(tabs('Town.atlasmap'), null);
    await settled();
    open.check(tabs('Town.atlasmap'), null);
    expect(sent.at(-1)?.body.assets).toEqual([]);
    open.check(tabs(), null);
    expect(sent.at(-1)?.body.assets).toEqual([]);
    const other = setup();
    other.open.check(tabs('Cave.atlasmap'), null);
    await settled();
    other.open.check(tabs(), null);
    expect(other.sent.at(-1)?.body.assets).toEqual([]);
  });
});
