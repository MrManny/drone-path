import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import { z } from 'zod';
import { resolveBuildingParts } from './buildingparts.js';
import type { BuildingFootprint } from './buildingparts.js';

export const MAX_BUILDING_ELEMENTS = 5_000;
export const MAX_VEGETATION_ELEMENTS = 10_000;
export const MAX_OVERPASS_ELEMENTS = MAX_BUILDING_ELEMENTS + MAX_VEGETATION_ELEMENTS + 2;
export const DEFAULT_BUILDING_HEIGHT = 6;
const METERS_PER_FLOOR = 3;
const OSM_POINT = z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) });
const OSM_MEMBER = z.object({ type: z.string(), ref: z.number(), role: z.string(), geometry: z.array(OSM_POINT).optional() });
const OSM_ELEMENT = z.object({
  type: z.string(), id: z.number(),
  lat: z.number().min(-90).max(90).optional(),
  lon: z.number().min(-180).max(180).optional(),
  tags: z.record(z.string(), z.string()).optional(),
  geometry: z.array(OSM_POINT).optional(), members: z.array(OSM_MEMBER).optional(),
});
export const OSM_RESPONSE = z.object({
  elements: z.array(OSM_ELEMENT).max(MAX_OVERPASS_ELEMENTS),
  remark: z.string().optional(),
});

export type OsmPosition = [number, number];
export type OsmRing = OsmPosition[];
export type OsmTags = Record<string, string>;
export type OsmElement = z.infer<typeof OSM_ELEMENT>;
type Shape = Polygon | MultiPolygon;

