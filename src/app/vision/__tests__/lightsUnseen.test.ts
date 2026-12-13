import { describe, expect, it } from 'vitest';
import type { MeasurementSettings } from '../../grid/measurementFormat';
import { lightsUnseenByPlayers, polygonsOverlap } from '../lightsUnseen';
import { SceneModelBuilder, type SceneState } from '../sceneModel';

const MEASUREMENT: MeasurementSettings = { mode: 'metric', unitType: 'feet', unitDistance: 5, ruleDistance: 5, diagonalRule: 'equidistant', rangeBands: [], coneAngle: 90 };
const lamp = (id: string, x: number, y: number): Record<string, unknown> => ({ id, kind: 'light', x, y, emission: { bright: 1.5, dim: 3, color: '#ffffff', intensity: 1, animation: 'none' } });

/** The scene of the inquiry of #169: a dark map of 256 px cut in two by a wall, a player token in the left room, a lamp in each room. */
function scene(token: Record<string, unknown>, lighting: SceneState['lighting'] = { enabled: true, ambient: 0, exploredBy: 'players' }): SceneState {
  return {
    objects: {
      tokens: { hero: { id: 'hero', kind: 'token', imagePath: '', x: 60, y: 128, size: 1, vision: { enabled: true }, ...token } },
      walls: { divider: { id: 'divider', kind: 'wall', type: 'solid', p1: { x: 128, y: 0 }, p2: { x: 128, y: 256 } } },
      lights: { mine: lamp('mine', 60, 40), other: lamp('other', 190, 128) },
    },
    lighting,
    grid: { enabled: true, size: 70, offsetX: 0, offsetY: 0, opacity: 1 },
    heldTokens: {},
  } as unknown as SceneState;
}

const unseen = (state: SceneState): string[] => {
  const { model } = new SceneModelBuilder().update(state, { width: 256, height: 256 }, () => MEASUREMENT);
  return [...lightsUnseenByPlayers(model.lights.map((light) => light.key), model.reaches, model.sight)].sort();
};

describe('the lights no player sees', () => {
  it('are those behind a wall from every player token', () => {
    expect(unseen(scene({}))).toEqual(['other']);
  });

  it('are every light while the only vision token is hidden: the players\' sight, not the GM\'s', () => {
    expect(unseen(scene({ isHidden: true }))).toEqual(['mine', 'other']);
  });

  it('are none where the scene\'s token vision is off: the players see all the light shows', () => {
    expect(unseen(scene({}, { enabled: true, ambient: 0, tokenVision: false }))).toEqual([]);
  });

  it('count a light seen from afar in the line of sight as seen, as the explored memory does', () => {
    expect(unseen(scene({ x: 20, y: 230 }))).toEqual(['other']);
  });
});

describe('polygons that share area', () => {
  const square = (x: number, y: number, side: number) => [{ x, y }, { x: x + side, y }, { x: x + side, y: y + side }, { x, y: y + side }];
  it('meet along a wall without sharing anything', () => {
    expect(polygonsOverlap(square(0, 0, 10), { x: 5, y: 5 }, square(10, 0, 10), { x: 15, y: 5 })).toBe(false);
  });
  it('cross, or one holds the other', () => {
    expect(polygonsOverlap(square(0, 0, 10), { x: 5, y: 5 }, square(8, 8, 10), { x: 15, y: 15 })).toBe(true);
    expect(polygonsOverlap(square(0, 0, 100), { x: 50, y: 50 }, square(40, 40, 5), { x: 42, y: 42 })).toBe(true);
  });
});
