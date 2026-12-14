import {
  BACKUP_FORMAT, backupName, backupText, changesNothing, newestFirst, planRestore, readBackup, readBackupName, sameFiles,
  type BackupReason, type RestorePlan, type WorldBackup,
} from './worldBackupArchive';
import type { BackupFolder } from './backupFolder';
import type { WorldVault } from './worldVault';

/** Scheduled backups kept; older ones go. Backups the GM made and those a restore made stay until the GM removes them. */
export const KEPT_SCHEDULED_BACKUPS = 10;

/** A saved backup as the list shows it. */
export interface BackupSummary {
  readonly name: string;
  readonly createdAt: number;
  readonly reason: BackupReason;
  readonly fileCount: number;
}

/**
 * A file of the backup folder that cannot be read (a copy cut short, a damaged disk or sync): listed
 * so the GM sees it, with what its name says when Atlas named it. Restoring it changes nothing.
 */
export interface UnreadableBackupSummary {
  readonly name: string;
  readonly unreadable: true;
  readonly createdAt: number | null;
  readonly reason: BackupReason | null;
}

export type ListedBackup = BackupSummary | UnreadableBackupSummary;

export const isUnreadable = (listed: ListedBackup): listed is UnreadableBackupSummary => 'unreadable' in listed;

/** What restoring a backup would do now, and whether the backup comes from another vault (or does not say). */
export interface RestorePreview {
  readonly plan: RestorePlan;
  readonly otherVault: boolean;
}

/** What `restore` did: the plan it followed, and the backup that keeps the data it replaced (null when it changed nothing). */
export interface RestoreResult {
  readonly plan: RestorePlan;
  readonly keptAs: string | null;
}

export interface WorldBackupsDeps {
  readonly vault: WorldVault;
  /** This vault's id, written into every backup, so a backup of another vault is told apart. */
  readonly vaultId: string;
  /** The folder backups go to and are listed from, asked anew for every operation, so a change of folder holds at once. */
  readonly folder: () => BackupFolder;
  readonly now: () => number;
  /** Settles once every pending write of the world data is on disk, so a backup holds it. */
  readonly settle: () => Promise<void>;
  /**
   * Runs `work` while nothing else writes the world data (online play is switched off for it and
   * back on after), so what a restore writes is not saved over by what was held in memory.
   */
  readonly quiet: <T>(work: () => Promise<T>) => Promise<T>;
  /** Reads again, once a restore wrote the world data, what Atlas holds of it in memory beyond online play. */
  readonly reload: () => Promise<void>;
}

/** A backup that cannot be restored: unreadable, of another format, or naming a file outside the world data. */
export class UnreadableBackupError extends Error {
  constructor(readonly backupName: string) {
    super(`The world backup ${backupName} cannot be read.`);
  }
}

/**
 * Backs the world data up (online play's data and every world's files) and puts a backup back.
 * A restore first saves the data it replaces as a backup of its own, so a restore can be undone.
 */
export class WorldBackups {
  constructor(private readonly deps: WorldBackupsDeps) {}

  /**
   * Saves the world data as a backup; null when there is nothing to save, or for a scheduled backup
   * when the newest backup already holds exactly this data.
   */
  async create(reason: BackupReason): Promise<BackupSummary | null> {
    const folder = this.deps.folder();
    await this.deps.settle();
    return this.save(folder, reason, await this.deps.vault.readWorld());
  }

  /** The saved backups, newest first; a file that is no backup is left out. */
  /** The backups of the folder, newest first; those that cannot be read are listed too, after the dated ones where their name gives no date. */
  async list(): Promise<ListedBackup[]> {
    const folder = this.deps.folder();
    const listed: ListedBackup[] = [];
    for (const name of await folder.names()) {
      const backup = await this.read(folder, name).catch(() => null);
      listed.push(backup === null ? unreadableSummary(name) : summaryOf(name, backup));
    }
    const time = (entry: ListedBackup): number => entry.createdAt ?? -Infinity;
    return listed.sort((a, b) => time(b) - time(a) || b.name.localeCompare(a.name));
  }

  /** What restoring the backup `name` would change now. */
  async preview(name: string): Promise<RestorePreview> {
    const backup = await this.readOrThrow(this.deps.folder(), name);
    await this.deps.settle();
    return { plan: planRestore(await this.deps.vault.readWorld(), backup), otherVault: backup.vaultId !== this.deps.vaultId };
  }

