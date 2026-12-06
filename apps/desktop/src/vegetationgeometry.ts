import { DEG_TO_RAD, EARTH_RADIUS_M } from 'drone-path-core/geo';
import type { Bbox } from 'drone-path-core/geo';
import type { ReplayBuildingData, ReplayTreeInstance, TreeSpecies } from '#shared/ipc.js';
import {
  closed,
  contains,
  decodeBuildingElements,
  isVegetationTags,
  localLongitude,
  meters,
  OSM_RESPONSE,
  positions,
  relationPolygons,
} from './buildinggeometry.js';
import type { OsmElement, OsmPosition, OsmRing, OsmTags } from './buildinggeometry.js';

export const MAX_TREE_INSTANCES = 10_000;
const METERS_PER_DEGREE = DEG_TO_RAD * EARTH_RADIUS_M;
const DEFAULT_FOREST_SPACING_M = 11;
const MIN_ROW_SPACING_M = 10;
const FOREST_GAP_RATE = 0.08;
const MIN_TREE_HEIGHT_M = 1.5;
const MAX_TREE_HEIGHT_M = 80;
const MIN_CROWN_M = 1;
const MAX_CROWN_M = 35;

const CONIFER_GENERA = new Set([
  'abies', 'cedrus', 'cupressus', 'juniperus', 'larix',
  'picea', 'pinus', 'pseudotsuga', 'sequoia', 'taxus', 'thuja', 'tsuga',
]);

function hashUnit(a: number, b: number, salt: number): number {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca77) ^ Math.imul(salt | 0, 0xc2b2ae3d)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0;
  return h / 4294967296;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function metersPerDegLon(lat: number): number {
  return METERS_PER_DEGREE * Math.max(0.1, Math.cos(lat * DEG_TO_RAD));
}

function isConiferTaxon(tags: OsmTags): boolean {
  const raw = tags.genus ?? tags.species;
  if (!raw) return false;
  const firstWord = raw.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  return CONIFER_GENERA.has(firstWord);
}

function resolveSpecies(tags: OsmTags, seed: number, mixedDefault: boolean): TreeSpecies {
  const leafType = tags.leaf_type?.trim().toLowerCase();
  if (leafType === 'needleleaved') return 'needleleaved';
  if (leafType === 'broadleaved') return 'broadleaved';
  if (isConiferTaxon(tags)) return 'needleleaved';
  if (leafType === 'mixed' || mixedDefault) {
    return hashUnit(seed, 3, 17) < 0.45 ? 'needleleaved' : 'broadleaved';
  }
  return 'broadleaved';
}

function resolveHeight(tags: OsmTags, seed: number, salt: number, forest: boolean): number {
  const tagged = meters(tags.height);
  if (tagged !== null && tagged > 0) return clamp(tagged, MIN_TREE_HEIGHT_M, MAX_TREE_HEIGHT_M);
  const base = forest ? 10.0 : 8.5;
  const spread = forest ? 7.0 : 5.0;
  return base + hashUnit(seed, salt, 31) * spread;
}

function resolveCrown(tags: OsmTags, height: number, species: TreeSpecies, seed: number, salt: number): number {
  const tagged = meters(tags.diameter_crown);
  if (tagged !== null && tagged > 0) return clamp(tagged, MIN_CROWN_M, MAX_CROWN_M);
  const ratio = species === 'needleleaved'
    ? 0.34 + hashUnit(seed, salt, 53) * 0.12
    : 0.48 + hashUnit(seed, salt, 53) * 0.16;
  return clamp(height * ratio, MIN_CROWN_M, MAX_CROWN_M);
}

function makeInstance(
  lon: number,
  lat: number,
  tags: OsmTags,
  seed: number,
  salt: number,
  forest: boolean,
): ReplayTreeInstance {
  const species = resolveSpecies(tags, seed, forest);
  const height = resolveHeight(tags, seed, salt, forest);
  const crown = resolveCrown(tags, height, species, seed, salt);
  const variant = Math.floor(hashUnit(seed, salt, 71) * 3) as 0 | 1 | 2;
  const yaw = hashUnit(seed, salt, 89) * Math.PI * 2;
  const tint = 0.91 + hashUnit(seed, salt, 103) * 0.18;
  return { lon, lat, height, crown, species, variant, yaw, tint };
}

function ringBounds(ring: OsmRing): Bbox {
  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
  const origin = ring[0]?.[0] ?? 0;
  for (const [lon, lat] of ring) {
    const wrapped = localLongitude(lon, origin);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
    minLon = Math.min(minLon, wrapped);
    maxLon = Math.max(maxLon, wrapped);
  }
  return { minLat, maxLat, minLon, maxLon };
}

