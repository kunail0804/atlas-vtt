import { describe, expect, it } from 'vitest';
import { describeItemImport, itemImportTitle } from '../../src/app/packages/components/asset-manager/hooks/itemImportText';
import type { ItemImportResult } from '../../src/app/services/itemBundle/itemImport';
import { t } from '../../src/app/i18n';

const result = (outcome: ItemImportResult['outcome']): ItemImportResult => ({ kind: 'dice-set', localId: 'd20', name: 'd20 (copy)', outcome, version: 1 } as ItemImportResult);

describe('the result of an item import', () => {
  it.each(['keep', 'reuse'] as const)('says nothing was added when it was already there (%s)', (outcome) => {
    expect(itemImportTitle(result(outcome))).toBe(t('itemReview.done.sameTitle'));
    expect(itemImportTitle(result(outcome))).not.toBe(t('itemReview.done.addedTitle'));
    expect(describeItemImport(result(outcome))).toBe(t('itemReview.done.same', { name: 'd20 (copy)', version: 1 }));
  });

  it('says what was added or updated otherwise', () => {
    expect(itemImportTitle(result('new'))).toBe(t('itemReview.done.addedTitle'));
    expect(itemImportTitle(result('copy'))).toBe(t('itemReview.done.addedTitle'));
    expect(itemImportTitle(result('update'))).toBe(t('itemReview.done.updatedTitle'));
  });
});
