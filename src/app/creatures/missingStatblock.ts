import type { App } from 'obsidian';

/**
 * Whether the statblock note a token links to is gone from the vault: the one rule the asset
 * manager's badge and the token's menu on the map go by. Only what is shown changes; the link and
 * the token's values stay, since a sync tool may deliver the note later.
 */
export function statblockNoteMissing(app: App, statblockPath: string | null | undefined): boolean {
  return !!statblockPath && !app.vault.getFileByPath(statblockPath);
}
