import { dateRangeToBounds, zonedTimeMs } from 'drone-path-archive/camera-time';
import { archiveTagKey } from 'drone-path-archive/tags';
import type { Bbox, LatLon } from 'drone-path-core/geo';
import { absolutePathPlatform, containsPath } from 'drone-path-core/path-containment';
import type { ShotType } from 'drone-path-core/shot-segmentation';
import {
  bboxIntersects,
  longitudeRanges,
  nearestOnTrack,
  radiusBbox,
  resolveTrackBbox,
} from 'drone-path-core/spatial';
import { splitTrackAtAntimeridian } from 'drone-path-core/track-antimeridian';

import { leafName } from '../../shared/errors.js';
import type { ArchiveFlightClipDto, ArchiveFlightDto } from '../../shared/ipc.js';
import { clipBounds } from './archivecluster.js';

export const DEFAULT_LOCATION_RADIUS_M = 5_000;

export type ArchiveAvailabilityFilter = 'all' | 'online' | 'offline';
export type ArchiveMediaTypeFilter = 'all' | 'video' | 'photo';

export interface ArchiveFilterState {
  minDurationSec: number;
  maxDurationSec: number | null;
  gps: 'any' | 'yes' | 'no';
  fromDate: string;
  toDate: string;
  inMapView: boolean;
  location: string;
  availability: ArchiveAvailabilityFilter;
  mediaType: ArchiveMediaTypeFilter;
  folderRoot: string;
  shotType: ShotType | '';
}

// Atlas starts map-first: the flight list follows the map viewport until the user picks "Show all".
export const DEFAULT_ARCHIVE_FILTERS: ArchiveFilterState = {
  minDurationSec: 0,
  maxDurationSec: null,
  gps: 'any',
  fromDate: '',
  toDate: '',
  inMapView: true,
  location: '',
  availability: 'all',
  mediaType: 'all',
  folderRoot: '',
  shotType: '',
};

// "Clear all" removes every narrowing, including the map viewport, so the whole library is listed again.
export const CLEARED_ARCHIVE_FILTERS: ArchiveFilterState = { ...DEFAULT_ARCHIVE_FILTERS, inMapView: false };

export type ArchiveFilterChip =
  | { kind: 'date'; fromDate: string; toDate: string }
  | { kind: 'duration' }
  | { kind: 'gps'; value: 'yes' | 'no' }
  | { kind: 'location'; value: string }
  | { kind: 'folder'; root: string }
  | { kind: 'shotType'; value: ShotType }
  | { kind: 'availability'; value: 'online' | 'offline' }
  | { kind: 'mediaType'; value: 'video' | 'photo' };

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

/** One removable chip per narrowing set in the Filters popover, in popover order. */
export function activeFilterChips(filters: ArchiveFilterState): ArchiveFilterChip[] {
  const chips: ArchiveFilterChip[] = [];
  const fromDate = filters.fromDate.trim();
  const toDate = filters.toDate.trim();
  if (fromDate !== '' || toDate !== '') chips.push({ kind: 'date', fromDate, toDate });
  if (filters.availability !== 'all') chips.push({ kind: 'availability', value: filters.availability });
  if (filters.mediaType !== 'all') chips.push({ kind: 'mediaType', value: filters.mediaType });
  if (filters.shotType !== '') chips.push({ kind: 'shotType', value: filters.shotType });
  if (filters.folderRoot.trim() !== '') chips.push({ kind: 'folder', root: filters.folderRoot });
  if (filters.gps !== 'any') chips.push({ kind: 'gps', value: filters.gps });
  if (filters.location.trim() !== '') chips.push({ kind: 'location', value: filters.location.trim() });
  if (filters.minDurationSec > 0 || filters.maxDurationSec !== null) chips.push({ kind: 'duration' });
  return chips;
}

