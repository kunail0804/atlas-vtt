import { describe, expect, it } from 'vitest';
import { resolveMeasurementSettings, type MeasurementSettings } from '../../../../src/app/grid/measurementFormat';
import { sharedRules } from '../../../../src/app/online/gm/RulesShare.ts';
import { measurementOfShared } from '../../../../src/app/online/marks/sharedMeasurement.ts';
import { parseGmMessage, type SharedMeasurement, type SharedRules } from '../../../../src/app/online/protocol/index.ts';
import type { SceneState } from '../../../../src/app/online/gm/atlasView.ts';

/*
 * The settings the GM shares with players survive the trip (#64): what the GM's Atlas builds
 * (`sharedRules`), as JSON, read by the protocol's own parser (`parseGmMessage`), then applied as the
 * player's page applies it (`measurementOfShared` for the measurement, the other fields as read).
 *
 * Inventory of the GM → page settings messages:
 * - `rules` (`SharedRules`): grid, snap, measurement, accent, cursors, dice, draw, moveSteps, diceRow. Covered here, field by field.
 * - `lighting` / `sight` (scene lighting options, senses), `fog` (edge look), `widgets`, `sound`, the book's
 *   slots and the player view switches in `tokens` / `scene`: each has its own protocol test
 *   (`tests/unit/online/protocol/`); their round trip is the next part of #64.
 * Not shared at all, so not checked: `MeasurementSettings.difficultTerrain` (a page's drag ruler pays no
 * extra for difficult cells; the cells themselves come with `MeasureRules.difficult`).
 */

type Grid = NonNullable<SceneState['grid']>;
const GRID: Grid = { type: 'square', size: 70, offsetX: 0, offsetY: 0, snapToGrid: true } as Grid;
const FEET = (over: Partial<MeasurementSettings> = {}): MeasurementSettings => ({ ...resolveMeasurementSettings(undefined, null), mode: 'metric', unitType: 'feet', unitDistance: 5, ruleDistance: 5, diagonalRule: 'equidistant', rangeBands: [], coneAngle: 53, ...over });

interface Built { grid?: Grid; measurement?: MeasurementSettings; accent?: string | null; cursors?: boolean; dice?: SharedRules['dice'] | null; draw?: { cell: number } | null; moveSteps?: SharedRules['moveSteps'] | null; diceRow?: SharedRules['diceRow'] | null }

/** The GM's settings through the whole trip, as the page holds them; null where the page reads no rules. */
function trip(built: Built): (Omit<SharedRules, 'measurement'> & { measurement: MeasurementSettings }) | null {
  const rules = sharedRules(built.grid ?? GRID, built.measurement ?? FEET(), built.accent === undefined ? '#8a5cf5' : built.accent, built.cursors ?? false, built.dice ?? null, built.draw ?? null, built.moveSteps ?? null, built.diceRow ?? null);
  if (rules === null) return null;
  const read = parseGmMessage(JSON.parse(JSON.stringify({ t: 'rules', scene: 's1', ...rules })));
  if (read?.t !== 'rules') return null;
  const { t: _t, scene: _scene, measurement, ...rest } = read;
  return { ...rest, measurement: measurementOfShared(measurement) };
}

/** Every field of `SharedRules`, and of its measurement, with the test that carries it: a field the GM sends that is not named here fails the guard below. */
const RULES_FIELDS = {
  grid: 'grid type, size and offsets', snap: 'snap to grid', measurement: 'the measurement, field by field below', accent: 'accent colour',
  cursors: 'cursors shown', dice: 'map dice', draw: 'players may draw', moveSteps: 'movement steps', diceRow: 'dice row',
} satisfies Record<keyof SharedRules, string>;
const MEASUREMENT_FIELDS = {
  mode: 'mode', unitType: 'unit', unitDistance: 'distance per cell', ruleDistance: 'distance per rules square', diagonalRule: 'diagonals',
  rangeBands: 'range bands', coneAngle: 'cone angle', manhattan: 'Manhattan diagonals', coneEnd: 'cone end', cellRule: 'area cell rule', unitName: 'unit name',
} satisfies Record<keyof SharedMeasurement, string>;

