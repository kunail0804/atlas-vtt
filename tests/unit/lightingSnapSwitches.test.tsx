// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { LightingToolBar } from '../../src/app/packages/components/toolbar/LightingToolBar';
import { AtlasUIContext, type AtlasUIContextValue } from '../../src/app/react/root/AtlasUIContext';
import { ViewStoreProvider } from '../../src/app/react/ViewStoreContext';
import { createViewAtlasStore } from '../../src/app/storeFactory';
import { createInMemoryApp } from '../mocks/inMemoryVault';

const ui = { app: undefined, view: null, pixiApp: null, renderer: null } as unknown as AtlasUIContextValue;

afterEach(cleanup);

function lightingTool(): ReturnType<typeof createViewAtlasStore> {
  const store = createViewAtlasStore(createInMemoryApp({ files: {} }).app, `snap-switches-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  store.getState().setActiveTool('wall');
  render(<AtlasUIContext.Provider value={ui}><ViewStoreProvider store={store}><LightingToolBar /></ViewStoreProvider></AtlasUIContext.Provider>);
  return store;
}

// The test of 0.19.0 took the walls' magnet for a grid snap (#249).
describe('the lighting tool\'s magnets', () => {
  it('say in walls mode that they snap to wall ends, not to the grid', async () => {
    const store = lightingTool();
    act(() => screen.getByRole('button', { name: 'Draw walls' }).click());
    expect(store.getState().lightingTool.mode).toBe('draw');
    const magnet = await screen.findByRole('button', { name: 'Snap to wall ends' });
    expect(magnet.getAttribute('aria-disabled')).not.toBe('true');
    await act(async () => magnet.focus());
    expect((await screen.findAllByText('Wall ends, zone corners and a light\'s handles. Walls never snap to the grid.')).length).toBeGreaterThan(0);
  });

  it('are greyed in rooms mode on a map without a square grid, and say why', async () => {
    const store = lightingTool();
    act(() => {
      store.getState().setGrid({ ...store.getState().grid, type: 'hex-vertical' });
      store.getState().setLightingTool({ mode: 'rooms' });
    });
    const magnet = screen.getByRole('button', { name: 'Snap' });
    expect(magnet.getAttribute('aria-disabled')).toBe('true');
    await act(async () => magnet.focus());
    expect((await screen.findAllByText('A room snaps to a square grid.')).length).toBeGreaterThan(0);
  });
});