/** Resets only the fields behind one chip, leaving every other filter and the map sync untouched. */
export function clearFilterChip(filters: ArchiveFilterState, kind: ArchiveFilterChip['kind']): ArchiveFilterState {
  const d = DEFAULT_ARCHIVE_FILTERS;
  switch (kind) {
    case 'date':
      return { ...filters, fromDate: d.fromDate, toDate: d.toDate };
    case 'duration':
      return { ...filters, minDurationSec: d.minDurationSec, maxDurationSec: d.maxDurationSec };
    case 'gps':
      return { ...filters, gps: d.gps };
    case 'location':
      return { ...filters, location: d.location };
    case 'folder':
      return { ...filters, folderRoot: d.folderRoot };
    case 'shotType':
      return { ...filters, shotType: d.shotType };
    case 'availability':
      return { ...filters, availability: d.availability };
    case 'mediaType':
      return { ...filters, mediaType: d.mediaType };
  }
}

/** Filters set in the Filters popover (everything except the map viewport sync). */
export function countPopoverFilters(filters: ArchiveFilterState): number {
  return activeFilterChips(filters).length;
}

export function countActiveFilters(filters: ArchiveFilterState): number {
  return countPopoverFilters(filters) + Number(filters.inMapView);
}

export function flightStartMs(flight: ArchiveFlightDto): number | null {
  if (typeof flight.startMs === 'number' && Number.isFinite(flight.startMs)) {
    return flight.startMs;
  }
  for (const clip of flight.clips) {
    if (!clip.cameraCreationTime) continue;
    const parsed = zonedTimeMs(clip.cameraCreationTime);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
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
  const timeMs = flightStartMs(flight);
  if (timeMs === null) return false;
  if (bounds.afterMs !== undefined && timeMs < bounds.afterMs) return false;
  if (bounds.beforeMs !== undefined && timeMs >= bounds.beforeMs) return false;
  return true;
}

function pointInRect(
  point: LatLon,
  minLat: number,
  maxLat: number,
  minLon: number,
  maxLon: number,
): boolean {
  return (
    point.lat >= minLat &&
    point.lat <= maxLat &&
    point.lon >= minLon &&
    point.lon <= maxLon
  );
}

function segmentIntersectsRect(
  a: LatLon,
  b: LatLon,
  minLat: number,
  maxLat: number,
  minLon: number,
  maxLon: number,
): boolean {
  const dx = b.lon - a.lon;
  const dy = b.lat - a.lat;
  let t0 = 0;
  let t1 = 1;
  const checks: readonly [number, number][] = [
    [-dx, a.lon - minLon],
    [dx, maxLon - a.lon],
    [-dy, a.lat - minLat],
    [dy, maxLat - a.lat],
  ];
  for (const [p, q] of checks) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t0 <= t1;
}

type ClipTrack = ArchiveFlightClipDto['track'];

interface TrackViewportGeometry {
  hasTrack: boolean;
  splitSegments: LatLon[][];
  rawBounds?: Bbox;
  coarseBounds?: Bbox;
}

// Every pan reruns the in-view filter, but this geometry depends only on the track.
const trackViewportGeometry = new WeakMap<ClipTrack, TrackViewportGeometry>();

function viewportGeometry(track: ClipTrack): TrackViewportGeometry {
  let geometry = trackViewportGeometry.get(track);
  if (geometry === undefined) {
    const hasTrack = track.some((segment) => segment.length > 0);
    geometry = { hasTrack, splitSegments: hasTrack ? splitTrackAtAntimeridian(track) : [] };
    trackViewportGeometry.set(track, geometry);
  }
  return geometry;
}

function sameBbox(a: Bbox, b: Bbox): boolean {
  return a.minLat === b.minLat && a.maxLat === b.maxLat && a.minLon === b.minLon && a.maxLon === b.maxLon;
}

function coarseTrackBounds(geometry: TrackViewportGeometry, rawBounds: Bbox, track: ClipTrack): Bbox {
  // Reused track arrays may belong to clips with a different stored bbox.
  const cached = geometry.rawBounds !== undefined && sameBbox(geometry.rawBounds, rawBounds);
  if (!cached || geometry.coarseBounds === undefined) {
    geometry.rawBounds = { ...rawBounds };
    geometry.coarseBounds = resolveTrackBbox(rawBounds, track);
  }
  return geometry.coarseBounds;
}

function clipIntersectsViewport(clip: ArchiveFlightClipDto, mapBounds: Bbox): boolean {
  const rawBounds = clipBounds(clip);
  if (rawBounds === null) return false;
  const geometry = viewportGeometry(clip.track);
  const coarseBounds = geometry.hasTrack ? coarseTrackBounds(geometry, rawBounds, clip.track) : rawBounds;
  if (!bboxIntersects(coarseBounds, mapBounds)) return false;
  if (!geometry.hasTrack) return true;

  const { splitSegments } = geometry;
  const lonRanges = longitudeRanges(mapBounds);
  for (const segment of splitSegments) {
    if (segment.length === 0) continue;
    for (const [minLon, maxLon] of lonRanges) {
      if (segment.length === 1) {
        if (pointInRect(segment[0], mapBounds.minLat, mapBounds.maxLat, minLon, maxLon)) {
          return true;
        }
        continue;
      }
      for (let i = 1; i < segment.length; i++) {
        if (
          segmentIntersectsRect(
            segment[i - 1],
            segment[i],
            mapBounds.minLat,
            mapBounds.maxLat,
            minLon,
            maxLon,
          )
        ) {
          return true;
        }
      }
    }
  }
  return false;
}

function flightMatchesLocation(
  flight: ArchiveFlightDto,
  location: string,
  locationClipPaths: ReadonlySet<string> | null = null,
): boolean {
  const needle = location.trim();
  if (!needle) return true;
  const point = parseLocationPoint(needle);
  if (point) {
    if (locationClipPaths !== null) {
      return flight.clips.some((clip) => locationClipPaths.has(clip.path));
    }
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
  locationClipPaths: ReadonlySet<string> | null = null,
  shotTypeClipPaths: ReadonlySet<string> | null = null,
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
  if (filters.availability !== 'all') {
    const matchesAvailability = filters.availability === 'offline'
      ? flight.clips.some(({ availability }) => availability === 'offline')
      : flight.clips.some(({ availability }) => availability === 'online');
    if (!matchesAvailability) return false;
  }
  if (filters.mediaType !== 'all') {
    if (!flight.clips.some(({ mediaType }) => mediaType === filters.mediaType)) return false;
  }
  if (filters.folderRoot.trim() !== '') {
    const root = filters.folderRoot;
    const platform = absolutePathPlatform(root);
    if (!flight.clips.some((clip) => containsPath(root, clip.path, { platform }))) {
      return false;
    }
  }
  if (filters.shotType !== '' && shotTypeClipPaths !== null) {
    if (!flight.clips.some((clip) => shotTypeClipPaths.has(clip.path))) {
      return false;
    }
  }
  if (!flightMatchesDateRange(flight, filters.fromDate, filters.toDate)) {
    return false;
  }
  if (filters.inMapView && mapBounds !== null) {
    const inView = flight.clips.some((clip) => clipIntersectsViewport(clip, mapBounds));
    if (!inView) return false;
  }
  if (!flightMatchesLocation(flight, filters.location, locationClipPaths)) {
    return false;
  }
  return true;
}

/** Filters a flight's clip list for clip-level filters (media type and shot type). */
export function narrowFlightClips(
  flight: ArchiveFlightDto,
  filters: Pick<ArchiveFilterState, 'mediaType' | 'shotType'>,
  shotTypeClipPaths: ReadonlySet<string> | null,
): ArchiveFlightDto {
  let clips = flight.clips;
  if (filters.mediaType !== 'all') {
    clips = clips.filter((clip) => clip.mediaType === filters.mediaType);
  }
  if (filters.shotType !== '' && shotTypeClipPaths !== null) {
    clips = clips.filter((clip) => shotTypeClipPaths.has(clip.path));
  }
  return clips === flight.clips ? flight : { ...flight, clips };
}

const CLIP_DATE_FORMAT_OPTIONS: Intl.DateTimeFormatOptions = {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
};

let clipDateFormatters: readonly Intl.DateTimeFormat[] | undefined;
const clipDateSearchTextCache = new Map<string, string>();

function clipDateFormattersOnce(): readonly Intl.DateTimeFormat[] {
  if (clipDateFormatters) return clipDateFormatters;
  const formatters: Intl.DateTimeFormat[] = [];
  try {
    formatters.push(new Intl.DateTimeFormat(undefined, CLIP_DATE_FORMAT_OPTIONS));
    formatters.push(new Intl.DateTimeFormat('en-US', CLIP_DATE_FORMAT_OPTIONS));
  } catch {
    // Ignore locale formatting errors in restricted environments.
  }
  clipDateFormatters = formatters;
  return formatters;
}

function clipDateSearchText(cameraCreationTime?: string | null): string {
  if (!cameraCreationTime) return '';
  let text = clipDateSearchTextCache.get(cameraCreationTime);
  if (text === undefined) {
    text = buildClipDateSearchText(cameraCreationTime);
    clipDateSearchTextCache.set(cameraCreationTime, text);
  }
  return text;
}

function buildClipDateSearchText(cameraCreationTime: string): string {
  const parts: string[] = [cameraCreationTime];
  const ms = zonedTimeMs(cameraCreationTime);
  if (Number.isFinite(ms)) {
    const date = new Date(ms);
    if (!Number.isNaN(date.getTime())) {
      parts.push(date.toISOString().slice(0, 10));
      for (const formatter of clipDateFormattersOnce()) parts.push(formatter.format(date));
    }
  }
  return parts.join(' ').toLowerCase();
}

export function archiveClipMatcher(search: string, exactTags: readonly string[]) {
  const needle = search.trim().toLowerCase();
  const required = exactTags.map(archiveTagKey);
  if (!needle && required.length === 0) return null;
  const tagNeedle = archiveTagKey(search);
  return ({
    path,
    tags,
    cameraCreationTime,
    flightName,
  }: {
    path: string;
    tags?: string[];
    cameraCreationTime?: string | null;
    flightName?: string;
  }) => {
    const keys = tags?.map(archiveTagKey) ?? [];
    return (
      required.every((key) => keys.includes(key)) &&
      (!needle ||
        leafName(path).toLowerCase().includes(needle) ||
        (flightName !== undefined && flightName.toLowerCase().includes(needle)) ||
        keys.some((key) => key.includes(tagNeedle)) ||
        clipDateSearchText(cameraCreationTime).includes(needle))
    );
  };
}

export function clipSearchCandidate<T extends { cameraCreationTime?: string | null }>(
  clip: T,
  flightStartMsValue?: number | null,
  flightName?: string,
): T & { flightName?: string } {
  const needsStart =
    !clip.cameraCreationTime &&
    typeof flightStartMsValue === 'number' &&
    Number.isFinite(flightStartMsValue);
  if (!needsStart && flightName === undefined) return clip;
  return {
    ...clip,
    ...(needsStart ? { cameraCreationTime: new Date(flightStartMsValue).toISOString() } : {}),
    ...(flightName !== undefined ? { flightName } : {}),
  };
}

export function filterFlightsBySearch(
  flights: readonly ArchiveFlightDto[],
  search: string,
  exactTags: readonly string[] = [],
): readonly ArchiveFlightDto[] {
  const matches = archiveClipMatcher(search, exactTags);
  if (!matches) return flights;
  const matched: ArchiveFlightDto[] = [];
  for (const flight of flights) {
    const clips = flight.clips.filter((clip) =>
      matches(clipSearchCandidate(clip, flight.startMs, flight.name)),
    );
    if (clips.length > 0) matched.push({ ...flight, clips });
  }
  return matched;
}
