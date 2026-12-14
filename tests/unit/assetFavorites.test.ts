// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { favoriteChange } from '../../src/app/packages/components/asset-manager/utils/assetFavorites';
import { filterAssets, isFiltering } from '../../src/app/packages/components/asset-manager/utils/assetFilter';
import { applyFilterTokens } from '../../src/app/packages/components/asset-manager/search/applyFilterTokens';
import { activeFilterChips } from '../../src/app/packages/components/asset-manager/search/activeFilterChips';
import { filterKeywords } from '../../src/app/packages/components/asset-manager/search/filterKeywords';
import { keywordLookup, parseQuery } from '../../src/app/search/querySyntax';
import { emptyCreatureSelection } from '../../src/app/types/creatureFilterTypes';
import type { AnyAsset } from '../../src/app/packages/components/asset-manager/types';
import { AssetService } from '../../src/app/services/AssetService';
import { RECORD_KEY } from '../../src/app/services/library/recordFile';
import { t } from '../../src/app/i18n';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const asset = (id: string, favorite = false, folderId: string | null = null): AnyAsset =>
  ({ id, name: id, type: 'maps', tags: [], folderId, modifiedAt: 1, ...(favorite && { favorite: true }) }) as unknown as AnyAsset;

afterEach(() => AssetService.resetInstance());

describe('marking favourites', () => {
  it('marks the ones not marked yet, and only once all are, unmarks them all', () => {
    expect(favoriteChange([asset('a', true), asset('b')])).toEqual({ ids: ['b'], on: true });
    expect(favoriteChange([asset('a', true), asset('b', true)])).toEqual({ ids: ['a', 'b'], on: false });
  });

  it('lists favourites alone, from every folder, as a filter', () => {
    const assets = [asset('a', true, 'deep'), asset('b'), asset('c', true)];
    const filter = { tab: 'maps' as const, folderId: null, search: '', tags: [], favorites: true };
    expect(isFiltering(filter)).toBe(true);
    expect(filterAssets(assets, filter).map((shown) => shown.id)).toEqual(['a', 'c']);
    expect(filterAssets(assets, { ...filter, favorites: false }).map((shown) => shown.id)).toEqual(['b', 'c']);
  });

  it('is asked for with is:favorite where the search offers it, and shows as a chip that removes it', () => {
    const keywords = filterKeywords('maps', [], true);
    const lookup = keywordLookup(keywords);
    const { tokens } = parseQuery('is:favorite cave', lookup);
    const { filters, words } = applyFilterTokens('is:favorite cave', tokens, { selection: emptyCreatureSelection(), tagIds: [], favorites: false }, { facets: null, tags: [] });
    expect(filters.favorites).toBe(true);
    expect(words).toEqual([]);
    expect(parseQuery('is:favorite', keywordLookup(filterKeywords('maps', []))).tokens).toEqual([]);

    let favorites = true;
    const [chips] = activeFilterChips({ selection: emptyCreatureSelection(), definitions: [], facets: null, tagIds: [], tags: [], favorites, setSelection: () => undefined, setTagIds: () => undefined, setFavorites: (on) => { favorites = on; } });
    expect(chips).toMatchObject({ category: t('filters.favorites'), items: [{ label: t('filters.favoritesOnly') }] });
    chips!.items[0]!.remove();
    expect(favorites).toBe(false);
  });

  it('is kept in the record file and read back after a restart', async () => {
    const vault = createInMemoryApp({ files: { 'atlas-vtt/assets/cave.webp': 'IMG' }, folders: ['atlas-vtt/collections'] });
    AssetService.resetInstance();
    const assets = AssetService.getInstance(vault.app);
    await assets.initialize();
    await assets.createCollection('Fen');
    const map = await assets.addAsset({ type: 'map', name: 'Cave', collection: 'Fen', tags: [], mapFilePath: 'atlas-vtt/assets/cave.webp' });
    await assets.setFavorites([map.id], true);
    assets.cancelScheduledChecks();
    const record = [...vault.files].find(([path, text]) => path.endsWith('.json') && text.includes(map.id) && text.includes(RECORD_KEY));
    expect(JSON.parse(record![1])[RECORD_KEY]).toMatchObject({ favorite: true });

    AssetService.resetInstance();
    const restarted = AssetService.getInstance(vault.app);
    await restarted.initialize();
    expect(await restarted.getAssetById(map.id)).toMatchObject({ favorite: true });
    await restarted.setFavorites([map.id], false);
    expect((await restarted.getAssetById(map.id))?.favorite).toBeUndefined();
    restarted.cancelScheduledChecks();
  });
});
