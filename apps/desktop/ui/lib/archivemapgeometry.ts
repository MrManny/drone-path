import type * as Leaflet from 'leaflet';

import type { Bbox, LatLon } from 'drone-path-core/geo';
import { wrapLon } from './archivecluster.js';
import type { ArchiveMapClipItem, ArchiveMapCluster } from './archivecluster.js';

export function clampLat(lat: number): number {
  return Math.max(-90, Math.min(90, lat));
}

/** Normalizes a Leaflet coordinate, which may lie outside ±90/±180, to the app's LatLon. */
export function latLonOf(latlng: Pick<Leaflet.LatLng, 'lat' | 'lng'>): LatLon {
  return { lat: clampLat(latlng.lat), lon: wrapLon(latlng.lng) };
}

export function boundsToBbox(bounds: Leaflet.LatLngBounds): Bbox {
  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();
  const span = ne.lng - sw.lng;
  return {
    minLat: clampLat(sw.lat),
    maxLat: clampLat(ne.lat),
    minLon: span >= 360 ? -180 : wrapLon(sw.lng),
    maxLon: span >= 360 ? 180 : wrapLon(ne.lng),
  };
}

export function toLeafletBounds(L: typeof Leaflet, bbox: Bbox): Leaflet.LatLngBounds {
  const east = bbox.minLon > bbox.maxLon ? bbox.maxLon + 360 : bbox.maxLon;
  return L.latLngBounds([bbox.minLat, bbox.minLon], [bbox.maxLat, east]);
}

export function queryRadiusForZoom(zoom: number): number {
  return Math.round(Math.min(500, Math.max(50, 100 * Math.pow(2, 14 - zoom))));
}

export function recordedStart(item: ArchiveMapClipItem) {
  for (const segment of item.track) {
    const point = segment.find(({ lat, lon }) => Number.isFinite(lat) && Number.isFinite(lon)
      && Math.abs(lat) <= 90 && Math.abs(lon) <= 180);
    if (point) return point;
  }
  return null;
}

export function startClusterCanExpand(cluster: ArchiveMapCluster, zoom: number): boolean {
  return zoom < 19 && (cluster.bounds.minLat !== cluster.bounds.maxLat || cluster.bounds.minLon !== cluster.bounds.maxLon);
}

export function sameClipGeometry(a: ArchiveMapClipItem, b: ArchiveMapClipItem): boolean {
  return (
    a.track === b.track &&
    a.lat === b.lat &&
    a.lon === b.lon &&
    a.clip.availability === b.clip.availability
  );
}