describe('the GM\'s shared rules, as a player\'s page holds them', () => {
  it('names every field the GM sends (the guard against a setting added and not covered)', () => {
    const full = sharedRules({ ...GRID, type: 'hex-vertical' } as Grid, FEET({ diagonalRule: 'manhattan', unitName: 'mi', coneEnd: 'flat', areaCellRule: 'any' }), '#123456', true,
      { dice: [{ count: 1, sides: 20 }], sides: ['advantage'] }, { cell: 70 }, [{ name: 'Walk', multiple: 1, colour: '#00ff00' }], [{ die: 20 }]);
    expect(Object.keys(full ?? {}).filter((key) => !(key in RULES_FIELDS))).toEqual([]);
    expect(Object.keys(full?.measurement ?? {}).filter((key) => !(key in MEASUREMENT_FIELDS))).toEqual([]);
  });

  it.each([
    ['grid: hex, off origin', { grid: { ...GRID, type: 'hex-horizontal', size: 64.5, offsetX: 12.25, offsetY: -3 } as Grid }, (held: ReturnType<typeof trip>) => expect(held?.grid).toEqual({ type: 'hex-horizontal', size: 64.5, offsetX: 12.25, offsetY: -3 })],
    ['snap: off', { grid: { ...GRID, snapToGrid: false } as Grid }, (held: ReturnType<typeof trip>) => expect(held?.snap).toBe(false)],
    ['snap: unset reads on', { grid: { type: 'square', size: 70, offsetX: 0, offsetY: 0 } as Grid }, (held: ReturnType<typeof trip>) => expect(held?.snap).toBe(true)],
    ['accent: none readable', { accent: null }, (held: ReturnType<typeof trip>) => expect(held?.accent).toBeNull()],
    ['accent', { accent: '#a1b2c3' }, (held: ReturnType<typeof trip>) => expect(held?.accent).toBe('#a1b2c3')],
    ['cursors: shown', { cursors: true }, (held: ReturnType<typeof trip>) => expect(held?.cursors).toBe(true)],
    ['cursors: unset', { cursors: false }, (held: ReturnType<typeof trip>) => expect(held?.cursors).toBeUndefined()],
    ['dice', { dice: { dice: [{ count: 2, sides: 6 }], sides: ['advantage', 'disadvantage'] } }, (held: ReturnType<typeof trip>) => expect(held?.dice).toEqual({ dice: [{ count: 2, sides: 6 }], sides: ['advantage', 'disadvantage'] })],
    ['draw', { draw: { cell: 70 } }, (held: ReturnType<typeof trip>) => expect(held?.draw).toEqual({ cell: 70 })],
    ['draw: not allowed', { draw: null }, (held: ReturnType<typeof trip>) => expect(held?.draw).toBeUndefined()],
    ['moveSteps', { moveSteps: [{ name: 'Walk', multiple: 1, colour: '#00ff00' }, { name: 'Dash', multiple: 2, colour: '#ffaa00' }] }, (held: ReturnType<typeof trip>) => expect(held?.moveSteps).toEqual([{ name: 'Walk', multiple: 1, colour: '#00ff00' }, { name: 'Dash', multiple: 2, colour: '#ffaa00' }])],
    ['diceRow', { diceRow: [{ die: 20 }, { die: 6 }] }, (held: ReturnType<typeof trip>) => expect(held?.diceRow).toEqual([{ die: 20 }, { die: 6 }])],
  ] as const)('keeps %s', (_name, built, check) => {
    check(trip(built as Built));
  });

  it.each([
    ['metric feet', FEET()],
    ['abstract with range bands', FEET({ mode: 'abstract', rangeBands: [{ name: 'Close', maxSquares: 1 }, { name: 'Far', maxSquares: 6 }] })],
    ['meters, other distances', FEET({ unitType: 'meters', unitDistance: 1.5, ruleDistance: 2 })],
    ['alternating diagonals', FEET({ diagonalRule: 'alternating' })],
    ['euclidean diagonals', FEET({ diagonalRule: 'euclidean' })],
    ['Manhattan diagonals', FEET({ diagonalRule: 'manhattan' })],
    ['a named unit', FEET({ unitType: 'custom', unitName: 'mi', unitDistance: 1 })],
    ['a flat cone end', FEET({ coneEnd: 'flat' })],
    ['cells taken by their centre', FEET({ areaCellRule: 'centre' })],
    ['cells taken by any part', FEET({ areaCellRule: 'any' })],
    ['a wide cone', FEET({ coneAngle: 360 })],
  ])('keeps the measurement: %s', (_name, measurement) => {
    const held = trip({ measurement })?.measurement;
    const sent = measurement;
    // Each setting by name, as the page's tools read it (`areaRulesOf` reads unset cell rule and cone end as their defaults).
    for (const key of ['mode', 'unitType', 'unitDistance', 'ruleDistance', 'diagonalRule', 'rangeBands', 'coneAngle', 'unitName'] as const) {
      expect(held?.[key], key).toEqual(sent[key] === undefined ? undefined : sent[key]);
    }
    expect(held?.areaCellRule ?? 'half', 'areaCellRule').toBe(sent.areaCellRule ?? 'half');
    expect(held?.coneEnd ?? 'round', 'coneEnd').toBe(sent.coneEnd ?? 'round');
  });

  it('reads a message of an older GM, without the later fields, as the defaults', () => {
    const read = parseGmMessage({ t: 'rules', scene: 's1', grid: { type: 'square', size: 70, offsetX: 0, offsetY: 0 }, snap: true, accent: null,
      measurement: { mode: 'metric', unitType: 'feet', unitDistance: 5, ruleDistance: 5, diagonalRule: 'equidistant', rangeBands: [], coneAngle: 53 } });
    expect(read?.t).toBe('rules');
    if (read?.t !== 'rules') return;
    const held = measurementOfShared(read.measurement);
    expect(held).toEqual({ mode: 'metric', unitType: 'feet', unitDistance: 5, ruleDistance: 5, diagonalRule: 'equidistant', rangeBands: [], coneAngle: 53 });
    expect([read.cursors, read.dice, read.draw, read.moveSteps, read.diceRow]).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it('leaves out, or refuses, values out of bounds', () => {
    expect(trip({ grid: { ...GRID, size: 0 } as Grid })).toBeNull();
    const body = (over: Record<string, unknown>): unknown => parseGmMessage({ t: 'rules', scene: 's1', grid: { type: 'square', size: 70, offsetX: 0, offsetY: 0 }, snap: true, accent: null,
      measurement: { mode: 'metric', unitType: 'feet', unitDistance: 5, ruleDistance: 5, diagonalRule: 'equidistant', rangeBands: [], coneAngle: 53 }, ...over });
    expect(body({ accent: 'violet' }), 'accent').toBeNull();
    expect(body({ measurement: { mode: 'metric', unitType: 'parsecs', unitDistance: 5, ruleDistance: 5, diagonalRule: 'equidistant', rangeBands: [], coneAngle: 53 } }), 'unitType').toBeNull();
    expect(body({ measurement: { mode: 'metric', unitType: 'feet', unitDistance: 5, ruleDistance: 5, diagonalRule: 'equidistant', rangeBands: [], coneAngle: 400 } }), 'coneAngle').toBeNull();
    expect(body({ draw: { cell: -1 } }), 'draw').toMatchObject({ t: 'rules' });
    expect((body({ draw: { cell: -1 } }) as { draw?: unknown }).draw, 'draw').toBeUndefined();
    expect((body({ moveSteps: [{ name: 'Walk', multiple: 2, colour: '#00ff00' }, { name: 'Back', multiple: 1, colour: '#00ff00' }] }) as { moveSteps?: unknown }).moveSteps, 'moveSteps').toBeUndefined();
  });
});
