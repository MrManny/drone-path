import type { Feature, MultiPolygon, Polygon, Position } from 'geojson';
import { difference } from 'polyclip-ts';

type Shape = Polygon | MultiPolygon;
type BuildingProperties = { height: number; base: number } & Record<string, string | number>;
export type BuildingFootprint = Feature<Shape, BuildingProperties>;

interface PositionedFootprint {
  polygons: MultiPolygon['coordinates'];
  left: number;
  right: number;
  bottom: number;
  top: number;
  vertices: number;
}

// Bounds prune unrelated footprints. Edge and work limits cap pathological intersecting shapes.
const MAX_VERTICES_PER_CLIP = 512;
const MAX_CLIP_WORK = 4_000_000;

function positioned(feature: BuildingFootprint): PositionedFootprint {
  const { geometry } = feature;
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  let left = Infinity;
  let right = -Infinity;
  let bottom = Infinity;
  let top = -Infinity;
  let vertices = 0;
  for (const polygon of polygons) {
    for (const ring of polygon) {
      vertices += ring.length;
      for (const [longitude, latitude] of ring) {
        left = Math.min(left, longitude);
        right = Math.max(right, longitude);
        bottom = Math.min(bottom, latitude);
        top = Math.max(top, latitude);
      }
    }
  }
  return { polygons, left, right, bottom, top, vertices };
}

function hasArea(ring: Position[]): boolean {
  const [x, y] = ring[0];
  let area = 0;
  for (let i = 1; i < ring.length; i++) {
    const [a, b] = ring[i - 1];
    const [c, d] = ring[i];
    area += (a - x) * (d - y) - (b - y) * (c - x);
  }
  return area !== 0;
}

function shiftedPolygons(polygons: MultiPolygon['coordinates'], shift: number): [number, number][][][] {
  return polygons.map((polygon) => polygon.map((ring) => ring.map(([x, y]) => [x + shift, y])));
}

function isPart(feature: BuildingFootprint): boolean {
  return 'building:part' in feature.properties;
}

export function resolveBuildingParts(features: BuildingFootprint[]): BuildingFootprint[] {
  const parts = features.filter((feature) => isPart(feature) && feature.properties.height > feature.properties.base)
    .map(positioned).filter(({ polygons }) => polygons.every(([outline]) => hasArea(outline)));
  if (parts.length === 0) return features;

  let remainingWork = MAX_CLIP_WORK;
  return features.flatMap((feature) => {
    if (isPart(feature) || remainingWork <= 0) return [feature];
    const envelope = positioned(feature);
    let vertices = envelope.vertices;
    const overlaps: { part: PositionedFootprint; shift: number }[] = [];
    for (const part of parts) {
      if (envelope.bottom >= part.top || envelope.top <= part.bottom) continue;
      const shift = 360 * Math.round((envelope.left - part.left) / 360);
      if (envelope.left >= part.right + shift || envelope.right <= part.left + shift) continue;
      vertices += part.vertices;
      if (vertices > MAX_VERTICES_PER_CLIP || vertices * vertices > remainingWork) return [feature];
      overlaps.push({ part, shift });
    }
    if (overlaps.length === 0) return [feature];

    remainingWork -= vertices * vertices;
    try {
      const coordinates = difference(shiftedPolygons(envelope.polygons, 0),
        ...overlaps.map(({ part, shift }) => shiftedPolygons(part.polygons, shift)),
      );
      if (coordinates.length === 0) return [];
      const geometry: Shape = coordinates.length === 1
        ? { type: 'Polygon', coordinates: coordinates[0] }
        : { type: 'MultiPolygon', coordinates };
      return [{ ...feature, geometry }];
    } catch {
      // Keep the original envelope if clipping malformed source geometry fails.
      return [feature];
    }
  });
}
