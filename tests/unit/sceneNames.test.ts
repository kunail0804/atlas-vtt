// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { AssetService } from '../../src/app/services/AssetService';
import { sceneNameFrom, sceneNameProblem } from '../../src/app/services/assetPaths';
import { createScene, createScenesFromMaps, SceneNameProblemError } from '../../src/app/services/createScene';
import { t } from '../../src/app/i18n';
import { createInMemoryApp } from '../mocks/inMemoryVault';

afterEach(() => AssetService.resetInstance());

describe('a scene name', () => {
  it.each(['Scène / test ?', 'Salle #1', 'Map [old]', 'a:b', 'x^y'])('refuses %s, saying which characters', (name) => {
    expect(sceneNameProblem(name)).toBe(t('names.invalidScene'));
  });

  it('accepts accents, apostrophes and spaces', () => {
    expect(sceneNameProblem("Château d'Été")).toBeNull();
    expect(sceneNameProblem('  Crypte  ')).toBeNull();
  });

  it('asks for a name when there is none', () => {
    expect(sceneNameProblem('   ')).toBe(t('names.enter'));
  });

  it('taken from a map keeps a valid name and makes the others valid', () => {
    expect(sceneNameFrom("Château d'Été")).toBe("Château d'Été");
    expect(sceneNameFrom('Salle #1')).toBe('Salle -1');
    expect(sceneNameProblem(sceneNameFrom('a/b?c'))).toBeNull();
  });
});

describe('creating a scene', () => {
  async function vault(): Promise<{ app: ReturnType<typeof createInMemoryApp>; assets: AssetService }> {
    const app = createInMemoryApp({ files: {}, folders: ['atlas-vtt/collections'] });
    AssetService.resetInstance();
    const assets = AssetService.getInstance(app.app);
    await assets.initialize();
    await assets.createCollection('Fen');
    return { app, assets };
  }

  it('writes nothing for a name a file cannot carry', async () => {
    const { app, assets } = await vault();
    const before = [...app.files.keys()].sort();
    const foldersBefore = [...app.folders].sort();

    await expect(createScene(app.app, assets, { name: 'Scène / test ?', collectionId: 'Fen', background: null })).rejects.toBeInstanceOf(SceneNameProblemError);
    expect([...app.files.keys()].sort()).toEqual(before);
    expect([...app.folders].sort()).toEqual(foldersBefore);
    expect(await assets.getAssets('Fen', 'scene')).toEqual([]);
    assets.cancelScheduledChecks();
  });

  it('makes a scene on a map whose name holds such characters under a valid name', async () => {
    const { app, assets } = await vault();
    const [scene] = await createScenesFromMaps(app.app, assets, 'Fen', [{ name: 'Salle #1', mapFilePath: 'atlas-vtt/assets/room.webp' }]);

    expect(scene?.name).toBe('Salle -1');
    expect(app.files.has('atlas-vtt/collections/Fen/scenes/Salle -1.atlasmap')).toBe(true);
    assets.cancelScheduledChecks();
  });
});
