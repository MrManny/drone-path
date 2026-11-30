import type { Feature, Polygon, Position } from 'geojson';
import { LngLat, MercatorCoordinate } from 'maplibre-gl';
import type { GeoJSONSource, Map } from 'maplibre-gl';
import type { ReplayBuildingData } from 'drone-path-desktop/shared/ipc';
import { isShapedRoof, replayRoofGeometry } from './replayroofgeometry.js';
import type { RoofPoint, RoofVertex } from './replayroofgeometry.js';
import { REPLAY_ROOFS, replayRoofLayer } from './replayrooflayer.js';

const MAX_SHAPED_POLYGONS = 1_000;
const MAX_TRIANGLES = 30_000;
const RESAMPLE_DELAY_MS = 250;
const ELEVATION_CHANGE_M = 0.25;
const WALL_SKIRT_M = 0.5;
export const DEFAULT_BUILDING_COLOR = '#b4afa7';

type RGB = [number, number, number];
interface TerrainRange {
  lowest: number;
  highest: number;
}

interface GroundedMesh {
  ground: TerrainRange;
  vertices: Float32Array<ArrayBuffer>;
}

interface RoofPiece {
  footprint: Feature<Polygon>;
  origin: MercatorCoordinate;
  scale: number;
  base: number;
  eaves: number;
  samples: LngLat[];
  mesh?: GroundedMesh;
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
  if (!triangles) return null;
  const samples = rings[0].slice(0, -1).map(([lng, lat]) => new LngLat(lng, lat));
  samples.push(new LngLat(
    samples.reduce((sum, { lng }) => sum + lng, 0) / samples.length,
    samples.reduce((sum, { lat }) => sum + lat, 0) / samples.length,
  ));
  let eaves = Infinity;
  for (const { surface, vertices } of triangles) {
    if (surface === 'roof') eaves = Math.min(eaves, ...vertices.map((vertex) => vertex[2]));
  }
  const base = Number(footprint.properties?.base);
  return { footprint, origin, scale, base, eaves, samples, triangles };
}

function selectPieces(data: ReplayBuildingData, referenceX: number) {
  const flat: ReplayBuildingData['features'] = [];
  const shaped: RoofPiece[] = [];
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
      shaped.push(piece);
      remainingTriangles -= piece.triangles.length;
    }
  }
  return { flat, shaped };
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

function terrainRange(map: Map, samples: LngLat[]): TerrainRange | null {
  // A zero from queryTerrainElevation could also mean the DEM is unavailable.
  if (!map.terrain) return null;
  let lowest = Infinity;
  let highest = -Infinity;
  for (const location of samples) {
    const elevation = map.terrain.getDrawnElevationForLngLat(location);
    if (elevation === undefined || !Number.isFinite(elevation)) return null;
    lowest = Math.min(lowest, elevation);
    highest = Math.max(highest, elevation);
  }
  return { lowest, highest };
}

function elevationChanged(previous: TerrainRange, next: TerrainRange): boolean {
  return Math.abs(previous.lowest - next.lowest) >= ELEVATION_CHANGE_M ||
    Math.abs(previous.highest - next.highest) >= ELEVATION_CHANGE_M;
}

function buildVertices(
  piece: RoofPiece, ground: TerrainRange, anchor: MercatorCoordinate, colors: CanvasRenderingContext2D | null,
): Float32Array<ArrayBuffer> {
  // OSM measures building height from the lowest ground contact. Shift the
  // level roof only if the uphill eave would otherwise cut into the terrain.
  const datum = Math.max(ground.lowest, ground.highest + WALL_SKIRT_M - piece.eaves);
  const props = piece.footprint.properties;
  const wallHex = solidColor(colors, props?.['building:colour'], DEFAULT_BUILDING_COLOR);
  const wall = rgb(wallHex);
  const roof = rgb(solidColor(colors, props?.['roof:colour'], wallHex));
  const vertices = new Float32Array(piece.triangles.length * 18);
  let cursor = 0;
  for (const triangle of piece.triangles) {
    const light = shade(triangle.vertices, triangle.surface);
    const color = (triangle.surface === 'roof' ? roof : wall).map((component) => component * light);
    for (const [index, [x, y, z]] of triangle.vertices.entries()) {
      // Terrain hides the skirt on sloping ground. An elevated building part
      // keeps its tagged clearance and underside.
      const elevation = index < triangle.bottomVertices && piece.base === 0 ? ground.lowest - WALL_SKIRT_M : datum + z;
      vertices.set([
        piece.origin.x - anchor.x + x * piece.scale,
        piece.origin.y - anchor.y + y * piece.scale,
        elevation * piece.scale,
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
  if (!pieces.shaped.length) return () => {};
  const renderer = replayRoofLayer(anchor);
  const colors = document.createElement('canvas').getContext('2d');
  let coverage: ReturnType<Map['terrain']['getCoverageIndex']> = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  function clear() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    map.off('render', scheduleUpdate);
    map.off('remove', clear);
    if (map.getLayer(REPLAY_ROOFS)) map.removeLayer(REPLAY_ROOFS);
  }

  function fallBack() {
    if (closed) return;
    clear();
    void source.setData(data).catch(() => {});
  }

  function update() {
    if (closed) return;
    let changed = false;
    let visibilityChanged = false;
    try {
      coverage = map.terrain?.getCoverageIndex() ?? null;
      for (const piece of pieces.shaped) {
        const ground = terrainRange(map, piece.samples);
        const previous = piece.mesh;
        if (ground && (!previous || elevationChanged(previous.ground, ground))) {
          piece.mesh = { ground, vertices: buildVertices(piece, ground, anchor, colors) };
          changed = true;
        } else if (!ground && previous) {
          piece.mesh = undefined;
          changed = true;
        }
        visibilityChanged ||= Boolean(piece.mesh) !== Boolean(previous);
      }
      if (!changed) return;
      const buffers = pieces.shaped.flatMap(({ mesh }) => mesh ? [mesh.vertices] : []);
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
      if (visibilityChanged) {
        void source.setData({
          type: 'FeatureCollection',
          features: [...pieces.flat, ...pieces.shaped.filter(({ mesh }) => !mesh).map(({ footprint }) => footprint)],
        }).catch(fallBack);
      }
      map.triggerRepaint();
    } catch {
      fallBack();
    }
  }

  function scheduleUpdate() {
    // The coverage index changes when drawn DEM tiles change, including
    // during Follow playback. Coalesce those changes outside the draw call.
    if (closed || timer !== undefined || (map.terrain?.getCoverageIndex() ?? null) === coverage) return;
    timer = setTimeout(() => {
      timer = undefined;
      update();
    }, RESAMPLE_DELAY_MS);
  }

  try {
    map.addLayer(renderer.layer, 'replay-flight');
    map.on('render', scheduleUpdate);
    map.on('remove', clear);
    update();
  } catch {
    fallBack();
  }
  return clear;
}
