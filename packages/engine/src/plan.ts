import { MIN_DIMENSION } from './config.js';
import type { MapStyle, RenderConfig } from './config.js';
import { project } from 'drone-path-core/geo';
import type { Bbox, MercatorPixel } from 'drone-path-core/geo';
import { TILE_SOURCES } from './tilesources.js';

export interface TileCoord {
  z: number;
  x: number;
  y: number;
}

export interface TrackPoints {
  lat: readonly number[];
  lon: readonly number[];
}

interface OverviewPlanOptions {
  bbox: Bbox;
  width: number;
  height: number;
  maxZoom?: number;
  zoomOut?: number;
  follow?: boolean;
  maxNativeZoom?: number | null;
  zoomOverride?: number;
  track?: TrackPoints;
}

export interface OverviewPlan {
  centerPx: MercatorPixel;
  zoom: number;
  tiles: TileCoord[];
}

const MIN_ZOOM = 2;
const HOVER_ZOOM_FLOOR = 16;
const MIN_TRACK_SPAN_PX = 80;
const TILE_SIZE_PX = 256;

/** The zoom levels the planner renders: the floor and the map style's tile maximum. */
export function zoomLimits(style: MapStyle): { min: number; max: number } {
  return { min: MIN_ZOOM, max: TILE_SOURCES[style].maxZoom || 19 };
}

function fitZoomToTrack(
  bbox: Bbox,
  availW: number,
  availH: number,
  maxZoom: number,
): number {
  for (let zoom = maxZoom; zoom >= MIN_ZOOM; zoom--) {
    const northWest = project(bbox.minLon, bbox.maxLat, zoom);
    const southEast = project(bbox.maxLon, bbox.minLat, zoom);
    const fits =
      southEast.x - northWest.x <= availW &&
      southEast.y - northWest.y <= availH;
    if (fits) return zoom;
  }
  return MIN_ZOOM;
}

function pullBackTinyTracks(zoom: number, bbox: Bbox): number {
  while (zoom > HOVER_ZOOM_FLOOR) {
    const northWest = project(bbox.minLon, bbox.maxLat, zoom);
    const southEast = project(bbox.maxLon, bbox.minLat, zoom);
    const spansEnough =
      southEast.x - northWest.x >= MIN_TRACK_SPAN_PX ||
      southEast.y - northWest.y >= MIN_TRACK_SPAN_PX;
    if (spansEnough) break;
    zoom--;
  }
  return zoom;
}

function tilesCovering(
  centerPx: MercatorPixel,
  trackSpanPx: MercatorPixel,
  zoom: number,
  width: number,
  height: number,
  follow: boolean,
  maxNativeZoom: number | null,
  track?: TrackPoints,
): TileCoord[] {
  const tileZoom = maxNativeZoom
    ? Math.min(zoom, maxNativeZoom)
    : zoom;
  const scale = 2 ** (tileZoom - zoom);
  const maxTileIndex = 2 ** tileZoom - 1;

  if (follow && track && track.lat.length > 0) {
    const halfW = (width / 2 + TILE_SIZE_PX) * scale;
    const halfH = (height / 2 + TILE_SIZE_PX) * scale;
    const seen = new Set<string>();
    const tiles: TileCoord[] = [];
    let prevXMin = -1;
    let prevXMax = -1;
    let prevYMin = -1;
    let prevYMax = -1;
    for (let i = 0; i < track.lat.length; i++) {
      const p = project(track.lon[i], track.lat[i], zoom);
      const px = p.x * scale;
      const py = p.y * scale;
      const xMin = Math.max(0, Math.floor((px - halfW) / TILE_SIZE_PX));
      const xMax = Math.min(maxTileIndex, Math.floor((px + halfW) / TILE_SIZE_PX));
      const yMin = Math.max(0, Math.floor((py - halfH) / TILE_SIZE_PX));
      const yMax = Math.min(maxTileIndex, Math.floor((py + halfH) / TILE_SIZE_PX));
      if (xMin === prevXMin && xMax === prevXMax && yMin === prevYMin && yMax === prevYMax) {
        continue;
      }
      prevXMin = xMin;
      prevXMax = xMax;
      prevYMin = yMin;
      prevYMax = yMax;
      for (let x = xMin; x <= xMax; x++) {
        for (let y = yMin; y <= yMax; y++) {
          const key = `${x},${y}`;
          if (!seen.has(key)) {
            seen.add(key);
            tiles.push({ z: tileZoom, x, y });
          }
        }
      }
    }
    tiles.sort((a, b) => a.x - b.x || a.y - b.y);
    return tiles;
  }

  const halfW = (width / 2 + TILE_SIZE_PX + (follow ? trackSpanPx.x / 2 : 0)) * scale;
  const halfH = (height / 2 + TILE_SIZE_PX + (follow ? trackSpanPx.y / 2 : 0)) * scale;

  const xMin = Math.max(0, Math.floor((centerPx.x * scale - halfW) / TILE_SIZE_PX));
  const xMax = Math.min(maxTileIndex, Math.floor((centerPx.x * scale + halfW) / TILE_SIZE_PX));
  const yMin = Math.max(0, Math.floor((centerPx.y * scale - halfH) / TILE_SIZE_PX));
  const yMax = Math.min(maxTileIndex, Math.floor((centerPx.y * scale + halfH) / TILE_SIZE_PX));

  const tiles: TileCoord[] = [];
  for (let x = xMin; x <= xMax; x++) {
    for (let y = yMin; y <= yMax; y++) tiles.push({ z: tileZoom, x, y });
  }
  return tiles;
}

