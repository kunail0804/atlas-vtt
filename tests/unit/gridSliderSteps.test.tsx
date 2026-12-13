// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AtlasView } from '../../src/app/atlas-view';
import { TooltipProvider } from '../../src/app/packages/components/primitives/tooltip';
import { GridSettingsPanel } from '../../src/app/react/components/command-palette/GridSettingsPanel';
import { createViewAtlasStore, type ViewAtlasStore } from '../../src/app/storeFactory';
import { getHistoryStore } from '../../src/app/stores/history';
import { debounce } from '../../src/utils/debounce';
import { createInMemoryApp } from '../mocks/inMemoryVault';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** The grid settings page over a store, with the debounced writes the command palette gives it. */
function panel(): ViewAtlasStore {
  const { app } = createInMemoryApp({ files: {} });
  const store = createViewAtlasStore(app, `grid-sliders-${Math.random()}`);
  store.getState().setPersistenceEnabled(false);
  store.getState().setGrid({ ...store.getState().grid!, opacity: 0.5, lineWidth: 1 });
  getHistoryStore(store)!.getState().clear();
  const view = { app, atlasStore: store } as unknown as AtlasView;
  const write = (key: 'opacity' | 'lineWidth') => debounce((value: number) => store.getState().setGrid({ ...store.getState().grid!, [key]: value }), 100);
  function Page(): React.ReactElement {
    const [opacity, setOpacity] = React.useState(0.5);
    const [lineWidth, setLineWidth] = React.useState(1);
    const opacityWrite = React.useMemo(() => write('opacity'), []);
    const lineWidthWrite = React.useMemo(() => write('lineWidth'), []);
    return (
      <TooltipProvider>
        <GridSettingsPanel view={view} localOpacity={opacity} setLocalOpacity={setOpacity} localLineWidth={lineWidth} setLocalLineWidth={setLineWidth}
          localGridVisible setLocalGridVisible={() => undefined} localSnapToGrid setLocalSnapToGrid={() => undefined}
          debouncedOpacityUpdate={opacityWrite} debouncedLineWidthUpdate={lineWidthWrite} />
      </TooltipProvider>
    );
  }
  render(<Page />);
  return store;
}

const steps = (store: ViewAtlasStore): number => getHistoryStore(store)!.getState().pastStates.length;
const thumb = (name: string): HTMLElement => screen.getByRole('slider', { name });

/** A drag of a slider as the store sees it: a press, values passed through, the release on the window, and the debounce's delay after it. */
function drag(name: string, keys: number): void {
  // jsdom has no pointer capture, which the slider takes on a press.
  Object.assign(Element.prototype, { setPointerCapture: () => undefined, releasePointerCapture: () => undefined, hasPointerCapture: () => false });
  act(() => {
    fireEvent.pointerDown(thumb(name).closest('.atlas-setting-slider')!, { pointerId: 1, button: 0 });
  });
  // The values a drag passes through, each written by the slider as it moves.
  for (let press = 0; press < keys; press++) {
    act(() => {
      fireEvent.keyDown(thumb(name), { key: 'ArrowRight' });
      vi.advanceTimersByTime(150);
    });
  }
  act(() => {
    window.dispatchEvent(new Event('pointerup'));
    vi.advanceTimersByTime(150);
  });
}

// The test of 0.19.0 took six undos to take one drag of the grid's opacity back (#259).
describe('a slider of the grid settings', () => {
  it('is one undo step for a whole drag of the opacity, undone and redone whole', () => {
    vi.useFakeTimers();
    const store = panel();
    // jsdom lays the slider out with no width: the press puts it at its least, and the drag goes on from there.
    drag('Opacity', 8);
    const dragged = store.getState().grid!.opacity;
    expect(dragged).toBeCloseTo(0.4);
    expect(steps(store)).toBe(1);
    act(() => getHistoryStore(store)!.getState().undo());
    expect(store.getState().grid!.opacity).toBeCloseTo(0.5);
    act(() => getHistoryStore(store)!.getState().redo());
    expect(store.getState().grid!.opacity).toBeCloseTo(dragged);
  });

  it('is one undo step for a whole drag of the line width', () => {
    vi.useFakeTimers();
    const store = panel();
    drag('Line width', 5);
    expect(store.getState().grid!.lineWidth).toBeCloseTo(3);
    expect(steps(store)).toBe(1);
    act(() => getHistoryStore(store)!.getState().undo());
    expect(store.getState().grid!.lineWidth).toBeCloseTo(1);
  });

  it('is one undo step for each arrow key pressed on it', () => {
    vi.useFakeTimers();
    const store = panel();
    act(() => fireEvent.keyDown(thumb('Opacity'), { key: 'ArrowRight' }));
    act(() => fireEvent.keyDown(thumb('Opacity'), { key: 'ArrowRight' }));
    act(() => vi.advanceTimersByTime(150));
    expect(store.getState().grid!.opacity).toBeCloseTo(0.6);
    expect(steps(store)).toBe(2);
  });
});
