// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { App, WorkspaceLeaf } from 'obsidian';
import { claimWindowOnPress } from '../../src/app/plugin/gmWindowFocus';

const scene = { tabId: 'tab-1', filePath: 'maps/cave.atlasmap' };
vi.mock('../../src/app/platform/desktopOnly', () => ({ isDesktopApp: (): boolean => true }));
vi.mock('../../src/app/services/presentedScene', async (original) => ({
  ...(await original<object>()),
  presentedSceneOf: () => ({ get: () => scene }),
}));

/** A second window as Obsidian's popouts are: a document of its own. */
const popout = { document: document.implementation.createHTMLDocument('Players') } as unknown as Window;

interface FakeWorkspace {
  rootSplit: object;
  active: WorkspaceLeaf | null;
  setActiveLeaf: (leaf: WorkspaceLeaf, params?: { focus?: boolean }) => void;
  getMostRecentLeaf: () => WorkspaceLeaf | null;
}

/**
 * Obsidian's workspace as far as the players' window touches it: opening the popout makes its leaf
 * the active one and its window `activeWindow`, which Obsidian moves on a window's focus alone.
 */
function workspaceWith(gm: WorkspaceLeaf): FakeWorkspace {
  const workspace: FakeWorkspace = {
    rootSplit: {},
    active: gm,
    setActiveLeaf(leaf) { workspace.active = leaf; },
    getMostRecentLeaf: () => gm,
  };
  return workspace;
}

function leafIn(win: Window): WorkspaceLeaf {
  const containerEl = win.document.createElement('div');
  Object.defineProperty(containerEl, 'win', { value: win });
  return { view: { containerEl } } as unknown as WorkspaceLeaf;
}

const playerLeaf = leafIn(popout);
const { PlayerWindowService } = await import('../../src/app/services/PlayerWindowService');
const { openPlayerWindow } = await import('../../src/app/services/PlayerWindowPresenter');

afterEach(() => {
  window.activeWindow = window;
  window.activeDocument = document;
  vi.restoreAllMocks();
});

// The players' popout took Obsidian's focus, and the GM's palette opened on the players' screen (#266).
describe('the GM keeps the hand while the players\' window is open', () => {
  it('gives the active leaf and window back to the GM once the players\' window has opened', async () => {
    const gm = leafIn(window);
    const workspace = workspaceWith(gm);
    vi.spyOn(PlayerWindowService, 'openLeaf').mockImplementation(async () => {
      workspace.active = playerLeaf;
      window.activeWindow = popout;
      window.activeDocument = popout.document;
      return null;
    });
    await openPlayerWindow({ workspace } as unknown as App);
    expect(PlayerWindowService.openLeaf).toHaveBeenCalledOnce();
    expect(workspace.active).toBe(gm);
    expect(activeWindow).toBe(window);
    expect(activeDocument).toBe(document);
  });

  it('makes the main window Obsidian\'s active one again when the GM presses on the map', () => {
    const gm = leafIn(window);
    const workspace = workspaceWith(gm);
    workspace.active = playerLeaf;
    window.activeWindow = popout;
    window.activeDocument = popout.document;
    claimWindowOnPress(workspace, gm, gm.view.containerEl);
    expect(workspace.active).toBe(gm);
    expect(activeWindow).toBe(window);
    expect(activeDocument).toBe(document);
  });

  it('leaves a single window as it is', () => {
    const gm = leafIn(window);
    const workspace = workspaceWith(gm);
    const setActiveLeaf = vi.spyOn(workspace, 'setActiveLeaf');
    claimWindowOnPress(workspace, gm, gm.view.containerEl);
    expect(setActiveLeaf).not.toHaveBeenCalled();
    expect(activeWindow).toBe(window);
  });
});
