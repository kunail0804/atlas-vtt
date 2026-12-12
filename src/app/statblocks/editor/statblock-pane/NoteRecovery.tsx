import React, { useMemo } from 'react';
import type { App } from 'obsidian';
import type { StatblockTemplate } from '../../model/templateTypes';
import type { FieldRecord } from '../../values/fieldValues';
import { NoteFieldWriter } from '../../notes/NoteFieldWriter';
import { NoteSource } from '../../notes/noteSource';
import type { RestHost } from './paneRest';
import { RecoveryButtons } from './PaneRecovery';
import { usePaneRecovery } from './usePaneRecovery';

/** A rest taken from a card outside the pane: the note's values as the vault holds them at the press, written straight into the note. */
function noteRestHost(app: App, notePath: string): RestHost {
  return {
    app,
    notePath,
    get record(): FieldRecord {
      return NoteSource.forApp(app).read(notePath).frontmatter ?? {};
    },
    write: async (_field, patches) => {
      await NoteFieldWriter.forApp(app).write(notePath, patches);
    },
  };
}

/**
 * The recovery buttons of a player character's card drawn outside its note's pane (the DM screen):
 * the pane's own buttons and rests (`usePaneRecovery`, `takeRest`), shown on the same terms, only
 * for a player character's note whose template has buttons.
 */
export function NoteRecovery({ app, notePath, template }: { app: App; notePath: string; template: StatblockTemplate }): React.JSX.Element | null {
  const recovery = usePaneRecovery(app, notePath, template);
  const host = useMemo(() => noteRestHost(app, notePath), [app, notePath]);
  return recovery ? <RecoveryButtons recovery={recovery} host={host} writable /> : null;
}
