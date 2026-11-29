import { expect, it } from 'vitest';
import { resolveBuildingParts } from '../src/buildingparts.js';
import type { BuildingFootprint } from '../src/buildingparts.js';

const square = [[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]];
const squareInside = [[0.5, 0.5], [1.5, 0.5], [1.5, 1.5], [0.5, 1.5], [0.5, 0.5]];

function footprint(rings: number[][][], part = false): BuildingFootprint {
  return {
    type: 'Feature', geometry: { type: 'Polygon', coordinates: rings },
    properties: { base: 0, height: 6, ...(part ? { 'building:part': 'yes' } : {}) },
  };
}

it('uses only the parts when they completely cover the outline', () => {
  const left = footprint([[[0, 0], [1, 0], [1, 2], [0, 2], [0, 0]]], true);
  const right = footprint([[[1, 0], [2, 0], [2, 2], [1, 2], [1, 0]]], true);
  expect(resolveBuildingParts([footprint([square]), left, right])).toEqual([left, right]);
});

it('preserves the outline when the part has no area or lies inside a courtyard', () => {
  const envelope = footprint([square, squareInside]);
  const degeneratePart = footprint([[[0, 0], [1, 0], [2, 0], [0, 0]]], true);
  const courtyardPart = footprint([squareInside], true);
  const [result] = resolveBuildingParts([envelope, degeneratePart, courtyardPart]);
  expect(result.geometry.type).toBe('Polygon');
  expect(result.geometry.coordinates).toMatchObject([
    square, [squareInside[0], squareInside[3], squareInside[2], squareInside[1], squareInside[0]],
  ]);
});

it('casts dateline-adjacent parts into the outline’s world copy', () => {
  const envelope = footprint([[[179, 0], [181, 0], [181, 2], [179, 2], [179, 0]]]);
  const part = footprint([[[-180, 0], [-179, 0], [-179, 2], [-180, 2], [-180, 0]]], true);
  const [result] = resolveBuildingParts([envelope, part]);
  expect(result.geometry.coordinates).toEqual([[[179, 0], [180, 0], [180, 2], [179, 2], [179, 0]]]);
});

it('leaves an oversized envelope intact instead of starting an expensive clip', () => {
  const ring = Array.from({ length: 520 }, (_, index) => {
    const angle = index / 520 * Math.PI * 2;
    return [1 + Math.cos(angle), 1 + Math.sin(angle)];
  });
  const envelope = footprint([[...ring, ring[0]]]);
  const part = footprint([squareInside], true);
  expect(resolveBuildingParts([envelope, part])[0]).toBe(envelope);
});
