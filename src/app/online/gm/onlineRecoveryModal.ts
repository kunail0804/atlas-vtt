import type { App } from 'obsidian';
import { formatList, t } from '../../i18n';
import { ChoiceModal, type ChoiceModalButton } from '../../plugin/ChoiceModal';
import type { OnlineSalvage } from './onlineDataSalvage';

/** Repair writes what was read in place of the unreadable file; discard starts without it. */
export type OnlineRecoveryChoice = 'repair' | 'discard';

/**
 * The recovery screen for online play's data: what was read, what was lost, where the raw file is
 * kept, then repair or discard. Repair is offered only where something was read.
 */
export function askOnlineRecovery(app: App, salvage: OnlineSalvage, copyPath: string): Promise<OnlineRecoveryChoice | null> {
  const message = [
    t('online.data.recoverIntro', { path: copyPath }),
    salvage.recovered.length > 0 ? t('online.data.recovered', { parts: formatList(salvage.recovered) }) : t('online.data.nothingRecovered'),
    ...(salvage.lost.length > 0 ? [t('online.data.lost', { parts: formatList(salvage.lost) })] : []),
  ];
  const buttons: ChoiceModalButton<OnlineRecoveryChoice>[] = [
    ...(salvage.recovered.length > 0 ? [{ text: t('online.data.repair'), value: 'repair' as const, variant: 'cta' as const }] : []),
    { text: t('online.data.discard'), value: 'discard', variant: 'warning' },
  ];
  return new ChoiceModal<OnlineRecoveryChoice>(app, { title: t('online.data.recoverTitle'), message, hint: t('online.data.recoverHint'), buttons }).prompt();
}
