import { expect, it } from 'vitest';
import { haversineM } from 'drone-path-core/geo';
import { flightBuildingBounds, isBuildingBounds } from '../shared/buildingbounds.js';

it('pads finite flight positions by at most 500 m', () => {
  const bounds = flightBuildingBounds([NaN, 46, 46.01], [NaN, 14, 14.01])!;
  const a = { lat: 46, lon: 14 };
  expect(haversineM(a, { ...a, lat: bounds.minLat })).toBeCloseTo(500, -1);
  expect(haversineM(a, { ...a, lon: bounds.minLon })).toBeLessThanOrEqual(500);
  expect(bounds.maxLat).toBeGreaterThan(46.01);
});

it('uses the local longitude interval on either side of the antimeridian', () => {
  const east = flightBuildingBounds([-16, -16], [179.999, -179.999]);
  const west = flightBuildingBounds([-16, -16], [-179.999, 179.999]);
  expect(east?.minLon).toBeGreaterThan(179.99);
  expect(east?.maxLon).toBeGreaterThan(180);
  expect(west?.minLon).toBeCloseTo(east!.minLon, 8);
  expect(west?.maxLon).toBeCloseTo(east!.maxLon, 8);
});

it('rejects missing positions, long routes, and oversized query boxes', () => {
  expect(flightBuildingBounds([NaN], [NaN])).toBeNull();
  expect(flightBuildingBounds([46, 46.2], [14, 14.2])).toBeNull();
  expect(isBuildingBounds({ minLat: 0, maxLat: 1, minLon: 0, maxLon: 1 })).toBe(false);
});
