// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '../../src/app/packages/components/primitives/tooltip';
import { LightingToolGroup } from '../../src/app/packages/components/toolbar/LightingToolGroup';
import { stepBrush } from '../../src/app/packages/components/toolbar/useToolbarHotkeys';
import { AtlasUIContext, type AtlasUIContextValue } from '../../src/app/react/root/AtlasUIContext';
import { ViewStoreProvider } from '../../src/app/react/ViewStoreContext';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { ROOM_BRUSH_SIZES } from '../../src/app/stores/roomsSlice';
import { createInMemoryApp } from '../mocks/inMemoryVault';

afterEach(cleanup);

function lightingTool(): ViewAtlasStore {
  const store = createViewAtlasStore(createInMemoryApp({ files: {} }).app, `room-brush-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  store.getState().setActiveTool('wall');
  store.getState().setLightingTool({ mode: 'rooms' });
  return store;
}

describe('the , and . keys with the lighting tool', () => {
  it('step the rooms brush while it is the shape in hand, and leave the fog brush alone', () => {
    const store = lightingTool();
    store.getState().setRoomTool({ shape: 'brush', brushSize: 50 });
    const fog = store.getState().fogTool.brushSize;
    stepBrush(store.getState(), 1, false);
    expect(store.getState().roomTool.brushSize).toBeGreaterThan(50);
    stepBrush(store.getState(), -1, false);
    stepBrush(store.getState(), -1, false);
    expect(store.getState().roomTool.brushSize).toBeLessThan(50);
    expect(store.getState().fogTool.brushSize).toBe(fog);
  });

  it('keep the rooms brush within its limits', () => {
    const store = lightingTool();
    store.getState().setRoomTool({ shape: 'brush', brushSize: ROOM_BRUSH_SIZES.max });
    stepBrush(store.getState(), 1, false);
    expect(store.getState().roomTool.brushSize).toBe(ROOM_BRUSH_SIZES.max);
  });

  it('step nothing with another shape of the rooms mode', () => {
    const store = lightingTool();
    store.getState().setRoomTool({ shape: 'rectangle', brushSize: 50 });
    stepBrush(store.getState(), 1, false);
    expect(store.getState().roomTool.brushSize).toBe(50);
  });

  it('step the explored memory\'s brush in its mode', () => {
    const store = lightingTool();
    store.getState().setLightingTool({ mode: 'explored-memory' });
    const before = store.getState().exploredBrush.brushSize;
    stepBrush(store.getState(), 1, false);
    expect(store.getState().exploredBrush.brushSize).toBeGreaterThan(before);
  });
});

describe('the lighting tool\'s menu in the rooms mode', () => {
  const ui = { app: undefined, view: null, pixiApp: null, renderer: null } as unknown as AtlasUIContextValue;
  const menu = (store: ViewAtlasStore): void => {
    render(<AtlasUIContext.Provider value={ui}><ViewStoreProvider store={store}>
      <TooltipProvider><LightingToolGroup activeTool="wall" selectTool={() => undefined} menuOpen toggleMenu={() => undefined} closeMenu={() => undefined} /></TooltipProvider>
    </ViewStoreProvider></AtlasUIContext.Provider>);
  };

  it('holds the brush size, disabled until the brush is the shape', () => {
    const store = lightingTool();
    store.getState().setRoomTool({ shape: 'rectangle' });
    menu(store);
    const slider = screen.getByRole('slider', { name: 'Brush size' });
    expect(slider.hasAttribute('data-disabled')).toBe(true);
  });

  it('lets the brush size be set with the brush', () => {
    const store = lightingTool();
    store.getState().setRoomTool({ shape: 'brush' });
    menu(store);
    const slider = screen.getByRole('slider', { name: 'Brush size' });
    expect(slider.hasAttribute('data-disabled')).toBe(false);
  });
});
