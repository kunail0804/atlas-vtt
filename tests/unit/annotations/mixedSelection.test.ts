// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InteractionController } from '../../../src/app/pixi/token-renderer/InteractionController';
import { getHistoryStore } from '../../../src/app/stores/history';
import { createInMemoryApp } from '../../mocks/inMemoryVault';
import { drawScene, type DrawScene } from '../../helpers/drawScene';

let current: DrawScene | undefined;
afterEach(() => {
  current?.destroy();
  current = undefined;
});

/**
 * The Move tool's map: a token, a pen stroke and a text, with the tokens' own drag behind the
 * drawings and texts, as `TokenRenderer` wires it (`dragSelectedTokens`).
 */
function scene(): { s: DrawScene; token: string; stroke: string; text: string } {
  const s = drawScene({
    dragTokens: (store, viewport) => {
      const controller = new InteractionController(viewport as never, store, { snapTokenCenter: (x: number, y: number) => ({ x, y }) } as never, {} as never, createInMemoryApp().app, false);
      controller.setTokenSpriteProvider((id) => {
        const entry = store.getState().objects.tokens[id];
        return entry ? { position: { x: entry.x, y: entry.y, set: vi.fn() }, getChildByLabel: () => null } as never : null;
      });
      return (event) => {
        const { selectedIds, objects } = store.getState();
        controller.handleViewportGroupDragStart(selectedIds.filter((id) => objects.tokens[id]), event);
      };
    },
  });
  current = s;
  const state = s.store.getState();
  state.setActiveTool('move');
  const token = state.addToken({ x: 700, y: 700, imagePath: 'art/fighter.png' });
  const stroke = state.addDrawing({ type: 'pen', points: [{ x: 100, y: 100 }, { x: 300, y: 100 }], color: '#aa3300', width: 6, opacity: 1 });
  const text = state.addText({ x: 100, y: 400, text: 'Texte test', fontSize: 24, fontFamily: 'Arial', color: '#ffffff' });
  state.setSelection([token]);
  getHistoryStore(s.store)!.getState().clear();
  return { s, token, stroke, text };
}

const steps = (s: DrawScene): number => getHistoryStore(s.store)!.getState().pastStates.length;

function clickOn(s: DrawScene, x: number, y: number, shift: boolean): void {
  s.press(x, y, { shift });
  s.pointer('pointerup', x, y, { shift });
  s.pointer('pointertap', x, y, { shift });
}

describe('a selection of tokens, drawings and texts', () => {
  it.each([
    ['Shift', true],
    ['Select more', false],
  ])('grows with %s on a text and a stroke, and is deleted and undone as one step', (_, shift) => {
    const { s, token, stroke, text } = scene();
    if (!shift) s.store.getState().setSelectMore(true);
    clickOn(s, 110, 410, shift);
    clickOn(s, 200, 100, shift);
    expect([...s.store.getState().selectedIds].sort()).toEqual([token, stroke, text].sort());
    s.store.getState().deleteSelected();
    const { objects } = s.store.getState();
    expect([objects.tokens[token], objects.drawings[stroke], objects.texts[text]]).toEqual([undefined, undefined, undefined]);
    expect(steps(s)).toBe(1);
    getHistoryStore(s.store)!.getState().undo();
    const back = s.store.getState().objects;
    expect([back.tokens[token], back.drawings[stroke], back.texts[text]].every(Boolean)).toBe(true);
  });

  it('takes a token\'s selected neighbour out with Shift and keeps the token', () => {
    const { s, token, text } = scene();
    clickOn(s, 110, 410, true);
    clickOn(s, 110, 410, true);
    expect(s.store.getState().selectedIds).toEqual([token]);
  });
});
