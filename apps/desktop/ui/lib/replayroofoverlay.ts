import type { Feature, Polygon, Position } from 'geojson';
import { LngLat, MercatorCoordinate } from 'maplibre-gl';
import type { GeoJSONSource, Map } from 'maplibre-gl';
import type { ReplayBuildingData } from 'drone-path-desktop/shared/ipc';
import { isShapedRoof, replayRoofGeometry } from './replayroofgeometry.js';
import type { RoofPoint, RoofVertex } from './replayroofgeometry.js';
import { REPLAY_ROOFS, replayRoofLayer } from './replayrooflayer.js';

const MAX_SHAPED_POLYGONS = 1_000;
const MAX_TRIANGLES = 30_000;
export const DEFAULT_BUILDING_COLOR = '#b4afa7';

type RGB = [number, number, number];
interface RoofPiece {
  footprint: Feature<Polygon>;
  origin: MercatorCoordinate;
  scale: number;
  triangles: NonNullable<ReturnType<typeof replayRoofGeometry>>;
}

function pickRoof(footprint: Feature<Polygon>, referenceX: number): RoofPiece | null {
  const rings = footprint.geometry.coordinates;
  const point = rings[0]?.[0];
  if (!point || rings.length !== 1) return null;
  const origin = MercatorCoordinate.fromLngLat(new LngLat(point[0], point[1]));
  origin.x += Math.round(referenceX - origin.x);
  const scale = origin.meterInMercatorCoordinateUnits();
  const local = ([lng, lat]: Position): RoofPoint => {
    const { x, y } = MercatorCoordinate.fromLngLat(new LngLat(lng, lat));
    return [(x + Math.round(origin.x - x) - origin.x) / scale, (y - origin.y) / scale];
  };
  const triangles = replayRoofGeometry(rings.map((ring) => ring.map(local)), footprint.properties ?? {});
  return triangles ? { footprint, origin, scale, triangles } : null;
}

function selectPieces(data: ReplayBuildingData, referenceX: number) {
  const flat: ReplayBuildingData['features'] = [];
  const pending: RoofPiece[] = [];
  let remainingTriangles = MAX_TRIANGLES;
  let remainingPieces = MAX_SHAPED_POLYGONS;
  for (const feature of data.features) {
    const shape = feature.properties?.['roof:shape'];
    if (!isShapedRoof(shape)) {
      flat.push(feature);
      continue;
    }
    const polygons = feature.geometry.type === 'Polygon' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
    for (const coordinates of polygons) {
      const footprint: Feature<Polygon> = { ...feature, geometry: { type: 'Polygon', coordinates } };
      const piece = remainingPieces-- > 0 && remainingTriangles > 0 ? pickRoof(footprint, referenceX) : null;
      if (!piece || piece.triangles.length > remainingTriangles) {
        flat.push(footprint);
        continue;
      }
      pending.push(piece);
      remainingTriangles -= piece.triangles.length;
    }
  }
  return { flat, pending };
}

function solidColor(
  canvas: CanvasRenderingContext2D | null, value: unknown, fallback: string,
): string {
  if (!canvas || typeof value !== 'string') return fallback;
  canvas.fillStyle = fallback;
  canvas.fillStyle = value;
  return /^#[\da-f]{6}$/i.test(canvas.fillStyle) ? canvas.fillStyle : fallback;
}

function rgb(hex: string): RGB {
  return [1, 3, 5].map((start) => Number.parseInt(hex.slice(start, start + 2), 16) / 255) as RGB;
}

function shade([a, b, c]: [RoofVertex, RoofVertex, RoofVertex], surface: 'roof' | 'wall' | 'underside'): number {
  if (surface === 'underside') return 0.58;
  const u = b.map((value, i) => value - a[i]);
  const v = c.map((value, i) => value - a[i]);
  const x = u[1] * v[2] - u[2] * v[1];
  const y = u[2] * v[0] - u[0] * v[2];
  const z = u[0] * v[1] - u[1] * v[0];
  const length = Math.hypot(x, y, z);
  return length > 0 ? 0.74 + 0.26 * (0.4 * x - 0.4 * y + 0.82 * z) / length : 0.74;
}

