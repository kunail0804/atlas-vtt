// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlacementHint } from '../../src/app/react/components/PlacementHint';
import { AtlasUIContext, type AtlasUIContextValue } from '../../src/app/react/root/AtlasUIContext';
import { cheatSheetSections } from '../../src/app/keyboard/cheatSheetSections';
import { DEFAULT_MAP_HOTKEYS } from '../../src/app/keyboard/mapHotkeys';

afterEach(cleanup);

/** Tokens in the GM's hand, as `PlacementHand` holds them for the UI. */
function hand(size: number): { size: number; oneByOne: boolean; subscribe: () => () => void; setOneByOne: ReturnType<typeof vi.fn>; cycle: ReturnType<typeof vi.fn>; done: ReturnType<typeof vi.fn> } {
  const held = { size, oneByOne: false, subscribe: () => () => undefined, setOneByOne: vi.fn(), cycle: vi.fn(), done: vi.fn() };
  held.setOneByOne.mockImplementation((on: boolean) => { held.oneByOne = on; });
  return held;
}

function hint(held: ReturnType<typeof hand>): void {
  const ui = { app: undefined, view: null, pixiApp: null, renderer: { placementHand: held } } as unknown as AtlasUIContextValue;
  render(<AtlasUIContext.Provider value={ui}><PlacementHint /></AtlasUIContext.Provider>);
}

// The test of 0.19.0 found no way to pick the next token with a mouse (#244).
describe('placing several tokens with a mouse', () => {
  it('shows the strip of the queue\'s buttons above the line that says how, with Shift and the wheel', () => {
    const held = hand(3);
    hint(held);
    expect(screen.getByRole('toolbar', { name: 'Placing tokens' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'One by one' })).toBeTruthy();
    expect(screen.getByText(/Shift\+wheel to choose the next/)).toBeTruthy();
    act(() => screen.getByRole('button', { name: 'One by one' }).click());
    expect(held.setOneByOne).toHaveBeenCalledWith(true);
  });

  it('shows no queue for a single token: the line alone', () => {
    hint(hand(1));
    expect(screen.queryByRole('toolbar')).toBeNull();
    expect(screen.getByText('Click to place · Esc to cancel')).toBeTruthy();
  });

  it('is in the cheat sheet: Shift with the wheel chooses the next token', () => {
    const rows = cheatSheetSections(DEFAULT_MAP_HOTKEYS, false, false).flatMap((section) => section.rows);
    expect(rows.find((row) => row.id === 'cyclePlacement')).toMatchObject({ label: 'Choose the next token to place', gesture: 'wheel' });
  });
});
