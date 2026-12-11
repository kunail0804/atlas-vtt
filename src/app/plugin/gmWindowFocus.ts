import type { WorkspaceLeaf } from 'obsidian';

/** What of Obsidian's workspace gives a leaf the focus. */
interface FocusWorkspace { setActiveLeaf(leaf: WorkspaceLeaf, params: { focus?: boolean }): void }

/**
 * Makes `leaf` Obsidian's active leaf and its window the one Obsidian opens its own windows, lists
 * and menus in (`activeWindow`, `activeDocument`: the command palette, the quick switcher, a tab's
 * menu). Obsidian moves `activeWindow` when a window gains the focus; a window that kept the focus
 * while another opened (the players' popout, moved to another screen) gains none on the next click,
 * so the players' window stayed Obsidian's active one and showed the GM's palette (#266).
 */
export function giveWindowToLeaf(workspace: FocusWorkspace, leaf: WorkspaceLeaf, win: Window): void {
  workspace.setActiveLeaf(leaf, { focus: true });
  if (activeWindow === win) return;
  window.activeWindow = win;
  window.activeDocument = win.document;
}

/** A press in a view of the main window: that window is the one Obsidian opens its UI in from now on. */
export function claimWindowOnPress(workspace: FocusWorkspace, leaf: WorkspaceLeaf, container: HTMLElement): void {
  const win = container.win;
  if (activeWindow !== win) giveWindowToLeaf(workspace, leaf, win);
}