function clipBounds(poly: Bbox, limit?: Bbox): Bbox | null {
  if (!limit) return poly;
  const origin = (poly.minLon + poly.maxLon) / 2;
  const limitMinLon = localLongitude(limit.minLon, origin);
  const limitMaxLon = limitMinLon + (limit.maxLon - limit.minLon);
  const minLat = Math.max(poly.minLat, limit.minLat);
  const maxLat = Math.min(poly.maxLat, limit.maxLat);
  const minLon = Math.max(poly.minLon, limitMinLon);
  const maxLon = Math.min(poly.maxLon, limitMaxLon);
  if (minLat >= maxLat || minLon >= maxLon) return null;
  return { minLat, maxLat, minLon, maxLon };
}

function ringAreaM2(ring: OsmRing): number {
  if (ring.length < 4) return 0;
  const [originLon, originLat] = ring[0];
  const lonScale = metersPerDegLon(originLat);
  let sum = 0;
  for (let i = 1; i < ring.length; i++) {
    const [lonA, latA] = ring[i - 1];
    const [lonB, latB] = ring[i];
    const xA = (localLongitude(lonA, originLon) - originLon) * lonScale;
    const yA = (latA - originLat) * METERS_PER_DEGREE;
    const xB = (localLongitude(lonB, originLon) - originLon) * lonScale;
    const yB = (latB - originLat) * METERS_PER_DEGREE;
    sum += xA * yB - xB * yA;
  }
  return Math.abs(sum) / 2;
}

function insidePolygon(rings: OsmRing[], point: OsmPosition): boolean {
  if (!contains(rings[0], point)) return false;
  for (let i = 1; i < rings.length; i++) {
    if (contains(rings[i], point)) return false;
  }
  return true;
}

function sampleTreeRow(element: OsmElement, trees: ReplayTreeInstance[], limit: number): void {
  const coords = element.geometry;
  if (!coords || coords.length < 2) return;
  const tags = element.tags ?? {};
  const species = resolveSpecies(tags, element.id, false);
  const baseHeight = resolveHeight(tags, element.id, 1, false);
  const baseCrown = resolveCrown(tags, baseHeight, species, element.id, 1);
  const spacing = Math.max(baseCrown * 1.15, MIN_ROW_SPACING_M);
  let carry = 0;
  let salt = 1;

  for (let i = 1; i < coords.length && trees.length < limit; i++) {
    const a = coords[i - 1];
    const b = coords[i];
    const midLat = (a.lat + b.lat) / 2;
    const lonScale = metersPerDegLon(midLat);
    const dx = (localLongitude(b.lon, a.lon) - a.lon) * lonScale;
    const dy = (b.lat - a.lat) * METERS_PER_DEGREE;
    const length = Math.hypot(dx, dy);
    if (length < 0.5) continue;

    const nx = -dy / length;
    const ny = dx / length;
    let dist = carry === 0 ? 0 : spacing - carry;
    while (dist <= length && trees.length < limit) {
      const t = dist / length;
      const jitter = (hashUnit(element.id, salt, 11) - 0.5) * 1.2;
      const lon = a.lon + (dx * t + nx * jitter) / lonScale;
      const lat = a.lat + (dy * t + ny * jitter) / METERS_PER_DEGREE;
      trees.push(makeInstance(lon, lat, tags, element.id, salt++, false));
      dist += spacing;
    }
    carry = length - (dist - spacing);
  }
}

interface ForestPolygon {
  id: number;
  tags: OsmTags;
  rings: OsmRing[];
  areaM2: number;
  scatterBounds: Bbox;
}

function isForestTags(tags: OsmTags | undefined): boolean {
  return tags?.landuse === 'forest' || tags?.natural === 'wood';
}

