import { BufferImageSource, Matrix, Texture } from 'pixi.js';

/** Texels on a side of the hatching's tile: a power of two, so it repeats with mipmaps. */
const HATCH_TILE = 16;

/** Width of a stripe across the tile's diagonal, in texels. */
const HATCH_STRIPE = 4;

/** Tiles across a cell: the stripes lie `cell / (HATCH_PER_CELL · √2)` apart, as #167 drew them on a 70 px cell at zoom 1. */
const HATCH_PER_CELL = 8;

let hatchTexture: Texture | null = null;

/**
 * Diagonal stripes in white, tinted by the fill's colour: the cells an area covers are hatched, so
 * they read apart from the area's wash and its outline in any colour, on light maps and dark ones.
 * One tile, repeated in world space, shared by every measurement of every view and never destroyed
 * (`destroyTree` leaves fill textures). A texture fill, not a `FillPattern`: PIXI draws a pattern
 * in white whatever colour the fill names.
 */
export function cellHatching(): Texture {
  if (hatchTexture) return hatchTexture;
  const texels = new Uint8Array(HATCH_TILE * HATCH_TILE * 4);
  for (let y = 0; y < HATCH_TILE; y++) {
    for (let x = 0; x < HATCH_TILE; x++) {
      if ((x + y) % HATCH_TILE >= HATCH_STRIPE) continue;
      texels.fill(255, (y * HATCH_TILE + x) * 4, (y * HATCH_TILE + x + 1) * 4);
    }
  }
  const source = new BufferImageSource({
    resource: texels, width: HATCH_TILE, height: HATCH_TILE, format: 'rgba8unorm', addressMode: 'repeat', autoGenerateMipmaps: true,
  });
  hatchTexture = new Texture({ source });
  return hatchTexture;
}

/** The fill's texture matrix for a grid of `cellSize` world pixels: the stripes keep their place on the map, a cell holds as many at any cell size. */
export function cellHatchingMatrix(cellSize: number): Matrix {
  const scale = cellSize / HATCH_PER_CELL / HATCH_TILE;
  return new Matrix().scale(scale, scale);
}
