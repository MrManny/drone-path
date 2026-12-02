import { dateRangeToBounds, zonedTimeMs } from 'drone-path-archive/camera-time';
import type { Bbox, LatLon } from 'drone-path-core/geo';
import { bboxIntersects, nearestOnTrack, radiusBbox } from 'drone-path-core/spatial';

import { leafName } from '../../shared/errors.js';
import type { ArchiveFlightClipDto, ArchiveFlightDto } from '../../shared/ipc.js';

export const DEFAULT_LOCATION_RADIUS_M = 5_000;

export interface ArchiveFilterState {
  minDurationSec: number;
  maxDurationSec: number | null;
  gps: 'any' | 'yes' | 'no';
  fromDate: string;
  toDate: string;
  inMapView: boolean;
  location: string;
}

export const DEFAULT_ARCHIVE_FILTERS: ArchiveFilterState = {
  minDurationSec: 0,
  maxDurationSec: null,
  gps: 'any',
  fromDate: '',
  toDate: '',
  inMapView: false,
  location: '',
};

const LOCATION_COORDS_RE = /^\s*(-?\d+(?:\.\d+)?)\s*(?:,|\s)\s*(-?\d+(?:\.\d+)?)\s*$/u;

export function flightDurationSec(flight: ArchiveFlightDto): number {
  return flight.clips.reduce((total, clip) => total + (clip.video?.durationSec ?? 0), 0);
}

export function parseLocationPoint(raw: string): LatLon | null {
  const match = LOCATION_COORDS_RE.exec(raw);
  if (!match) return null;
  const lat = Number(match[1]);
  const lon = Number(match[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

export function isDateRangeValid(fromDate: string, toDate: string): boolean {
  const from = fromDate.trim();
  const to = toDate.trim();
  if (!from || !to) return true;
  try {
    const { afterMs, beforeMs } = dateRangeToBounds(from, to);
    return afterMs !== undefined && beforeMs !== undefined && afterMs < beforeMs;
  } catch {
    return false;
  }
}

export function countActiveFilters(filters: ArchiveFilterState): number {
  const durationActive = filters.minDurationSec > 0 || filters.maxDurationSec !== null;
  const gpsActive = filters.gps !== 'any';
  const dateActive = filters.fromDate.trim() !== '' || filters.toDate.trim() !== '';
  const mapViewActive = filters.inMapView;
  const locationActive = filters.location.trim() !== '';
  return (
    Number(durationActive) +
    Number(gpsActive) +
    Number(dateActive) +
    Number(mapViewActive) +
    Number(locationActive)
  );
}

function clipBounds(clip: ArchiveFlightClipDto): Bbox | null {
  if (clip.bbox) return clip.bbox;
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let count = 0;
  for (const segment of clip.track) {
    for (const pt of segment) {
      if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) continue;
      minLat = Math.min(minLat, pt.lat);
      maxLat = Math.max(maxLat, pt.lat);
      minLon = Math.min(minLon, pt.lon);
      maxLon = Math.max(maxLon, pt.lon);
      count += 1;
    }
  }
  return count > 0 ? { minLat, maxLat, minLon, maxLon } : null;
}

function flightTimestampMs(flight: ArchiveFlightDto): number {
  if (typeof flight.startMs === 'number' && Number.isFinite(flight.startMs)) {
    return flight.startMs;
  }
  for (const clip of flight.clips) {
    if (!clip.cameraCreationTime) continue;
    const parsed = zonedTimeMs(clip.cameraCreationTime);
    if (Number.isFinite(parsed)) return parsed;
  }
  return NaN;
}

function flightMatchesDateRange(flight: ArchiveFlightDto, fromDate: string, toDate: string): boolean {
  const from = fromDate.trim();
  const to = toDate.trim();
  if (!from && !to) return true;
  let bounds: { afterMs?: number; beforeMs?: number };
  try {
    bounds = dateRangeToBounds(from || undefined, to || undefined);
  } catch {
    return false;
  }
  const timeMs = flightTimestampMs(flight);
  if (!Number.isFinite(timeMs)) return false;
  if (bounds.afterMs !== undefined && timeMs < bounds.afterMs) return false;
  if (bounds.beforeMs !== undefined && timeMs >= bounds.beforeMs) return false;
  return true;
}

function flightMatchesLocation(flight: ArchiveFlightDto, location: string): boolean {
  const needle = location.trim();
  if (!needle) return true;
  const point = parseLocationPoint(needle);
  if (point) {
    const searchBbox = radiusBbox(point, DEFAULT_LOCATION_RADIUS_M);
    return flight.clips.some((clip) => {
      const hasTrack = clip.track.some((segment) => segment.length > 0);
      if (hasTrack) {
        const hit = nearestOnTrack(point, clip.track);
        return hit !== null && hit.distanceM <= DEFAULT_LOCATION_RADIUS_M;
      }
      const bounds = clipBounds(clip);
      return bounds !== null && bboxIntersects(bounds, searchBbox);
    });
  }
  const lower = needle.toLowerCase();
  return flight.clips.some((clip) => clip.path.toLowerCase().includes(lower));
}

export function flightMatchesFilters(
  flight: ArchiveFlightDto,
  filters: ArchiveFilterState,
  mapBounds: Bbox | null = null,
): boolean {
  const duration = flightDurationSec(flight);
  if (
    duration < filters.minDurationSec ||
    (filters.maxDurationSec !== null && duration > filters.maxDurationSec)
  ) {
    return false;
  }
  if (filters.gps !== 'any') {
    const hasGps = flight.clips.some(({ telemetry }) => (telemetry?.fixCount ?? 0) > 0);
    if (hasGps !== (filters.gps === 'yes')) return false;
  }
  if (!flightMatchesDateRange(flight, filters.fromDate, filters.toDate)) {
    return false;
  }
  if (filters.inMapView && mapBounds !== null) {
    const inView = flight.clips.some((clip) => {
      const bounds = clipBounds(clip);
      return bounds !== null && bboxIntersects(bounds, mapBounds);
    });
    if (!inView) return false;
  }
  if (!flightMatchesLocation(flight, filters.location)) {
    return false;
  }
  return true;
}

export function filterFlightsBySearch(
  flights: readonly ArchiveFlightDto[],
  search: string,
): ArchiveFlightDto[] {
  const needle = search.trim().toLowerCase();
  if (!needle) return [...flights];
  const matched: ArchiveFlightDto[] = [];
  for (const flight of flights) {
    const clips = flight.clips.filter(({ path }) => leafName(path).toLowerCase().includes(needle));
    if (clips.length > 0) matched.push({ ...flight, clips });
  }
  return matched;
}