function collectForests(elements: OsmElement[], searchBounds?: Bbox): ForestPolygon[] {
  const forests: ForestPolygon[] = [];
  const relationOuters = new Set<number>();

  const pushPolygon = (id: number, tags: OsmTags, rings: OsmRing[]) => {
    const outer = rings[0];
    if (!outer) return;
    const clipped = clipBounds(ringBounds(outer), searchBounds);
    if (!clipped) return;
    let areaM2 = ringAreaM2(outer);
    for (let i = 1; i < rings.length; i++) areaM2 = Math.max(0, areaM2 - ringAreaM2(rings[i]));
    if (areaM2 < 25) return;
    const boxAreaM2 = (clipped.maxLat - clipped.minLat) * METERS_PER_DEGREE *
      (clipped.maxLon - clipped.minLon) * metersPerDegLon((clipped.minLat + clipped.maxLat) / 2);
    forests.push({ id, tags, rings, areaM2: Math.min(areaM2, boxAreaM2), scatterBounds: clipped });
  };

  for (const element of elements) {
    if (element.type !== 'relation' || !isForestTags(element.tags)) continue;
    for (const rings of relationPolygons(element)) pushPolygon(element.id, element.tags ?? {}, rings);
    for (const member of element.members ?? []) {
      if (member.type === 'way' && (member.role === 'outer' || member.role === '')) relationOuters.add(member.ref);
    }
  }

  for (const element of elements) {
    if (element.type !== 'way' || !isForestTags(element.tags) || !element.geometry || relationOuters.has(element.id)) continue;
    const ring = positions(element.geometry);
    if (closed(ring)) pushPolygon(element.id, element.tags ?? {}, [ring]);
  }
  return forests;
}

function scatterForest(
  forest: ForestPolygon,
  spacingM: number,
  trees: ReplayTreeInstance[],
  limit: number,
): void {
  const { minLat, maxLat, minLon, maxLon } = forest.scatterBounds;
  const midLat = (minLat + maxLat) / 2;
  const lonScale = metersPerDegLon(midLat);
  const dLat = spacingM / METERS_PER_DEGREE;
  const dLon = spacingM / lonScale;
  const cols = Math.ceil((maxLon - minLon) / dLon);
  const rows = Math.ceil((maxLat - minLat) / dLat);

  for (let row = 0; row < rows && trees.length < limit; row++) {
    for (let col = 0; col < cols && trees.length < limit; col++) {
      const cellSeed = row * 131_071 + col;
      if (hashUnit(forest.id, cellSeed, 7) < FOREST_GAP_RATE) continue;
      const jx = (hashUnit(forest.id, cellSeed, 13) - 0.5) * 0.8;
      const jy = (hashUnit(forest.id, cellSeed, 19) - 0.5) * 0.8;
      const lon = minLon + (col + 0.5 + jx) * dLon;
      const lat = minLat + (row + 0.5 + jy) * dLat;
      if (lon < minLon || lon > maxLon || lat < minLat || lat > maxLat) continue;
      if (!insidePolygon(forest.rings, [lon, lat])) continue;
      trees.push(makeInstance(lon, lat, forest.tags, forest.id, cellSeed + 1, true));
    }
  }
}

export function decodeVegetationElements(elements: OsmElement[], searchBounds?: Bbox): ReplayTreeInstance[] {
  const veg = elements.filter((element) => isVegetationTags(element.tags));
  veg.sort((a, b) => a.id - b.id);

  const trees: ReplayTreeInstance[] = [];
  for (const element of veg) {
    if (trees.length >= MAX_TREE_INSTANCES) break;
    if (element.type !== 'node' || element.tags?.natural !== 'tree') continue;
    if (element.lat === undefined || element.lon === undefined) continue;
    trees.push(makeInstance(element.lon, element.lat, element.tags, element.id, 1, false));
  }

  for (const element of veg) {
    if (trees.length >= MAX_TREE_INSTANCES) break;
    if (element.type === 'way' && element.tags?.natural === 'tree_row') {
      sampleTreeRow(element, trees, MAX_TREE_INSTANCES);
    }
  }

  const remaining = MAX_TREE_INSTANCES - trees.length;
  if (remaining <= 0) return trees;

  const forests = collectForests(veg, searchBounds);
  if (forests.length === 0) return trees;

  const totalArea = forests.reduce((sum, forest) => sum + forest.areaM2, 0);
  const spacing = Math.max(DEFAULT_FOREST_SPACING_M, Math.sqrt(totalArea / remaining));
  for (const forest of forests) {
    if (trees.length >= MAX_TREE_INSTANCES) break;
    scatterForest(forest, spacing, trees, MAX_TREE_INSTANCES);
  }
  return trees;
}

export function decodeSurroundings(
  raw: unknown,
  searchBounds?: Bbox,
): { buildings: ReplayBuildingData; trees: ReplayTreeInstance[] } {
  const { elements, remark } = OSM_RESPONSE.parse(raw);
  if (remark) throw new Error('overpass did not complete the lookup');
  return {
    buildings: decodeBuildingElements(elements),
    trees: decodeVegetationElements(elements, searchBounds),
  };
}
