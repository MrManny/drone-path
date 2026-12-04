import type { Bbox } from 'drone-path-core/geo';

const BBOX_EPSILON = 1e-6;

export function bboxEqual(a: Bbox | null, b: Bbox | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return (
    Math.abs(a.minLat - b.minLat) < BBOX_EPSILON &&
    Math.abs(a.maxLat - b.maxLat) < BBOX_EPSILON &&
    Math.abs(a.minLon - b.minLon) < BBOX_EPSILON &&
    Math.abs(a.maxLon - b.maxLon) < BBOX_EPSILON
  );
}
