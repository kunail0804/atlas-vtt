// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Container, Graphics, Texture, type FillInstruction } from 'pixi.js';
import { areaOnMap, type AreaMap } from '../../../src/app/measure/areaOnMap';
import type { Measurement } from '../../../src/app/measure/measureTypes';
import { AreaBody } from '../../../src/app/pixi/measure/AreaBody';
import { cellHatching } from '../../../src/app/pixi/measure/cellHatching';

const MAP: AreaMap = {
  grid: { type: 'square', size: 70, offsetX: 0, offsetY: 0 }, cells: true, coneAngle: 53.13, coneEnd: 'round', cellRule: 'half', diagonalRule: 'equidistant', walls: [],
};
const COLOR = 0x3b82f6;

/** The fills of a measured area's body, in the order they were drawn: the wash, then its cells. */
function bodyFills(measurement: Measurement, map: AreaMap = MAP): FillInstruction[] {
  const parent = new Container();
  const body = new AreaBody(parent);
  body.draw(areaOnMap(measurement, map), COLOR, map.grid);
  const paint = body.view.getChildByLabel('measure-body-paint') as Graphics;
  return paint.context.instructions.filter((instruction): instruction is FillInstruction => instruction.action === 'fill');
}

describe('the cells a measured area covers', () => {
  const shapes: Record<string, Measurement> = {
    circle: { shape: 'circle', points: [{ x: 210, y: 210 }, { x: 350, y: 210 }] },
    cone: { shape: 'cone', points: [{ x: 35, y: 175 }, { x: 315, y: 175 }] },
    square: { shape: 'square', points: [{ x: 210, y: 245 }, { x: 420, y: 245 }] },
    line: { shape: 'line', points: [{ x: 210, y: 245 }, { x: 560, y: 245 }] },
  };
  for (const [name, measurement] of Object.entries(shapes)) {
    it(`are hatched in the colour of a ${name}, unlike its wash`, () => {
      const [wash, cells] = bodyFills(measurement);
      expect(wash!.data.style.texture).toBe(Texture.WHITE);
      expect(cells!.data.style.texture).toBe(cellHatching());
      // In the measurement's colour, which a pattern fill would have turned white.
      expect(cells!.data.style.color).toBe(COLOR);
    });
  }

  it('are striped: the tile holds both opaque stripes and clear gaps', () => {
    const texels = cellHatching().source.resource as Uint8Array;
    const alphas = new Set(Array.from({ length: texels.length / 4 }, (_, i) => texels[i * 4 + 3]));
    expect([...alphas].sort()).toEqual([0, 255]);
  });

  it('are not hatched where the grid\'s cells are not counted', () => {
    const fills = bodyFills(shapes.circle!, { ...MAP, cells: false });
    expect(fills.map((fill) => fill.data.style.texture)).toEqual([Texture.WHITE]);
  });

  it('leave a very large shape without hatching (#140)', () => {
    const fills = bodyFills({ shape: 'circle', points: [{ x: 0, y: 0 }, { x: 70 * 2000, y: 0 }] });
    expect(fills.map((fill) => fill.data.style.texture)).not.toContain(cellHatching());
  });
});
