import { expect, it } from 'vitest';
import { decodeSurroundings, decodeVegetationElements, MAX_TREE_INSTANCES } from '../src/vegetationgeometry.js';

const points = (coords: number[][]) => coords.map(([lon, lat]) => ({ lon, lat }));

it('decodes single trees with tagged heights, crown diameters, and leaf types', () => {
  const trees = decodeVegetationElements([
    { type: 'node', id: 1, lat: 46.639, lon: 14.258, tags: { natural: 'tree', height: '14 m', diameter_crown: '8 m', leaf_type: 'broadleaved' } },
    { type: 'node', id: 2, lat: 46.640, lon: 14.259, tags: { natural: 'tree', height: '40 ft', leaf_type: 'needleleaved' } },
    { type: 'node', id: 3, lat: 46.641, lon: 14.260, tags: { natural: 'tree' } },
  ]);
  expect(trees).toHaveLength(3);
  expect(trees[0]).toMatchObject({ lon: 14.258, lat: 46.639, height: 14, crown: 8, species: 'broadleaved' });
  expect(trees[1].height).toBeCloseTo(12.192, 3);
  expect(trees[1].species).toBe('needleleaved');
  expect(trees[2].height).toBeGreaterThanOrEqual(8.5);
  expect(trees[2].height).toBeLessThanOrEqual(13.5);
});

it('samples tree rows along polylines deterministically', () => {
  const trees = decodeVegetationElements([
    {
      type: 'way',
      id: 10,
      tags: { natural: 'tree_row', height: '10', diameter_crown: '6' },
      geometry: points([[14.250, 46.639], [14.251, 46.639]]),
    },
  ]);
  expect(trees.length).toBeGreaterThanOrEqual(6);
  expect(trees.every((tree) => tree.height === 10 && tree.crown === 6)).toBe(true);
});

it('scatters forest polygons while excluding multipolygon clearings and clipping to search bounds', () => {
  const outer = [[14.250, 46.638], [14.254, 46.638], [14.254, 46.642], [14.250, 46.642], [14.250, 46.638]];
  const hole = [[14.251, 46.639], [14.253, 46.639], [14.253, 46.641], [14.251, 46.641], [14.251, 46.639]];
  const trees = decodeVegetationElements(
    [
      {
        type: 'relation',
        id: 20,
        tags: { landuse: 'forest', leaf_type: 'needleleaved' },
        members: [
          { type: 'way', ref: 21, role: 'outer', geometry: points(outer) },
          { type: 'way', ref: 22, role: 'inner', geometry: points(hole) },
        ],
      },
      { type: 'way', id: 21, tags: { landuse: 'forest' }, geometry: points(outer) },
    ],
    { minLat: 46.638, maxLat: 46.642, minLon: 14.250, maxLon: 14.254 },
  );
  expect(trees.length).toBeGreaterThan(50);
  expect(trees.every((t) => t.species === 'needleleaved')).toBe(true);
  // No tree should land inside the inner clearing.
  expect(trees.some((t) => t.lon > 14.2512 && t.lon < 14.2528 && t.lat > 46.6392 && t.lat < 46.6408)).toBe(false);
});

it('caps total scattered trees at MAX_TREE_INSTANCES and decodes buildings together with trees', () => {
  const huge = [[14.20, 46.60], [14.30, 46.60], [14.30, 46.70], [14.20, 46.70], [14.20, 46.60]];
  const bld = [[14.25, 46.63], [14.2502, 46.63], [14.2502, 46.6302], [14.25, 46.6302], [14.25, 46.63]];
  const { buildings, trees } = decodeSurroundings({
    elements: [
      { type: 'way', id: 1, tags: { building: 'yes', height: '12' }, geometry: points(bld) },
      { type: 'way', id: 2, tags: { natural: 'wood' }, geometry: points(huge) },
    ],
  });
  expect(buildings.features).toHaveLength(1);
  expect(trees.length).toBeLessThanOrEqual(MAX_TREE_INSTANCES);
  expect(trees.length).toBeGreaterThan(500);
});