export function computeOverview({
  bbox,
  width,
  height,
  maxZoom = 19,
  zoomOut = 0,
  follow = false,
  maxNativeZoom = null,
  zoomOverride = 0,
  track,
}: OverviewPlanOptions): OverviewPlan {
  const padX = Math.round(width * 0.08);
  const padY = Math.round(height * 0.08);
  const availW = Math.max(MIN_DIMENSION, width - 2 * padX);
  const availH = Math.max(MIN_DIMENSION, height - 2 * padY);

  let zoom: number;
  if (zoomOverride > 0) {
    zoom = Math.max(MIN_ZOOM, Math.min(maxZoom, Math.round(zoomOverride)));
  } else {
    zoom = pullBackTinyTracks(
      fitZoomToTrack(bbox, availW, availH, maxZoom),
      bbox,
    );
    zoom = Math.max(MIN_ZOOM, zoom - Math.max(0, Math.floor(zoomOut)));
  }

  const northWest = project(bbox.minLon, bbox.maxLat, zoom);
  const southEast = project(bbox.maxLon, bbox.minLat, zoom);
  const centerPx: MercatorPixel = {
    x: (northWest.x + southEast.x) / 2,
    y: (northWest.y + southEast.y) / 2,
  };
  const trackSpanPx: MercatorPixel = {
    x: southEast.x - northWest.x,
    y: southEast.y - northWest.y,
  };

  return {
    centerPx,
    zoom,
    tiles: tilesCovering(
      centerPx, trackSpanPx, zoom, width, height, follow, maxNativeZoom, track,
    ),
  };
}

export function planView(
  bbox: Bbox,
  width: number,
  height: number,
  config: Pick<RenderConfig, 'style' | 'view' | 'zoom' | 'zoomOut'>,
  track?: TrackPoints,
): OverviewPlan {
  const src = TILE_SOURCES[config.style];
  return computeOverview({
    bbox,
    width,
    height,
    maxZoom: zoomLimits(config.style).max,
    maxNativeZoom: src.maxNativeZoom ?? null,
    zoomOut: config.zoomOut,
    zoomOverride: config.zoom,
    follow: config.view === 'follow',
    track,
  });
}

export const PREPARE_STAGE_ORDER = ['probe', 'telemetry', 'plan'] as const;

export type PrepareStage = (typeof PREPARE_STAGE_ORDER)[number];

export interface PrepareProgress {
  stage: PrepareStage;
  done: number;
  total: number;
}

export const INITIAL_PREPARE_PROGRESS: PrepareProgress = {
  stage: PREPARE_STAGE_ORDER[0],
  done: 0,
  total: PREPARE_STAGE_ORDER.length,
};
