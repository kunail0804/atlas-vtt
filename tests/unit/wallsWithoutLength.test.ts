// @vitest-environment jsdom
import type { EventSystem } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { afterEach, describe, expect, it } from 'vitest';
import { WallEditor } from '../../src/app/pixi/lighting/WallEditor';
import { WallTool } from '../../src/app/tools/WallTool';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { getHistoryStore } from '../../src/app/stores/history';
import { EventEmitter } from '../../src/app/utils/typedEmitter';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const done of cleanups.reverse()) done();
  cleanups = [];
});

/** The lighting tool in Draw walls on a store of its own, its layer shown as the lighting controller shows it. */
function wallScene(mode: 'freeform' | 'point-to-point'): { store: ViewAtlasStore; editor: WallEditor; bus: EventEmitter } {
  const restoreGraphics = stubJsdomGraphics();
  const viewport = new Viewport({ screenWidth: 800, screenHeight: 600, events: { domElement: document.createElement('canvas') } as unknown as EventSystem });
  const store = createViewAtlasStore(createInMemoryApp({ files: {} }).app, `walls-without-length-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  store.getState().setActiveTool('wall');
  const bus = new EventEmitter();
  const editor = new WallEditor(viewport, store, bus, () => undefined, () => []);
  editor.layer.visible = true;
  editor.afterVisibilityChange();
  bus.emit('wall-mode-changed', mode);
  getHistoryStore(store)!.getState().clear();
  cleanups.push(() => {
    editor.destroy();
    viewport.destroy();
    restoreGraphics();
  });
  return { store, editor, bus };
}

const walls = (store: ViewAtlasStore): number => Object.keys(store.getState().objects.walls).length;
const steps = (store: ViewAtlasStore): number => getHistoryStore(store)!.getState().pastStates.length;

describe('a freehand click', () => {
  it('leaves no wall and no undo step', () => {
    const { store, editor } = wallScene('freeform');
    editor.pointerDown({ x: 300, y: 300 }, false, false);
    editor.pointerUp();
    expect(walls(store)).toBe(0);
    expect(steps(store)).toBe(0);
  });

  it('as a stroke still becomes walls, in one undo step', () => {
    const { store, editor } = wallScene('freeform');
    editor.pointerDown({ x: 300, y: 300 }, false, false);
    for (const x of [320, 360, 400]) editor.pointerMove({ x, y: 300 });
    editor.pointerMove({ x: 400, y: 380 });
    editor.pointerUp();
    expect(walls(store)).toBeGreaterThan(0);
    expect(steps(store)).toBe(1);
  });
});

describe('the wall tool', () => {
  it('emits no segment for a freehand stroke that never left its point', () => {
    const bus = new EventEmitter();
    const segments: unknown[] = [];
    bus.on('wall-segment-created', (segment: unknown) => segments.push(segment));
    const tool = new WallTool(bus);
    tool.startFreeform(10, 10);
    tool.addFreeformPoint(10, 10);
    tool.finishFreeform();
    expect(segments).toEqual([]);
    tool.startFreeform(10, 10);
    tool.addFreeformPoint(12, 10);
    tool.finishFreeform();
    expect(segments).toHaveLength(1);
  });

  it('places no corner on the last one in a chain: a double click in place makes no wall', () => {
    const bus = new EventEmitter();
    const segments: unknown[] = [];
    bus.on('wall-segment-created', (segment: unknown) => segments.push(segment));
    const tool = new WallTool(bus);
    tool.addVertex(0, 0, true);
    tool.addVertex(100, 0, true);
    tool.addVertex(100, 0, true);
    expect(segments).toHaveLength(1);
    expect(tool.getCurrentChain()).toHaveLength(2);
  });
});

describe('a wall without length a map already holds', () => {
  it('is selected by a click on it and deleted with Delete', () => {
    const { store, editor } = wallScene('freeform');
    const id = store.getState().addWall({ type: 'wall', p1: { x: 300, y: 300 }, p2: { x: 300, y: 300 }, closed: true });
    editor.pointerDown({ x: 300, y: 300 }, false, false);
    editor.pointerUp();
    editor.handleDelete();
    expect(store.getState().objects.walls[id]).toBeUndefined();
  });
});
