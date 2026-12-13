// @vitest-environment jsdom
import type { EventSystem, Graphics } from 'pixi.js';
import { Viewport } from 'pixi-viewport';
import { afterEach, describe, expect, it } from 'vitest';
import { LightMarkers } from '../../src/app/pixi/lighting/LightMarkers';
import { lightMarkerLook } from '../../src/app/pixi/lighting/lightMarker';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import type { LightSource } from '../../src/app/types/lightingTypes';
import { createInMemoryApp } from '../mocks/inMemoryVault';
import { stubJsdomGraphics } from '../mocks/jsdomGraphics';

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

const LAMP = { id: 'lamp', kind: 'light', x: 100, y: 100, emission: { bright: 10, dim: 20, color: '#ffcc66', intensity: 1, animation: 'none' } } as unknown as LightSource;
const THEME = { background: 0x202020, stroke: 0xdddddd, accent: 0x8a5cf5 };

describe('the marker of a light no player sees', () => {
  it('fades its glyph, and only that light\'s', () => {
    const state = { hovered: false, selected: false, dragging: false };
    expect(lightMarkerLook(LAMP, { ...state, unseen: true }, THEME as never)).toMatchObject({ unseen: true, glyphAlpha: 0.6 });
    expect(lightMarkerLook(LAMP, state, THEME as never)).toMatchObject({ unseen: false, glyphAlpha: 1 });
  });

  it('is struck through on the map, and the stroke goes once a player sees it again', () => {
    const restore = stubJsdomGraphics();
    const viewport = new Viewport({ screenWidth: 800, screenHeight: 600, events: { domElement: document.createElement('canvas') } as unknown as EventSystem });
    const store = createViewAtlasStore(createInMemoryApp({ files: {} }).app, `light-unseen-${Math.random()}`);
    store.getState().setPersistenceEnabled(false);
    store.setState({ lighting: { enabled: true, ambient: 0 }, objects: { ...store.getState().objects, lights: { lamp: LAMP } } });
    const markers = new LightMarkers(viewport, store);
    cleanup = () => {
      markers.destroy();
      viewport.destroy();
      restore();
    };
    const marker = (): { children: unknown[] } => markers.view.children[0] as unknown as { children: unknown[] };
    const strokes = (): number => (marker().children.slice(1) as Graphics[]).filter((child) => (child as { label?: string }).label !== 'glyph' && 'context' in child && child.context.instructions.length > 0).length;
    expect(strokes()).toBe(0);
    markers.setUnseen(new Set(['lamp']));
    expect(strokes()).toBe(1);
    markers.setUnseen(new Set());
    expect(strokes()).toBe(0);
  });
});
