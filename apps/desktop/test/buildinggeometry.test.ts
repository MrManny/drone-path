import { expect, it } from 'vitest';
import { buildingHeights, MAX_BUILDING_ELEMENTS } from '../src/buildinggeometry.js';
import { decodeSurroundings } from '../src/vegetationgeometry.js';

it.for([
  [{ height: '12.5 m', 'building:levels': '8' }, { height: 12.5, base: 0 }],
  [{ height: '50 ft', min_height: '2' }, { height: 15.24, base: 2 }],
  [{ height: 'unknown', 'building:levels': '3' }, { height: 9, base: 0 }],
  [{ 'building:levels': '3.5 floors' }, { height: 6, base: 0 }],
  [{ height: '5', min_height: '6' }, { height: 5, base: 5 }],
] as const)('derives heights for %j', ([tags, expected]) => {
  expect(buildingHeights(tags)).toEqual(expected);
});

const square = [[0, 0], [2, 0], [2, 2], [0, 2], [0, 0]];
const hole = [[1, 1], [1.5, 1], [1.5, 1.5], [1, 1]];
const points = (coords: number[][]) => coords.map(([lon, lat]) => ({ lon, lat }));
const decodeBuildings = (raw: unknown) => decodeSurroundings(raw).buildings;

it('joins multipolygon ways, preserves holes and roof tags, and avoids duplicate outlines', () => {
  const tagged = {
    'building:levels': '3', 'building:colour': 'red', 'roof:shape': 'hipped',
    'roof:height': '2', 'roof:direction': 'N', 'roof:orientation': 'across',
  };
  const result = decodeBuildings({ elements: [
    { type: 'way', id: 1, geometry: points(square), tags: { 'building:part': 'no' } },
    { type: 'way', id: 3, geometry: points(hole), tags: { building: 'yes', height: '18', 'building:colour': 'blue' } },
    { type: 'way', id: 4, geometry: points(square.map(([x, y]) => [x + 3, y])), tags: { 'building:part': 'yes' } },
    { type: 'way', id: 5, geometry: points(square.slice(0, 3)) },
    { type: 'relation', id: 9, tags: tagged, members: [
      { type: 'way', ref: 1, role: 'outer', geometry: points(square.slice(0, 3)) },
      { type: 'way', ref: 2, role: 'outer', geometry: points(square.slice(2).reverse()) },
      { type: 'way', ref: 3, role: 'inner', geometry: points(hole) },
      { type: 'way', ref: 4, role: 'inner' },
    ] },
  ] });
  expect(result.features.map(({ id }) => id)).toEqual(['relation/9', 'way/3', 'way/4']);
  expect(result.features[0]).toMatchObject({
    properties: { ...tagged, height: 9, base: 0 },
    geometry: { type: 'Polygon', coordinates: [square, hole] },
  });
  expect(result.features[1].properties).toMatchObject({ height: 18, 'building:colour': 'blue' });
});

it('keeps the parent’s uncovered footprint and a shorter wing’s own height and color', () => {
  const wing = [[1, 0], [2, 0], [2, 2], [1, 2], [1, 0]];
  const elements = [
    { type: 'way', id: 1, geometry: points(square), tags: { building: 'yes', height: '30' } },
    { type: 'way', id: 2, geometry: points(wing), tags: { 'building:part': 'yes', height: '6', 'building:colour': 'red' } },
  ];
  const result = decodeBuildings({ elements });
  expect(decodeBuildings({ elements: elements.toReversed() })).toEqual(result);
  expect(result.features).toMatchObject([
    { id: 'way/1', properties: { height: 30 }, geometry: {
      type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 2], [0, 2], [0, 0]]],
    } },
    { id: 'way/2', properties: { height: 6, 'building:colour': 'red' }, geometry: {
      type: 'Polygon', coordinates: [wing],
    } },
  ]);
});

it('rejects incomplete and truncated provider results', () => {
  expect(() => decodeBuildings({ elements: [], remark: 'runtime error: timeout' })).toThrow();
  expect(() => decodeBuildings({ elements: Array.from({ length: MAX_BUILDING_ELEMENTS + 1 }, () => ({ type: 'way', id: 1 })) })).toThrow();
  expect(() => decodeBuildings({ error: 'offline' })).toThrow();
});
