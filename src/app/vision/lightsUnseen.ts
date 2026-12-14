import { showsMap } from '../gameSystems/senseRules';
import type { LightReach, Sight } from './sight';
import { pointInPolygon, type Polygon } from './visibility';
import type { Point } from '../types/visionTypes';

const NONE: ReadonlySet<string> = new Set();

/**
 * The placed lights (by id) whose lit area no player sees now: no sight region of `sight` (the
 * players' picture, `PLAYER_SIGHT_POLICY`) that shows the map shares any of its area. `keys` names
 * each of `reaches` as the scene model does (`light:<id>`, `token:<id>` for a carried light).
 * Darkness is no light, and while `sight.all` every light is seen. A light seen at any distance in
 * the line of sight is seen: the rule of what is recorded (`exploredShapes`) is the same.
 */
export function lightsUnseenByPlayers(keys: readonly string[], reaches: readonly LightReach[], sight: Sight): ReadonlySet<string> {
  if (sight.all) return NONE;
  const regions = sight.regions.flatMap((region) => (region.polygon && showsMap(region.sense) ? [{ polygon: region.polygon, origin: region.origin }] : []));
  const unseen = new Set<string>();
  reaches.forEach((reach, index) => {
    const key = keys[index];
    if (!key?.startsWith('light:') || reach.darkness) return;
    if (!regions.some((region) => polygonsOverlap(reach.polygon, reach.origin, region.polygon, region.origin))) unseen.add(key.slice('light:'.length));
  });
  return unseen.size > 0 ? unseen : NONE;
}

interface Box { minX: number; minY: number; maxX: number; maxY: number }

function boxOf(polygon: Polygon): Box {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const { x, y } of polygon) {
    minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  return { minX, minY, maxX, maxY };
}

/**
 * Whether two star-shaped polygons share area, each given with a point inside it (its origin: the
 * light's flame, the viewer): one holds the other's origin, or their edges cross. Corners are no
 * probes: a sight and a light that both end on one wall's centre line meet there without sharing
 * anything.
 */
export function polygonsOverlap(a: Polygon, insideA: Point, b: Polygon, insideB: Point): boolean {
  if (a.length < 3 || b.length < 3) return false;
  const boxA = boxOf(a);
  const boxB = boxOf(b);
  if (boxA.maxX < boxB.minX || boxB.maxX < boxA.minX || boxA.maxY < boxB.minY || boxB.maxY < boxA.minY) return false;
  if (pointInPolygon(insideA, b) || pointInPolygon(insideB, a)) return true;
  for (let i = 0; i < a.length; i++) {
    const p = a[i]!;
    const q = a[(i + 1) % a.length]!;
    if (Math.max(p.x, q.x) < boxB.minX || Math.min(p.x, q.x) > boxB.maxX || Math.max(p.y, q.y) < boxB.minY || Math.min(p.y, q.y) > boxB.maxY) continue;
    for (let j = 0; j < b.length; j++) {
      if (segmentsCross(p, q, b[j]!, b[(j + 1) % b.length]!)) return true;
    }
  }
  return false;
}

function side(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/** Whether two segments cross where neither only touches the other's line: a shared edge along a wall is no overlap. */
function segmentsCross(p: Point, q: Point, r: Point, s: Point): boolean {
  const d1 = side(r, s, p);
  const d2 = side(r, s, q);
  const d3 = side(p, q, r);
  const d4 = side(p, q, s);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