export function meters(raw: string | undefined): number | null {
  const match = raw?.trim().match(/^(\d+(?:\.\d+)?)\s*(m|ft|'|feet)?$/i);
  if (!match) return null;
  const value = Number(match[1]) * (match[2] && match[2].toLowerCase() !== 'm' ? 0.3048 : 1);
  return Number.isFinite(value) ? value : null;
}

export function buildingHeights(tags: OsmTags): { height: number; base: number } {
  const height = meters(tags.height);
  const levels = /^\d+(?:\.\d+)?$/.test(tags['building:levels']?.trim() ?? '')
    ? Number(tags['building:levels']) : 0;
  const estimate = levels * METERS_PER_FLOOR;
  const top = height && height > 0 ? height : (estimate > 0 && Number.isFinite(estimate) ? estimate : DEFAULT_BUILDING_HEIGHT);
  return { height: top, base: Math.min(meters(tags.min_height) ?? 0, top) };
}

export function positions(geometry: z.infer<typeof OSM_POINT>[]): OsmRing {
  return geometry.map(({ lon, lat }) => [lon, lat]);
}

function matches(a: OsmPosition, b: OsmPosition): boolean {
  return a[0] === b[0] && a[1] === b[1];
}

export function closed(ring: OsmRing): boolean {
  return ring.length >= 4 && matches(ring[0], ring[ring.length - 1]);
}

function joinRings(segments: OsmRing[]): OsmRing[] {
  const endpoints = new Map<string, number[]>();
  const key = (position: OsmPosition) => position.join(',');
  const used = new Set<number>();
  for (const [index, segment] of segments.entries()) {
    for (const endpoint of [key(segment[0]), key(segment[segment.length - 1])]) {
      const adjacent = endpoints.get(endpoint) ?? [];
      adjacent.push(index);
      endpoints.set(endpoint, adjacent);
    }
  }
  const rings: OsmRing[] = [];
  for (const [index, ring] of segments.entries()) {
    if (used.has(index)) continue;
    used.add(index);
    while (!closed(ring)) {
      const last = ring[ring.length - 1];
      const adjacent = endpoints.get(key(last));
      let nextIndex = adjacent?.pop();
      while (nextIndex !== undefined && used.has(nextIndex)) nextIndex = adjacent?.pop();
      if (nextIndex === undefined) break;
      used.add(nextIndex);
      const next = segments[nextIndex];
      if (!matches(next[0], last)) next.reverse();
      for (let i = 1; i < next.length; i++) ring.push(next[i]);
    }
    if (closed(ring)) rings.push(ring);
  }
  return rings;
}

export function localLongitude(lon: number, origin: number): number {
  return lon + 360 * Math.round((origin - lon) / 360);
}

export function contains(ring: OsmRing, [x, y]: OsmPosition): boolean {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const [lonA, aY] = ring[i - 1];
    const [lonB, bY] = ring[i];
    const aX = localLongitude(lonA, x);
    const bX = localLongitude(lonB, x);
    if ((aY > y) !== (bY > y) && x < aX + (bX - aX) * (y - aY) / (bY - aY)) inside = !inside;
  }
  return inside;
}

export function relationPolygons(element: OsmElement): OsmRing[][] {
  const outer: OsmRing[] = [];
  const inner: OsmRing[] = [];
  for (const member of element.members ?? []) {
    if (member.type !== 'way' || !member.geometry || member.geometry.length < 2) continue;
    if (member.role === 'inner') inner.push(positions(member.geometry));
    if (member.role === 'outer' || member.role === '') outer.push(positions(member.geometry));
  }
  const polygons = joinRings(outer).map((ring) => [ring]);
  const holes = joinRings(inner);
  if (polygons.length * holes.length > 10_000) throw new Error('building relation is too complex');
  for (const hole of holes) polygons.find(([ring]) => contains(ring, hole[0]))?.push(hole);
  return polygons;
}

function buildingPartTag(tags: OsmTags | undefined): string | undefined {
  const value = tags?.['building:part'];
  return value && value !== 'no' ? value : undefined;
}

function hasBuildingTag(tags: OsmTags | undefined): boolean {
  if (!tags) return false;
  return (tags.building !== undefined && tags.building !== 'no') || buildingPartTag(tags) !== undefined;
}

export function isVegetationTags(tags: OsmTags | undefined): boolean {
  if (!tags) return false;
  return tags.natural === 'tree' || tags.natural === 'tree_row' || tags.natural === 'wood' || tags.landuse === 'forest';
}

function buildingFeature(element: OsmElement, polygons: OsmRing[][]): BuildingFootprint {
  const tags = element.tags ?? {};
  // Keep local rings continuous when the polygon itself straddles the dateline.
  const [[[anchor]]] = polygons;
  const coordinates = polygons.map((polygon) => polygon.map((ring) =>
    ring.map(([lon, lat]) => [localLongitude(lon, anchor[0]), lat]),
  ));
  const properties: BuildingFootprint['properties'] = buildingHeights(tags);
  const part = buildingPartTag(tags);
  if (part) properties['building:part'] = part;
  for (const [key, value] of Object.entries(tags)) {
    if (key === 'building:colour' || key === 'building:levels' || key.startsWith('roof:')) properties[key] = value;
  }
  return {
    type: 'Feature', id: `${element.type}/${element.id}`, properties,
    geometry: coordinates.length === 1
      ? { type: 'Polygon', coordinates: coordinates[0] }
      : { type: 'MultiPolygon', coordinates },
  };
}

export function decodeBuildingElements(elements: OsmElement[]): FeatureCollection<Shape> {
  const candidates = elements.filter((element) => hasBuildingTag(element.tags) || !isVegetationTags(element.tags));
  if (candidates.length > MAX_BUILDING_ELEMENTS) throw new Error('building lookup exceeded element limit');
  // Keep the same clipping work order regardless of the provider's output order.
  candidates.sort((a, b) => a.id - b.id);
  const features: BuildingFootprint[] = [];
  const relationOutlines = new Set<number>();
  for (const element of candidates) {
    if (element.type !== 'relation') continue;
    const polygons = relationPolygons(element);
    if (!polygons.length) continue;
    features.push(buildingFeature(element, polygons));
    for (const member of element.members ?? []) {
      if (member.type === 'way' && (member.role === 'outer' || member.role === '')) relationOutlines.add(member.ref);
    }
  }
  for (const element of candidates) {
    if (element.type !== 'way' || !element.geometry ||
      (relationOutlines.has(element.id) && !buildingPartTag(element.tags))) continue;
    const ring = positions(element.geometry);
    if (closed(ring)) features.push(buildingFeature(element, [[ring]]));
  }
  return { type: 'FeatureCollection', features: resolveBuildingParts(features) };
}

export function decodeBuildings(raw: unknown): FeatureCollection<Shape> {
  const { elements, remark } = OSM_RESPONSE.parse(raw);
  if (remark) throw new Error('overpass did not complete the building lookup');
  return decodeBuildingElements(elements);
}