  /**
   * Puts the backup `name` back: every file of the world data becomes what the backup holds, and
   * files the backup did not hold go. The data it replaces is saved first; nothing is written when
   * that save fails.
   */
  async restore(name: string): Promise<RestoreResult> {
    const folder = this.deps.folder();
    const backup = await this.readOrThrow(folder, name);
    return this.deps.quiet(async () => {
      await this.deps.settle();
      const current = await this.deps.vault.readWorld();
      const plan = planRestore(current, backup);
      if (changesNothing(plan)) return { plan, keptAs: null };
      const kept = await this.save(folder, 'before-restore', current, true);
      if (kept === null) throw new Error('The world data could not be saved before the restore.');
      try {
        for (const path of [...plan.replaced, ...plan.added]) await this.deps.vault.writeWorld(path, backup.files[path] ?? '');
        for (const path of plan.removed) await this.deps.vault.removeWorld(path);
      } finally {
        // Even a restore cut short has written files, which must not be saved over from memory.
        await this.deps.reload();
      }
      return { plan, keptAs: kept.name };
    });
  }

  /** The time the newest backup was made, or null when there is none; reads only as far as the first readable backup. */
  async newestAt(): Promise<number | null> {
    const folder = this.deps.folder();
    for (const name of newestFirst(await folder.names())) {
      const backup = await this.read(folder, name).catch(() => null);
      if (backup !== null) return backup.createdAt;
    }
    return null;
  }

  /**
   * Writes `files` as a backup. The folder is listed once; a scheduled backup reads only the newest
   * backup to compare, and older scheduled ones are pruned by their names, without reading them.
   */
  private async save(folder: BackupFolder, reason: BackupReason, files: Record<string, string>, always = false): Promise<BackupSummary | null> {
    if (!always && Object.keys(files).length === 0) return null;
    const names = await folder.names();
    if (reason === 'scheduled' && (await this.newestHolds(folder, names, files))) return null;
    const backup: WorldBackup = { format: BACKUP_FORMAT, createdAt: this.deps.now(), reason, vaultId: this.deps.vaultId, files };
    const name = freeName(names, backup);
    await folder.write(name, backupText(backup));
    if (reason === 'scheduled') await pruneScheduled(folder, [...names, name]);
    return summaryOf(name, backup);
  }

  private async newestHolds(folder: BackupFolder, names: readonly string[], files: Record<string, string>): Promise<boolean> {
    const [newest] = newestFirst(names);
    if (newest === undefined) return false;
    const backup = await this.read(folder, newest).catch(() => null);
    return backup !== null && sameFiles(backup.files, files);
  }

  private async read(folder: BackupFolder, name: string): Promise<WorldBackup | null> {
    return readBackup(await folder.read(name));
  }

  private async readOrThrow(folder: BackupFolder, name: string): Promise<WorldBackup> {
    const backup = await this.read(folder, name).catch(() => null);
    if (backup === null) throw new UnreadableBackupError(name);
    return backup;
  }
}

/** The backup's name; two made in the same millisecond take a number. */
function freeName(names: readonly string[], backup: WorldBackup): string {
  const taken = new Set(names);
  let n = 1;
  while (taken.has(backupName(backup.createdAt, backup.reason, n))) n += 1;
  return backupName(backup.createdAt, backup.reason, n);
}

/** Removes the scheduled backups beyond the newest `KEPT_SCHEDULED_BACKUPS`, as their names date them. */
async function pruneScheduled(folder: BackupFolder, names: readonly string[]): Promise<void> {
  const scheduled = newestFirst(names).filter((name) => readBackupName(name)?.reason === 'scheduled');
  for (const old of scheduled.slice(KEPT_SCHEDULED_BACKUPS)) await folder.remove(old);
}

function unreadableSummary(name: string): UnreadableBackupSummary {
  const parts = readBackupName(name);
  return { name, unreadable: true, createdAt: parts?.createdAt ?? null, reason: parts?.reason ?? null };
}

const summaryOf = (name: string, backup: WorldBackup): BackupSummary => ({
  name, createdAt: backup.createdAt, reason: backup.reason, fileCount: Object.keys(backup.files).length,
});
