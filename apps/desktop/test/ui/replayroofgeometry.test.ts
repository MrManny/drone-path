import { expect, it } from 'vitest';
import { replayRoofGeometry } from '../../ui/lib/replayroofgeometry.js';
import type { RoofPoint, RoofVertex } from '../../ui/lib/replayroofgeometry.js';

const RECTANGLE: RoofPoint[] = [[0, 0], [20, 0], [20, 12], [0, 12], [0, 0]];

function roofVertices(shape: string, tags: Record<string, unknown> = {}, ring = RECTANGLE): RoofVertex[] {
  return replayRoofGeometry([ring], { height: 14, base: 2, 'roof:shape': shape, 'roof:height': '4 m', ...tags })!
    .filter(({ surface }) => surface === 'roof').flatMap(({ vertices }) => vertices);
}

function crest(shape: string, tags?: Record<string, unknown>) {
  return [...new Set(roofVertices(shape, tags)
    .filter(([, , z]) => Math.abs(z - 14) < 1e-7)
    .map(([x, y]) => [x, y].map((n) => Number(n.toFixed(6))).join(',')))].sort();
}

it.each([
  ['gabled', ['0,6', '20,6']],
  ['hipped', ['14,6', '6,6']],
  ['pyramidal', ['10,6']],
  ['skillion', ['0,0', '20,0']],
])('gives %s its expected crest and keeps mapped eave and maximum heights', (shape, expected) => {
  expect(crest(shape)).toEqual(expected);
  const vertices = roofVertices(shape);
  expect(Math.min(...vertices.map(([, , z]) => z))).toBeCloseTo(10);
  expect(Math.max(...vertices.map(([, , z]) => z))).toBeCloseTo(14);
  const area = vertices.reduce((sum, vertex, i) => {
    if (i % 3 !== 0) return sum;
    const [x, y] = vertex;
    const [u, v] = vertices[i + 1];
    const [a, b] = vertices[i + 2];
    return sum + ((u - x) * (b - y) - (v - y) * (a - x)) / 2;
  }, 0);
  expect(area).toBeCloseTo(240);
});

it('uses across for ridge orientation and compass directions for the descending face', () => {
  expect(crest('gabled', { 'roof:orientation': 'across' })).toEqual(['10,0', '10,12']);
  expect(crest('skillion', { 'roof:direction': '90' })).toEqual(['0,0', '0,12']);
  expect(crest('skillion', { 'roof:direction': 'S' })).toEqual(['0,0', '20,0']);
});

it('accepts feet and uses a bounded rise for an invalid hint', () => {
  const minimum = (tags: Record<string, unknown>) => Math.min(...roofVertices('gabled', tags).map(([, , z]) => z));
  expect(minimum({ 'roof:height': '10 feet' })).toBeCloseTo(10.952);
  expect(minimum({ 'roof:height': '200m' })).toBeCloseTo(11);
});

it('closes walls and the underside around a gabled elevated building part', () => {
  const triangles = replayRoofGeometry([RECTANGLE], { height: 14, base: 2, 'roof:shape': 'gabled' })!;
  expect(triangles.filter(({ surface }) => surface === 'underside')).toHaveLength(2);
  expect(triangles.filter(({ surface }) => surface === 'wall')
    .flatMap(({ vertices }) => vertices)).toContainEqual([0, 6, 14]);
  expect(triangles.filter(({ surface }) => surface === 'wall')
    .flatMap(({ vertices }) => vertices)).toContainEqual([0, 6, 2]);
});

it.each(['flat', undefined, 'domed'])('keeps the native extrusion for roof shape %s', (shape) => {
  expect(replayRoofGeometry([RECTANGLE], { height: 14, base: 0, 'roof:shape': shape })).toBeNull();
});

it('keeps the original footprint for courtyard, concave, and self-crossing rings', () => {
  const hole: RoofPoint[] = [[3, 3], [7, 3], [7, 7], [3, 7], [3, 3]];
  const concave: RoofPoint[] = [[0, 0], [20, 0], [10, 5], [20, 12], [0, 12], [0, 0]];
  const crossed: RoofPoint[] = [[0, 0], [20, 12], [20, 0], [0, 12], [0, 0]];
  const props = { height: 10, base: 0, 'roof:shape': 'pyramidal' };
  expect(replayRoofGeometry([RECTANGLE, hole], props)).toBeNull();
  expect(replayRoofGeometry([concave], props)).toBeNull();
  expect(replayRoofGeometry([crossed], props)).toBeNull();
  expect(roofVertices('pyramidal', {}, [...RECTANGLE].reverse())).toHaveLength(12);
});
