import { t } from '../../../../i18n';
import { confirmAction } from '../../../../ui/confirmDialog';
import { showNotice } from '../../../../ui/notice';
import type { ManagedItem } from '../components/ManagedItemRow';

interface ManagedDeletion {
  /** Whether the items are collections, whose files go to the trash, rather than tags. */
  collections: boolean;
  /** The collection that cannot be deleted; null while the index is not loaded. */
  defaultCollectionId: string | null;
  deleteItem: (id: string) => Promise<void>;
  /** Runs once the items were deleted. */
  done: () => void;
}

/**
 * Deletes the tags or collections the GM chose in the manager. Collections are confirmed first,
 * since their files go to the trash. The default collection stays: alone it is refused before
 * anything asks, and a choice holding it deletes the others and says it stays.
 */
export async function deleteManagedItems(targets: readonly ManagedItem[], { collections, defaultCollectionId, deleteItem, done }: ManagedDeletion): Promise<void> {
  const kept = collections ? targets.find((target) => target.id === defaultCollectionId) : undefined;
  const deleted = kept ? targets.filter((target) => target !== kept) : targets;
  if (kept && deleted.length === 0) {
    showNotice(t('am.collection.defaultUndeletable'));
    return;
  }
  if (deleted.length === 0) return;
  if (collections && !(await confirmAction({
    title: deleted.length === 1 ? t('am.manage.deleteCollection', { name: deleted[0]!.name }) : t('am.manage.deleteCollections', { count: deleted.length }),
    message: kept ? [t('am.manage.toTrash'), t('am.manage.defaultStays', { name: kept.name })] : [t('am.manage.toTrash')],
    confirmLabel: t('common.delete'),
    destructive: true,
  }))) return;
  for (const target of deleted) await deleteItem(target.id);
  done();
}