function groundHeight(map: Map, piece: RoofPiece): number | null {
  // The public queryTerrainElevation returns 0 both for sea level and for an
  // unloaded DEM. Sample the drawn terrain so the flat fallback survives gaps.
  if (!map.terrain) return null;
  let lowest = Infinity;
  for (const [lng, lat] of piece.footprint.geometry.coordinates[0].slice(0, -1)) {
    const elevation = map.terrain.getDrawnElevationForLngLat(new LngLat(lng, lat));
    if (elevation === undefined || !Number.isFinite(elevation)) return null;
    lowest = Math.min(lowest, elevation);
  }
  return lowest;
}

function buildVertices(
  piece: RoofPiece, ground: number, anchor: MercatorCoordinate, colors: CanvasRenderingContext2D | null,
): Float32Array<ArrayBuffer> {
  const props = piece.footprint.properties;
  const wallHex = solidColor(colors, props?.['building:colour'], DEFAULT_BUILDING_COLOR);
  const wall = rgb(wallHex);
  const roof = rgb(solidColor(colors, props?.['roof:colour'], wallHex));
  const vertices = new Float32Array(piece.triangles.length * 18);
  let cursor = 0;
  for (const triangle of piece.triangles) {
    const light = shade(triangle.vertices, triangle.surface);
    const color = (triangle.surface === 'roof' ? roof : wall).map((component) => component * light);
    for (const [x, y, z] of triangle.vertices) {
      vertices.set([
        piece.origin.x - anchor.x + x * piece.scale,
        piece.origin.y - anchor.y + y * piece.scale,
        (ground + z) * piece.scale,
        ...color,
      ], cursor);
      cursor += 6;
    }
  }
  return vertices;
}

export function showReplayRoofs(map: Map, sourceId: string, data: ReplayBuildingData): () => void {
  if (!data.features.some((feature) => isShapedRoof(feature.properties?.['roof:shape']))) return () => {};
  const geojson = map.getSource<GeoJSONSource>(sourceId);
  if (!geojson) return () => {};
  const source = geojson;
  const anchor = MercatorCoordinate.fromLngLat(map.getCenter());
  const pieces = selectPieces(data, anchor.x);
  if (!pieces.pending.length) return () => {};
  const renderer = replayRoofLayer(anchor);
  const colors = document.createElement('canvas').getContext('2d');
  const buffers: Float32Array<ArrayBuffer>[] = [];
  let pending = pieces.pending;
  let closed = false;

  function clear() {
    closed = true;
    map.off('idle', update);
    if (map.getLayer(REPLAY_ROOFS)) map.removeLayer(REPLAY_ROOFS);
  }

  function fallBack() {
    if (closed) return;
    clear();
    void source.setData(data).catch(() => {});
  }

  function update() {
    if (closed) return;
    const remaining: RoofPiece[] = [];
    const fresh: Float32Array<ArrayBuffer>[] = [];
    try {
      for (const piece of pending) {
        const ground = groundHeight(map, piece);
        if (ground === null) remaining.push(piece);
        else fresh.push(buildVertices(piece, ground, anchor, colors));
      }
      if (!fresh.length) return;
      buffers.push(...fresh);
      const vertices = new Float32Array(buffers.reduce((length, buffer) => length + buffer.length, 0));
      let offset = 0;
      for (const buffer of buffers) {
        vertices.set(buffer, offset);
        offset += buffer.length;
      }
      if (!renderer.upload(vertices)) {
        fallBack();
        return;
      }
      pending = remaining;
      if (!pending.length) map.off('idle', update);
      void source.setData({
        type: 'FeatureCollection',
        features: [...pieces.flat, ...pending.map(({ footprint }) => footprint)],
      }).catch(fallBack);
    } catch {
      fallBack();
    }
  }

  try {
    map.addLayer(renderer.layer, 'replay-flight');
    map.on('idle', update);
    update();
  } catch {
    fallBack();
  }
  return clear;
}
