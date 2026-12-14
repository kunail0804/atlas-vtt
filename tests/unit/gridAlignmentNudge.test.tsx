// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nudgedAlignment, type AlignmentResult } from '../../src/app/pixi/gridAlignmentMath';
import { NUDGE_FINE_STEP, useAlignmentNudge } from '../../src/app/react/hooks/useGridAlignmentEffects';

afterEach(cleanup);

describe('nudging a previewed grid', () => {
  it('moves a square grid\'s offsets and keeps them within a cell', () => {
    const square: AlignmentResult = { cellSize: 70, offsetX: 69.5, offsetY: 10, gridType: 'square' };
    expect(nudgedAlignment(square, 1, -0.25, 'square')).toMatchObject({ cellSize: 70, offsetX: 0.5, offsetY: 9.75 });
    expect(nudgedAlignment(square, -70, 0, 'square').offsetX).toBeCloseTo(69.5);
  });

  it('keeps a hex grid on the same lattice, its stretch and size unchanged', () => {
    const stretch = { x: 1, y: 1.04, rotation: 0 };
    const hex: AlignmentResult = { cellSize: 60, offsetX: 3, offsetY: 4, gridType: 'hex-vertical', mapStretch: stretch };
    const moved = nudgedAlignment(hex, 0.1, 0, 'square');
    expect(moved.cellSize).toBe(60);
    expect(moved.mapStretch).toBe(stretch);
    // A whole period along the row brings the same grid back.
    const around = nudgedAlignment(hex, 60, 0, 'square');
    expect(around.offsetX).toBeCloseTo(nudgedAlignment(hex, 0, 0, 'square').offsetX);
    expect(moved.offsetX - nudgedAlignment(hex, 0, 0, 'square').offsetX).toBeCloseTo(0.1);
  });
});

describe('the arrow keys while a grid is previewed', () => {
  function previewed(zoom: number): { result: () => AlignmentResult; shown: ReturnType<typeof vi.fn>; field: HTMLInputElement; mapKey: ReturnType<typeof vi.fn> } {
    const container = document.body.createDiv();
    const view = { containerEl: container, renderer: { getViewportInstance: () => ({ scale: { x: zoom } }) } } as never;
    const shown = vi.fn();
    let current: AlignmentResult = { cellSize: 70, offsetX: 10, offsetY: 10, gridType: 'square' };
    function Panel(): React.ReactElement {
      const [result, setResult] = React.useState<AlignmentResult>(current);
      current = result;
      useAlignmentNudge(view, { showPreview: shown } as never, result, setResult, 'square');
      return <input type="text" />;
    }
    render(<Panel />, { container });
    // The map's shortcuts listen on the document.
    const mapKey = vi.fn();
    document.addEventListener('keydown', mapKey);
    return { result: () => current, shown, field: container.querySelector('input')!, mapKey };
  }
  const press = (key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): void => {
    act(() => { target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })); });
  };

  it('move the preview a screen pixel, a tenth of a map pixel with Shift, and keep the turn keys from the map', () => {
    const scene = previewed(2);
    press('ArrowRight');
    expect(scene.result().offsetX).toBeCloseTo(10.5);
    press('ArrowDown', { shiftKey: true });
    expect(scene.result().offsetY).toBeCloseTo(10 + NUDGE_FINE_STEP);
    expect(scene.shown).toHaveBeenLastCalledWith(scene.result());
    expect(scene.mapKey).not.toHaveBeenCalled();
    document.removeEventListener('keydown', scene.mapKey);
  });

  it('leave a text field its arrows', () => {
    const scene = previewed(1);
    press('ArrowRight', {}, scene.field);
    expect(scene.result().offsetX).toBe(10);
    document.removeEventListener('keydown', scene.mapKey);
  });
});
