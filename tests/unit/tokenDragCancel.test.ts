// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { InteractionController } from '../../src/app/pixi/token-renderer/InteractionController';
import { getHistoryStore } from '../../src/app/stores/history';
import type { TokenEntity } from '../../src/app/types';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const A = { x: 105, y: 105 };
const B = { x: 175, y: 105 };
const AWAY = { x: 455, y: 315 };

function token(id: string, at: { x: number; y: number }): TokenEntity {
  return { id, kind: 'token', imagePath: `${id}.png`, ...at };
}

/** A map with tokens `a` and `b` and one undo step before the drag: `a` moved to `A`. */
function createStore(): ViewAtlasStore {
  const store = createViewAtlasStore(createInMemoryApp().app, `token-drag-cancel-${Math.random()}`);
  store.setState({ persistenceEnabled: false, objects: { ...store.getState().objects, tokens: { a: token('a', { x: 35, y: 35 }), b: token('b', B) } } });
  getHistoryStore(store)!.getState().clear();
  store.getState().moveToken('a', A.x, A.y);
  return store;
}

interface Drag {
  controller: InteractionController;
  canvas: HTMLCanvasElement;
  move: (to: { x: number; y: number }) => void;
  release: (at: { x: number; y: number }) => void;
}

/** Presses on `tokenId` and drags it to `to`, without letting go. */
function startDrag(store: ViewAtlasStore, tokenId: string, to: { x: number; y: number }, altKey = false): Drag {
  const handlers = new Map<string, (event: unknown) => void>();
  const canvas = document.body.createEl('canvas');
  const viewport = {
    on: (name: string, handler: (event: unknown) => void) => handlers.set(name, handler),
    off: (name: string) => handlers.delete(name),
    toWorld: (point: { x: number; y: number }) => point,
    plugins: { pause: vi.fn(), resume: vi.fn() },
    options: { events: { domElement: canvas } },
  };
  const gridSystem = { snapTokenCenter: (x: number, y: number) => ({ x, y }) };
  const controller = new InteractionController(viewport as never, store, gridSystem as never, {} as never, createInMemoryApp().app, false);
  controller.setTokenSpriteProvider((id) => {
    const entry = store.getState().objects.tokens[id];
    return entry ? { position: { x: entry.x, y: entry.y, set: vi.fn() }, getChildByLabel: () => null } as never : null;
  });
  const from = store.getState().objects.tokens[tokenId]!;
  controller.handleViewportTokenPointerDown(tokenId, { button: 0, shiftKey: false, altKey, global: { x: from.x, y: from.y }, stopPropagation: vi.fn() } as never);
  const move = (at: { x: number; y: number }): void => handlers.get('pointermove')?.({ global: at, altKey });
  move(to);
  return { controller, canvas, move, release: (at) => handlers.get('pointerup')?.({ global: at }) };
}

const tokens = (store: ViewAtlasStore): Record<string, TokenEntity> => store.getState().objects.tokens;
const steps = (store: ViewAtlasStore): number => getHistoryStore(store)!.getState().pastStates.length;

describe('a token drag put back', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('puts the token back on Escape, leaves no step, and the release places nothing', () => {
    const store = createStore();
    const drag = startDrag(store, 'a', AWAY);
    expect(tokens(store).a).toMatchObject(AWAY);
    expect(drag.controller.cancelDrag()).toBe(true);
    expect(tokens(store).a).toMatchObject(A);
    drag.move({ x: 600, y: 600 });
    drag.release({ x: 600, y: 600 });
    expect(tokens(store).a).toMatchObject(A);
    expect(steps(store)).toBe(1);
    expect(store.getState().isDragging).toBe(false);
    getHistoryStore(store)!.getState().undo();
    expect(tokens(store).a).toMatchObject({ x: 35, y: 35 });
  });

  it('puts every token of a dragged selection back on Escape', () => {
    const store = createStore();
    store.getState().setSelection(['a', 'b']);
    const drag = startDrag(store, 'a', AWAY);
    expect(tokens(store).b).not.toMatchObject(B);
    drag.controller.cancelDrag();
    expect(tokens(store).a).toMatchObject(A);
    expect(tokens(store).b).toMatchObject(B);
    expect(steps(store)).toBe(1);
  });

  it('takes an Alt-drag\'s copies away on Escape and gives the selection back', () => {
    const store = createStore();
    store.getState().setSelection(['a']);
    const drag = startDrag(store, 'a', AWAY, true);
    expect(Object.keys(tokens(store))).toHaveLength(3);
    drag.controller.cancelDrag();
    drag.release(AWAY);
    expect(Object.keys(tokens(store)).sort()).toEqual(['a', 'b']);
    expect(tokens(store).a).toMatchObject(A);
    expect(store.getState().selectedIds).toEqual(['a']);
    expect(steps(store)).toBe(1);
  });

  it('puts the token back when the window loses focus', () => {
    const store = createStore();
    const drag = startDrag(store, 'a', AWAY);
    window.dispatchEvent(new Event('blur'));
    drag.release(AWAY);
    expect(tokens(store).a).toMatchObject(A);
    expect(steps(store)).toBe(1);
  });

  it.each(['mouse', 'touch'])('puts the token back when the browser cancels a %s pointer', (pointerType) => {
    const store = createStore();
    const drag = startDrag(store, 'a', AWAY);
    const cancel = new Event('pointercancel');
    Object.assign(cancel, { pointerType });
    drag.canvas.dispatchEvent(cancel);
    drag.release(AWAY);
    expect(tokens(store).a).toMatchObject(A);
    expect(steps(store)).toBe(1);
  });

  it('answers that there is nothing to put back without a press', () => {
    const store = createStore();
    const drag = startDrag(store, 'a', AWAY);
    drag.release(AWAY);
    expect(drag.controller.cancelDrag()).toBe(false);
    expect(tokens(store).a).toMatchObject(AWAY);
    expect(steps(store)).toBe(2);
  });
});
