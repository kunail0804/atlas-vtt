// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Bounds, Container, Text } from 'pixi.js';
import { resolveMeasurementSettings, type MeasurementSettings } from '../../../../src/app/grid/measurementFormat';
import type { FullMeasure } from '../../../../src/app/online/protocol/index.ts';
import { RemoteMeasures, type RemoteMeasure } from '../../../../src/app/online/marks/RemoteMeasures.ts';
import { MEASURE_MOTION } from '../../../../src/app/pixi/measure/measurePresence';

const BRAN = '0123456789abcdef01234567';
const GRID = { type: 'square', size: 70, offsetX: 0, offsetY: 0 } as const;
const FEET: MeasurementSettings = { ...resolveMeasurementSettings(undefined, null), mode: 'metric', unitType: 'feet', unitDistance: 5, ruleDistance: 5, diagonalRule: 'equidistant' };
const told = (live: FullMeasure | null, kept: readonly FullMeasure[] = []): RemoteMeasure => ({ who: BRAN, color: '#e93147', live: null, kept: [], full: { live, kept } });
const ruler = (end: number): FullMeasure => ({ shape: 'ruler', pts: [0, 0, end, 0] });

/** A player's ruler on the GM's map (#236): its drawing must go once it has faded out, and whoever renders must know it is fading. */
describe('a player\'s ruler on the GM\'s map, let go of', () => {
  let measures: RemoteMeasures;
  /** Whatever is still drawn above the lighting: the ruler's ink and its labels, below the layers that hold them. */
  const drawn = (): number => measures.container.children.reduce((sum, layer) => sum + (layer.label === 'remote-measure-labels' ? layer.children.length : layer.children.reduce((inner, ink) => inner + ink.children.length, 0)), 0);

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(Text.prototype, 'getLocalBounds').mockReturnValue(new Bounds(0, 0, 40, 18));
    measures = new RemoteMeasures({ zoom: () => 1, rules: () => ({ grid: GRID, measurement: FEET }), interval: 100 });
    measures.layBodies((layer) => new Container().addChild(layer));
  });

  afterEach(() => {
    measures.destroy();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('stays busy while it fades out, then leaves nothing drawn', () => {
    measures.update([told(ruler(140))], 0);
    measures.update([told(ruler(300))], 100);
    vi.advanceTimersByTime(1000);
    measures.tick(1100);
    const shown = drawn();
    expect(shown).toBeGreaterThan(0);
    // Let go of, not kept: the next message tells no measurement.
    measures.update([told(null)], 1200);
    expect(measures.busy).toBe(true);
    vi.advanceTimersByTime(MEASURE_MOTION.exit.ms / 2);
    expect(measures.busy).toBe(true);
    vi.advanceTimersByTime(MEASURE_MOTION.exit.ms);
    expect(measures.busy).toBe(false);
    expect(drawn()).toBe(0);
  });

  it('fades out the same way when its sender tells no measurement at all', () => {
    measures.update([told(ruler(300))], 0);
    vi.advanceTimersByTime(1000);
    measures.update([], 1000);
    expect(measures.busy).toBe(true);
    vi.advanceTimersByTime(MEASURE_MOTION.exit.ms + 50);
    expect(measures.busy).toBe(false);
    expect(drawn()).toBe(0);
  });

  it('keeps a ruler its sender keeps, and stays busy no longer than it moves', () => {
    measures.update([told(ruler(300))], 0);
    vi.advanceTimersByTime(1000);
    measures.update([told(null, [ruler(300)])], 1000);
    vi.advanceTimersByTime(MEASURE_MOTION.enter.ms + 50);
    expect(measures.busy).toBe(false);
    expect(drawn()).toBeGreaterThan(0);
  });
});

