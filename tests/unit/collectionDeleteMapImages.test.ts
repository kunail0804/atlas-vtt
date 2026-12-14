// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AssetService, type MapAsset } from '../../src/app/services/AssetService';
import { createInMemoryApp, type InMemoryApp } from '../mocks/inMemoryVault';

const IMAGE = 'atlas-vtt/assets/region.webp';
const THUMB = 'atlas-vtt/assets/thumbnails/region-abc.webp';
const OTHER = 'atlas-vtt/assets/cave.webp';

let vault: InMemoryApp;
let assets: AssetService;

const sceneFile = (background: string): string => JSON.stringify({
  version: 4,
  state: {
    schema: 'atlas-vtt', version: 4, background, grid: null, camera: { x: 0, y: 0, scale: 1 },
    objects: { tokens: {}, pins: {}, fog: {}, texts: {}, drawings: {}, walls: {}, lights: {} },
  },
});

/** A collection with a map and, after it in the index, a scene that shows it. */
async function collectionWithMapAndScene(collection: string, image = IMAGE): Promise<MapAsset> {
  await assets.createCollection(collection);
  const map = await assets.addAsset({ type: 'map', name: 'Region', collection, tags: [], mapFilePath: image, thumbnailPath: THUMB }) as MapAsset;
  const scene = `atlas-vtt/collections/${collection}/scenes/Region.atlasmap`;
  await assets.runExclusive(async () => {
    await vault.app.vault.create(scene, sceneFile(image));
    await assets.addAsset({ type: 'scene', name: 'Region', collection, tags: [], data: { mapPath: scene } });
  });
  return map;
}

beforeEach(async () => {
  vault = createInMemoryApp({ files: { [IMAGE]: 'IMG', [THUMB]: 'THUMB', [OTHER]: 'IMG2' }, folders: ['atlas-vtt/collections'] });
  AssetService.resetInstance();
  assets = AssetService.getInstance(vault.app);
  await assets.initialize();
});

afterEach(() => {
  assets.cancelScheduledChecks();
  AssetService.resetInstance();
});

describe('deleting a collection', () => {
  it('trashes the image of its map that only its own scene showed', async () => {
    await collectionWithMapAndScene('Fen');
    await assets.deleteCollection('Fen');
    expect(vault.files.has(IMAGE)).toBe(false);
    expect(vault.files.has(THUMB)).toBe(false);
  });

  it('keeps an image a copy in another collection still shows, and trashes the others', async () => {
    await collectionWithMapAndScene('Fen');
    await assets.createCollection('Fen copy');
    await assets.addAsset({ type: 'map', name: 'Region', collection: 'Fen copy', tags: [], mapFilePath: IMAGE });
    await assets.addAsset({ type: 'map', name: 'Cave', collection: 'Fen', tags: [], mapFilePath: OTHER });
    await assets.deleteCollection('Fen');
    expect(vault.files.has(IMAGE)).toBe(true);
    expect(vault.files.has(OTHER)).toBe(false);
  });

  it('keeps everything while a scene elsewhere cannot be read', async () => {
    await collectionWithMapAndScene('Fen');
    await assets.createCollection('Hills');
    await assets.runExclusive(async () => {
      await vault.app.vault.create('atlas-vtt/collections/Hills/scenes/Broken.atlasmap', '{ not json');
      await assets.addAsset({ type: 'scene', name: 'Broken', collection: 'Hills', tags: [], data: { mapPath: 'atlas-vtt/collections/Hills/scenes/Broken.atlasmap' } });
    });
    await assets.deleteCollection('Fen');
    expect(vault.files.has(IMAGE)).toBe(true);
  });

  it('keeps an image a note links to', async () => {
    await collectionWithMapAndScene('Fen');
    await vault.app.vault.create('Notes/Region.md', '![[region.webp]]');
    await assets.deleteCollection('Fen');
    expect(vault.files.has(IMAGE)).toBe(true);
  });
});
