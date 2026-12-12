import { project, unproject } from 'drone-path-core/geo';
import type { Bbox, LatLon } from 'drone-path-core/geo';

/** Archive map viewport as seen on screen: Web Mercator center (256 px tiles) and canvas size. */
export interface MapViewport {
  zoom: number;
  centerX: number;
  centerY: number;
  width: number;
  height: number;
  left: number;
  top: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export function computeFitBoundsZoom(bounds: Bbox, width: number, height: number, paddingPx: number, maxZoom: number): number {
  const targetWidth = Math.max(64, width - paddingPx * 2);
  const targetHeight = Math.max(64, height - paddingPx * 2);
  for (let zoom = maxZoom; zoom >= 0; zoom -= 1) {
    const sw = project(bounds.minLon, bounds.minLat, zoom);
    const ne = project(bounds.maxLon, bounds.maxLat, zoom);
    if (ne.x - sw.x <= targetWidth && sw.y - ne.y <= targetHeight) {
      return zoom;
    }
  }
  return 0;
}

export function bboxCenter(bounds: Bbox): LatLon {
  return { lat: (bounds.minLat + bounds.maxLat) / 2, lon: (bounds.minLon + bounds.maxLon) / 2 };
}

/** Offset of a coordinate from the canvas origin, in CSS pixels. */
export function toCanvasPoint(view: MapViewport, point: LatLon): ScreenPoint {
  const px = project(point.lon, point.lat, view.zoom);
  return {
    x: view.width / 2 + (px.x - view.centerX),
    y: view.height / 2 + (px.y - view.centerY),
  };
}

export function toPagePoint(view: MapViewport, point: LatLon): ScreenPoint {
  const local = toCanvasPoint(view, point);
  return { x: view.left + local.x, y: view.top + local.y };
}

export function isInsideCanvas(view: MapViewport, point: ScreenPoint, marginPx = 0): boolean {
  return (
    point.x >= marginPx &&
    point.y >= marginPx &&
    point.x <= view.width - marginPx &&
    point.y <= view.height - marginPx
  );
}

export function viewBounds(view: MapViewport): Bbox {
  const nw = unproject(view.centerX - view.width / 2, view.centerY - view.height / 2, view.zoom);
  const se = unproject(view.centerX + view.width / 2, view.centerY + view.height / 2, view.zoom);
  return { minLat: se.lat, maxLat: nw.lat, minLon: nw.lon, maxLon: se.lon };
}

export function bboxContains(outer: Bbox, inner: Bbox): boolean {
  return (
    inner.minLat >= outer.minLat &&
    inner.maxLat <= outer.maxLat &&
    inner.minLon >= outer.minLon &&
    inner.maxLon <= outer.maxLon
  );
}

export function bboxIntersects(a: Bbox, b: Bbox): boolean {
  return a.minLat <= b.maxLat && a.maxLat >= b.minLat && a.minLon <= b.maxLon && a.maxLon >= b.minLon;
}

export function sameViewport(a: MapViewport, b: MapViewport, tolerancePx = 2): boolean {
  return (
    a.zoom === b.zoom &&
    Math.abs(a.centerX - b.centerX) <= tolerancePx &&
    Math.abs(a.centerY - b.centerY) <= tolerancePx
  );
}

export function describeViewport(view: MapViewport): string {
  const center = unproject(view.centerX, view.centerY, view.zoom);
  return `zoom ${view.zoom} at ${center.lat.toFixed(6)}, ${center.lon.toFixed(6)}`;
}

export function distanceToSegmentPx(point: ScreenPoint, a: ScreenPoint, b: ScreenPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

/** Points along a route (vertices and segment midpoints) used to probe the map canvas. */
export function routeSamples(points: readonly LatLon[]): LatLon[] {
  const samples: LatLon[] = [];
  points.forEach((point, index) => {
    samples.push(point);
    const next = points[index + 1];
    if (next) samples.push({ lat: (point.lat + next.lat) / 2, lon: (point.lon + next.lon) / 2 });
  });
  return samples;
}

/**
 * Runs in the renderer: derives the Leaflet viewport from the loaded base-map
 * tiles (their z/x/y URL and on-screen position), so the driver needs no hooks
 * inside the app. Returns null while tiles are still loading or animating.
 */
export function readViewportInPage(): MapViewport | null {
  const host = document.querySelector<HTMLElement>('[data-testid="archive-map-canvas"]');
  if (!host) return null;
  const hostRect = host.getBoundingClientRect();
  if (hostRect.width === 0 || hostRect.height === 0) return null;
  // Leaflet keeps fading tile levels around during zooms; the active level has the highest z-index.
  const levels = [...host.querySelectorAll<HTMLElement>('.leaflet-tile-container')];
  const level = levels.reduce<HTMLElement | null>(
    (best, candidate) => (best === null || Number(candidate.style.zIndex) > Number(best.style.zIndex) ? candidate : best),
    null,
  );
  if (!level) return null;
  let tile: { img: HTMLImageElement; z: number; x: number; y: number } | null = null;
  for (const img of level.querySelectorAll<HTMLImageElement>('img.leaflet-tile.leaflet-tile-loaded')) {
    const match = /\/(\d+)\/(\d+)\/(\d+)\.png(?:[?#].*)?$/u.exec(img.src);
    if (match) {
      tile = { img, z: Number(match[1]), x: Number(match[2]), y: Number(match[3]) };
      break;
    }
  }
  if (!tile) return null;
  const rect = tile.img.getBoundingClientRect();
  if (rect.width === 0) return null;
  const worldSize = rect.width * 2 ** tile.z;
  const zoomExact = Math.log2(worldSize / 256);
  const zoom = Math.round(zoomExact);
  if (Math.abs(zoomExact - zoom) > 0.01) return null;
  const centerX = tile.x * rect.width + (hostRect.left + hostRect.width / 2 - rect.left);
  const centerY = tile.y * rect.width + (hostRect.top + hostRect.height / 2 - rect.top);
  return {
    zoom,
    centerX,
    centerY,
    width: hostRect.width,
    height: hostRect.height,
    left: hostRect.left,
    top: hostRect.top,
  };
}

/** Runs in the renderer to find a drag start on the map surface, clear of interactive overlays. */
export function findMapDragStartInPage(view: MapViewport): ScreenPoint | null {
  const host = document.querySelector('[data-testid="archive-map-canvas"]');
  if (!host) return null;

  const x = view.left + view.width / 2;
  const y = view.top + view.height / 2;
  // Keep the search close enough to the center that a drag of up to one third of the pane stays inside it.
  const offset = Math.min(view.width, view.height) / 8;
  const points = [
    { x, y },
    { x: x - offset, y },
    { x: x + offset, y },
    { x, y: y - offset },
    { x, y: y + offset },
  ];
  return points.find((point) => {
    const hit = document.elementFromPoint(point.x, point.y);
    return hit === host || (host.contains(hit) && hit?.matches('.leaflet-overlay-pane canvas, img.leaflet-tile'));
  }) ?? null;
}

export interface CanvasProbe {
  x: number;
  y: number;
  radius: number;
}

/**
 * Runs in the renderer: reads the Archive map's vector canvas (paths and
 * markers, never base-map tiles) at page coordinates and returns the most
 * opaque RGBA pixel within each probe radius.
 */
export function probeVectorCanvasInPage(probes: readonly CanvasProbe[]): Array<[number, number, number, number]> {
  const canvas = document.querySelector<HTMLCanvasElement>(
    '[data-testid="archive-map-canvas"] .leaflet-overlay-pane canvas',
  );
  if (!canvas) return probes.map(() => [0, 0, 0, 0]);
  const context = canvas.getContext('2d');
  const rect = canvas.getBoundingClientRect();
  if (!context || rect.width === 0) return probes.map(() => [0, 0, 0, 0]);
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return probes.map(({ x, y, radius }) => {
    const cx = Math.round((x - rect.left) * scaleX);
    const cy = Math.round((y - rect.top) * scaleY);
    const r = Math.max(0, Math.round(radius * scaleX));
    const size = r * 2 + 1;
    if (cx + r < 0 || cy + r < 0 || cx - r >= canvas.width || cy - r >= canvas.height) return [0, 0, 0, 0];
    const data = context.getImageData(cx - r, cy - r, size, size).data;
    let best: [number, number, number, number] = [0, 0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] > best[3]) best = [data[i], data[i + 1], data[i + 2], data[i + 3]];
    }
    return best;
  });
}

/** Runs in the renderer: true when the Archive map's vector canvas has any drawn pixel. */
export function vectorCanvasHasInkInPage(): boolean {
  const canvas = document.querySelector<HTMLCanvasElement>(
    '[data-testid="archive-map-canvas"] .leaflet-overlay-pane canvas',
  );
  if (!canvas || canvas.width === 0 || canvas.height === 0) return false;
  const context = canvas.getContext('2d');
  if (!context) return false;
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] > 0) return true;
  }
  return false;
}
