// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import type { EventSystem } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { afterEach, describe, expect, it } from 'vitest';
import { WallEditor } from '../../src/app/pixi/lighting/WallEditor';
import { openShapeOf, takeBackPoint } from '../../src/app/pixi/utils/openShape';
import { OpenShapeStrip } from '../../src/app/react/components/OpenShapeStrip';
import { AtlasUIContext, type AtlasUIContextValue } from '../../src/app/react/root/AtlasUIContext';
import { ViewStoreProvider } from '../../src/app/react/ViewStoreContext';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { getHistoryStore } from '../../src/app/stores/history';
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';
import { drawScene, type DrawScene } from '../helpers/drawScene';

let cleanups: (() => void)[] = [];
afterEach(() => {
  cleanup();
  for (const done of cleanups.reverse()) done();
  cleanups = [];
});

/** The lighting tool in Draw walls, point to point, on a store of its own. */
function wallScene(): { store: ViewAtlasStore; editor: WallEditor } {
  const restoreGraphics = stubJsdomGraphics();
  const viewport = new Viewport({ screenWidth: 800, screenHeight: 600, events: { domElement: document.createElement('canvas') } as unknown as EventSystem });
  const store = createViewAtlasStore(createInMemoryApp({ files: {} }).app, `open-shape-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  store.getState().setActiveTool('wall');
  const editor = new WallEditor(viewport, store, new EventEmitter(), () => undefined, () => []);
  // The lighting controller shows the editor's layer with the tool.
  editor.layer.visible = true;
  editor.afterVisibilityChange();
  cleanups.push(() => {
    editor.destroy();
    viewport.destroy();
    restoreGraphics();
  });
  return { store, editor };
}

/** A click of the wall tool: Shift keeps the chain going. */
function corner(editor: WallEditor, x: number, y: number): void {
  editor.pointerDown({ x, y }, true, false, true);
  editor.pointerUp();
}

const walls = (store: ViewAtlasStore): number => Object.keys(store.getState().objects.walls).length;
const steps = (store: ViewAtlasStore): number => getHistoryStore(store)!.getState().pastStates.length;

describe('Backspace while a shape is placed point by point', () => {
  it('takes a wall chain\'s last corner back, and the chain goes on as one undo step', () => {
    const { store, editor } = wallScene();
    corner(editor, 0, 0);
    corner(editor, 200, 0);
    corner(editor, 200, 200);
    expect(walls(store)).toBe(2);
    expect(takeBackPoint(openShapeOf(store))).toBe(true);
    expect(walls(store)).toBe(1);
    corner(editor, 0, 200);
    expect(walls(store)).toBe(2);
    openShapeOf(store).finish();
    expect(walls(store)).toBe(2);
    expect(steps(store)).toBe(1);
    getHistoryStore(store)!.getState().undo();
    expect(walls(store)).toBe(0);
  });

  it('is left to the selection when no shape is under way', () => {
    const { store } = wallScene();
    expect(takeBackPoint(openShapeOf(store))).toBe(false);
  });

  it('takes a line\'s last point back the same way', () => {
    const s: DrawScene = drawScene();
    cleanups.push(() => s.destroy());
    s.tool({ mode: 'line', color: '#e93147' });
    s.click(105, 105);
    s.click(315, 105);
    s.click(315, 315);
    expect(openShapeOf(s.store).state?.canGoBack).toBe(true);
    takeBackPoint(openShapeOf(s.store));
    s.click(525, 105);
    s.key('Enter');
    const [line] = s.drawings();
    expect(line!.points.map(({ x, y }) => [x, y])).toEqual([[105, 105], [315, 105], [525, 105]]);
  });
});

describe('the strip of a shape under way', () => {
  it('shows under a mouse, and Undo point takes the wall chain\'s last corner back', async () => {
    const { store, editor } = wallScene();
    const ui = { app: undefined, view: null, pixiApp: null, renderer: null } as unknown as AtlasUIContextValue;
    render(<AtlasUIContext.Provider value={ui}><ViewStoreProvider store={store}><OpenShapeStrip /></ViewStoreProvider></AtlasUIContext.Provider>);
    act(() => {
      corner(editor, 0, 0);
      corner(editor, 200, 0);
      corner(editor, 200, 200);
    });
    const undo = await screen.findByRole('button', { name: 'Undo point' });
    act(() => undo.click());
    expect(walls(store)).toBe(1);
  });
});
