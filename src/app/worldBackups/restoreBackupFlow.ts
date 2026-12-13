import { SuggestModal, type App } from 'obsidian';
import { ChoiceModal } from '../plugin/ChoiceModal';
import { ATLAS_NATIVE_MODAL_CLASSES } from '../ui/nativeModal';
import { showNotice } from '../ui/notice';
import { formatList, getLocale, t, type MessageKey } from '../i18n';
import { BackupFolderError, type BackupFolderProblem } from './backupFolder';
import { ONLINE_DATA_PATH } from '../online/gm/onlineData';
import type { RestorePlan } from './worldBackupArchive';
import { changesNothing } from './worldBackupArchive';
import { isUnreadable, UnreadableBackupError, type ListedBackup, type WorldBackups } from './WorldBackups';

/** A backup's date as the GM reads it. */
export const backupDate = (createdAt: number): string => new Date(createdAt).toLocaleString(getLocale(), { dateStyle: 'medium', timeStyle: 'short' });

const PROBLEM_KEYS: Readonly<Record<BackupFolderProblem, MessageKey>> = {
  missing: 'worldBackup.folderMissing',
  unwritable: 'worldBackup.folderUnwritable',
  'in-atlas-folder': 'worldBackup.folderInAtlas',
};

/** What the GM is told when the backup folder cannot be used; null for any other failure. */
export function folderProblemText(error: unknown): string | null {
  if (!(error instanceof BackupFolderError)) return null;
  return t(PROBLEM_KEYS[error.problem], { folder: error.folder });
}

const REASON_KEYS: Readonly<Record<NonNullable<ListedBackup['reason']>, MessageKey>> = {
  manual: 'worldBackup.reason.manual',
  scheduled: 'worldBackup.reason.scheduled',
  'before-restore': 'worldBackup.reason.before-restore',
};

function describe(listed: ListedBackup): string {
  if (!isUnreadable(listed)) return `${t(REASON_KEYS[listed.reason])} · ${t('worldBackup.files', { count: listed.fileCount })}`;
  return listed.reason === null ? t('worldBackup.unreadableRow') : `${t(REASON_KEYS[listed.reason])} · ${t('worldBackup.unreadableRow')}`;
}

/** The line a backup is listed by: its date, or the file's name where an unreadable one gives none. */
const titleOf = (listed: ListedBackup): string => (listed.createdAt === null ? listed.name : backupDate(listed.createdAt));

/** The saved backups, newest first, to pick the one to restore. Resolves once, with the choice or null. */
class BackupPicker extends SuggestModal<ListedBackup> {
  private chosen: ListedBackup | null = null;

  constructor(app: App, private readonly backups: readonly ListedBackup[], private readonly done: (summary: ListedBackup | null) => void) {
    super(app);
    this.setPlaceholder(t('worldBackup.pickPlaceholder'));
    this.modalEl.addClass(...ATLAS_NATIVE_MODAL_CLASSES);
  }

  getSuggestions(query: string): ListedBackup[] {
    const wanted = query.trim().toLowerCase();
    return this.backups.filter((summary) => `${titleOf(summary)} ${describe(summary)}`.toLowerCase().includes(wanted));
  }

  renderSuggestion(summary: ListedBackup, el: HTMLElement): void {
    el.createDiv({ text: titleOf(summary) });
    el.createEl('small', { text: describe(summary), cls: 'setting-item-description' });
  }

  onChooseSuggestion(summary: ListedBackup): void {
    this.chosen = summary;
  }

  onClose(): void {
    super.onClose();
    // Obsidian closes the modal before it hands over the choice; the choice is read a tick later.
    window.setTimeout(() => this.done(this.chosen), 0);
  }
}

/**
 * One paragraph per kind of change; none for a kind the restore does not make. Online play's data
 * lies in a folder Obsidian does not index, so it is deleted where the visible files go to the trash.
 */
function planParagraphs(plan: RestorePlan): string[] {
  const lines: Array<[MessageKey, readonly string[]]> = [
    ['worldBackup.previewReplaced', plan.replaced],
    ['worldBackup.previewAdded', plan.added],
    ['worldBackup.previewRemoved', plan.removed.filter((path) => path !== ONLINE_DATA_PATH)],
    ['worldBackup.previewDeleted', plan.removed.filter((path) => path === ONLINE_DATA_PATH)],
  ];
  return lines.filter(([, paths]) => paths.length > 0).map(([key, paths]) => t(key, { count: paths.length, paths: formatList(paths) }));
}

/**
 * Restores a backup without a command line: the GM picks one, confirms once more when it comes from
 * another vault, sees which files it replaces, brings back and removes, and confirms; the current
 * data is saved as a backup before the restore.
 */
export async function restoreBackupFlow(app: App, backups: WorldBackups): Promise<void> {
  let list: ListedBackup[];
  try {
    list = await backups.list();
  } catch (error) {
    console.error('[Atlas] Listing the world backups failed:', error);
    showNotice(folderProblemText(error) ?? t('worldBackup.restoreFailed'));
    return;
  }
  if (list.length === 0) {
    showNotice(t('worldBackup.noBackups'));
    return;
  }
  const picked = await new Promise<ListedBackup | null>((resolve) => new BackupPicker(app, list, resolve).open());
  if (picked === null) return;
  // Read once more: it may have been mended since the list; one still unreadable is refused with nothing changed.
  try {
    const { plan, otherVault } = await backups.preview(picked.name);
    if (changesNothing(plan)) {
      showNotice(t('worldBackup.unchanged'));
      return;
    }
    if (otherVault) {
      const goOn = await new ChoiceModal<true>(app, {
        title: t('worldBackup.otherVaultTitle'),
        message: [t('worldBackup.otherVault')],
        buttons: [{ text: t('worldBackup.otherVaultConfirm'), value: true, variant: 'warning' }],
      }).prompt();
      if (goOn !== true) return;
    }
    const confirmed = await new ChoiceModal<true>(app, {
      title: t('worldBackup.previewTitle', { date: titleOf(picked) }),
      message: planParagraphs(plan),
      hint: t('worldBackup.previewHint'),
      buttons: [{ text: t('worldBackup.confirm'), value: true, variant: 'warning' }],
    }).prompt();
    if (confirmed !== true) return;
    const result = await backups.restore(picked.name);
    showNotice(result.keptAs === null ? t('worldBackup.unchanged') : t('worldBackup.restored'));
  } catch (error) {
    if (error instanceof UnreadableBackupError) {
      showNotice(t('worldBackup.unreadable'));
      return;
    }
    console.error('[Atlas] Restoring a world backup failed:', error);
    showNotice(folderProblemText(error) ?? t('worldBackup.restoreFailed'));
  }
}
