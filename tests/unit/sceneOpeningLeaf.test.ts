import { describe, expect, it, vi } from 'vitest';
import type { App, WorkspaceLeaf } from 'obsidian';
import { sceneOpeningLeaf } from '../../src/app/plugin/atlasLeaves';
import { ATLAS_VIEW_TYPE } from '../../src/app/atlasViewType';

/** A workspace with a note in front and, maybe, the Atlas view in another tab of the main window. */
function workspaceWith(atlasOpen: boolean): { app: App; note: WorkspaceLeaf; atlas: WorkspaceLeaf; opened: WorkspaceLeaf } {
  const rootSplit = {};
  const leaf = (type: string): WorkspaceLeaf => ({ view: { getViewType: () => type }, getContainer: () => rootSplit, detach: vi.fn() }) as unknown as WorkspaceLeaf;
  const note = leaf('markdown');
  const atlas = leaf(ATLAS_VIEW_TYPE);
  const opened = leaf('empty');
  const workspace = {
    rootSplit,
    getMostRecentLeaf: () => note,
    getLeavesOfType: (type: string) => (atlasOpen && type === ATLAS_VIEW_TYPE ? [atlas] : []),
    getLeaf: vi.fn(() => opened),
    setActiveLeaf: vi.fn(),
  };
  return { app: { workspace } as unknown as App, note, atlas, opened };
}

describe('the tab a scene opens in', () => {
  it('is the Atlas view, brought to the front, when the GM has a note in front', () => {
    const { app, note, atlas } = workspaceWith(true);
    expect(sceneOpeningLeaf(app)).toBe(atlas);
    expect(app.workspace.setActiveLeaf).toHaveBeenCalledWith(atlas, { focus: true });
    expect(app.workspace.getLeaf).not.toHaveBeenCalled();
    expect(note.detach).not.toHaveBeenCalled();
  });

  it('is the tab Obsidian opens files in while no Atlas view is open', () => {
    const { app, opened } = workspaceWith(false);
    expect(sceneOpeningLeaf(app)).toBe(opened);
    expect(app.workspace.getLeaf).toHaveBeenCalledWith(false);
    expect(app.workspace.setActiveLeaf).not.toHaveBeenCalled();
  });
});
