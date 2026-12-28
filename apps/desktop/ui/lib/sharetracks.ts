import { archiveTagKey } from 'drone-path-archive/tags';
import { haversineM } from 'drone-path-core/geo';
import type { Bbox, LatLon } from 'drone-path-core/geo';
import { launchRedactionMask } from 'drone-path-core/launch-redaction';
import { radiusBbox } from 'drone-path-core/spatial';
import { splitTrackAtAntimeridian } from 'drone-path-core/track-antimeridian';

import { ARCHIVE_EXPORT_FORMATS } from '../../shared/ipc.js';
import type { ArchiveExportFormat, ArchiveExportRequest, ArchiveFlightDto } from '../../shared/ipc.js';
import { computeItemsBounds, extractClipSpatialItems } from './archivecluster.js';

export type ShareScopeKind = 'all' | 'atlas' | 'tag' | 'selected';
export type CombinedTrackFormat = Exclude<ArchiveExportFormat, 'html'>;

export const COMBINED_TRACK_FORMATS: readonly CombinedTrackFormat[] = ['gpx', 'geojson', 'kml', 'kmz'];
export const DEFAULT_PRIVACY_RADIUS_M = 0;
export const RECOMMENDED_PRIVACY_RADIUS_M = 50;
export const MIN_PRIVACY_RADIUS_M = 0;
export const MAX_PRIVACY_RADIUS_M = 250;
export const PRIVACY_RADIUS_STEP_M = 10;

export interface ShareTagOption {
  tag: string;
  flightCount: number;
}

export interface FlightPrivacyEndpoint {
  flightId: string;
  kind: 'takeoff' | 'landing';
  point: LatLon;
}

export interface PrivacyPreviewData {
  endpoints: FlightPrivacyEndpoint[];
  keptSegments: LatLon[][];
  keptPoints: LatLon[];
  omittedSegments: LatLon[][];
  totalPoints: number;
  keptPointCount: number;
  bounds: Bbox | null;
}

export interface ResolvedShareScope {
  flights: readonly ArchiveFlightDto[];
  flightIds?: string[];
  clipPaths?: string[];
}

function isValidLatLon(point: LatLon): boolean {
  return (
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lon) &&
    Math.abs(point.lat) <= 90 &&
    Math.abs(point.lon) <= 180
  );
}

export function clampPrivacyRadiusM(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PRIVACY_RADIUS_M;
  return Math.max(MIN_PRIVACY_RADIUS_M, Math.min(MAX_PRIVACY_RADIUS_M, Math.round(value)));
}

export function formatFromOutputPath(
  filePath: string,
  fallback: ArchiveExportFormat,
): ArchiveExportFormat {
  const match = /\.([^.\\/]+)$/.exec(filePath);
  const ext = match ? match[1].toLowerCase() : '';
  return ARCHIVE_EXPORT_FORMATS.find((candidate) => candidate === ext) ?? fallback;
}

export function countFlightTags(flights: readonly ArchiveFlightDto[]): ShareTagOption[] {
  const byKey = new Map<string, ShareTagOption>();
  for (const flight of flights) {
    const seen = new Set<string>();
    for (const clip of flight.clips) {
      for (const rawTag of clip.tags ?? []) {
        const key = archiveTagKey(rawTag);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const existing = byKey.get(key);
        if (existing) {
          existing.flightCount += 1;
        } else {
          byKey.set(key, { tag: rawTag, flightCount: 1 });
        }
      }
    }
  }
  return [...byKey.values()].sort(
    (a, b) => b.flightCount - a.flightCount || a.tag.localeCompare(b.tag, undefined, { sensitivity: 'base' }),
  );
}

export function filterFlightsByTag(
  flights: readonly ArchiveFlightDto[],
  tag: string | null,
): ArchiveFlightDto[] {
  if (!tag) return [];
  const targetKey = archiveTagKey(tag);
  if (!targetKey) return [];
  return flights.filter((flight) =>
    flight.clips.some((clip) => (clip.tags ?? []).some((value) => archiveTagKey(value) === targetKey)),
  );
}

export function resolveShareScope(input: {
  scope: ShareScopeKind;
  allFlights: readonly ArchiveFlightDto[];
  atlasFlights: readonly ArchiveFlightDto[];
  atlasExportFlightIds?: string[];
  atlasExportClipPaths?: string[];
  selectedTag: string | null;
  selectedFlightIds: ReadonlySet<string>;
}): ResolvedShareScope {
  const {
    scope,
    allFlights,
    atlasFlights,
    atlasExportFlightIds,
    atlasExportClipPaths,
    selectedTag,
    selectedFlightIds,
  } = input;

  switch (scope) {
    case 'all':
      return { flights: allFlights };
    case 'atlas':
      return {
        flights: atlasFlights,
        ...(atlasExportFlightIds !== undefined ? { flightIds: atlasExportFlightIds } : {}),
        ...(atlasExportClipPaths !== undefined ? { clipPaths: atlasExportClipPaths } : {}),
      };
    case 'tag': {
      const matched = filterFlightsByTag(allFlights, selectedTag);
      return {
        flights: matched,
        flightIds: matched.map(({ flightId }) => flightId),
      };
    }
    case 'selected': {
      const matched = allFlights.filter(({ flightId }) => selectedFlightIds.has(flightId));
      return {
        flights: matched,
        flightIds: matched.map(({ flightId }) => flightId),
      };
    }
  }
}

export function extractFlightEndpoints(flights: readonly ArchiveFlightDto[]): FlightPrivacyEndpoint[] {
  const endpoints: FlightPrivacyEndpoint[] = [];
  for (const flight of flights) {
    let first: LatLon | null = null;
    let last: LatLon | null = null;
    for (const clip of flight.clips) {
      for (const segment of clip.track) {
        for (const point of segment) {
          if (!isValidLatLon(point)) continue;
          first ??= { lat: point.lat, lon: point.lon };
          last = { lat: point.lat, lon: point.lon };
        }
      }
    }
    if (first) endpoints.push({ flightId: flight.flightId, kind: 'takeoff', point: first });
    if (last) endpoints.push({ flightId: flight.flightId, kind: 'landing', point: last });
  }
  return endpoints;
}

function mergeBbox(a: Bbox | null, b: Bbox | null): Bbox | null {
  if (!a) return b;
  if (!b) return a;
  return {
    minLat: Math.min(a.minLat, b.minLat),
    maxLat: Math.max(a.maxLat, b.maxLat),
    minLon: Math.min(a.minLon, b.minLon),
    maxLon: Math.max(a.maxLon, b.maxLon),
  };
}

function bboxesOverlap(a: Bbox, b: Bbox): boolean {
  if (a.minLat > b.maxLat || a.maxLat < b.minLat) return false;
  // An endpoint bbox reaching or crossing ±180° can redact points on the opposite side of the antimeridian.
  if (b.minLon <= -180 || b.maxLon >= 180 || b.minLon > b.maxLon || a.minLon > a.maxLon) {
    return true;
  }
  return a.minLon <= b.maxLon && a.maxLon >= b.minLon;
}

function segmentBbox(segment: readonly LatLon[]): Bbox | null {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const { lat, lon } of segment) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
  }
  return Number.isFinite(minLat) ? { minLat, maxLat, minLon, maxLon } : null;
}

interface PrivacyPreviewClip {
  recordedCount: number;
  segments: LatLon[][];
  sources: LatLon[][];
  box: Bbox | null;
  track: readonly (readonly LatLon[])[];
  /** `recorded[s][i]` is true when `sources[s][i]` is a recorded fix rather than a synthetic ±180° vertex. */
  recorded?: boolean[][];
}

/** Radius-independent preprocessing of a scope, reused across privacy-radius changes. */
export interface PrivacyPreviewSource {
  endpoints: FlightPrivacyEndpoint[];
  clips: PrivacyPreviewClip[];
  totalPoints: number;
  bounds: Bbox | null;
}

export function preparePrivacyPreview(
  flights: readonly ArchiveFlightDto[],
  endpointFlights: readonly ArchiveFlightDto[] = flights,
): PrivacyPreviewSource {
  const clips: PrivacyPreviewClip[] = [];
  let totalPoints = 0;
  for (const flight of flights) {
    for (const clip of flight.clips) {
      // Count recorded points before antimeridian splitting so synthetic ±180° vertices
      // never inflate totalPoints or mask a zero-trackpoint export.
      let recordedCount = 0;
      for (const raw of clip.track) {
        recordedCount += raw.filter(isValidLatLon).length;
      }
      totalPoints += recordedCount;

      const segments: LatLon[][] = [];
      const sources: LatLon[][] = [];
      let box: Bbox | null = clip.bbox;
      for (const rawSegment of splitTrackAtAntimeridian(clip.track)) {
        const source = rawSegment.filter(isValidLatLon);
        if (source.length === 0) continue;
        const segment = source.map(({ lat, lon }): LatLon => ({ lat, lon }));
        segments.push(segment);
        sources.push(source);
        if (!clip.bbox) {
          box = mergeBbox(box, segmentBbox(segment));
        }
      }
      if (segments.length > 0) clips.push({ recordedCount, segments, sources, box, track: clip.track });
    }
  }
  return {
    endpoints: extractFlightEndpoints(endpointFlights),
    clips,
    totalPoints,
    bounds: computeItemsBounds(extractClipSpatialItems(flights)),
  };
}

function recordedFlags(clip: PrivacyPreviewClip): boolean[][] {
  if (!clip.recorded) {
    // Splitting returns recorded fixes by reference and only allocates the synthetic ±180° vertices.
    const recordedPoints = new Set<LatLon>(clip.track.flat());
    clip.recorded = clip.sources.map((source) => source.map((point) => recordedPoints.has(point)));
  }
  return clip.recorded;
}

// Cells are larger than the biggest radius box so an endpoint usually lands in one to four cells.
const ENDPOINT_GRID_CELL_DEG = 0.05;
const MAX_ENDPOINT_BOX_CELLS = 64;
const MAX_QUERY_CELLS = 4096;

function gridCell(deg: number): number {
  return Math.floor(deg / ENDPOINT_GRID_CELL_DEG);
}

function gridKey(latCell: number, lonCell: number): number {
  return latCell * 8192 + lonCell;
}

function wrapsLongitude(box: Bbox): boolean {
  return box.minLon <= -180 || box.maxLon >= 180 || box.minLon > box.maxLon;
}

/** Buckets endpoint boxes in a lat/lon grid; returns, in input order, the indexes of boxes overlapping a clip box. */
function endpointBoxIndex(boxes: readonly Bbox[]): (clipBox: Bbox) => number[] {
  const cells = new Map<number, number[]>();
  const unbucketed: number[] = [];
  boxes.forEach((box, index) => {
    const lat0 = gridCell(box.minLat);
    const lat1 = gridCell(box.maxLat);
    const lon0 = gridCell(box.minLon);
    const lon1 = gridCell(box.maxLon);
    if (wrapsLongitude(box) || !((lat1 - lat0 + 1) * (lon1 - lon0 + 1) <= MAX_ENDPOINT_BOX_CELLS)) {
      unbucketed.push(index);
      return;
    }
    for (let lat = lat0; lat <= lat1; lat++) {
      for (let lon = lon0; lon <= lon1; lon++) {
        const key = gridKey(lat, lon);
        const bucket = cells.get(key);
        if (bucket) bucket.push(index);
        else cells.set(key, [index]);
      }
    }
  });

  return (clipBox) => {
    const lat0 = gridCell(clipBox.minLat);
    const lat1 = gridCell(clipBox.maxLat);
    const lon0 = gridCell(clipBox.minLon);
    const lon1 = gridCell(clipBox.maxLon);
    if (clipBox.minLon > clipBox.maxLon || !((lat1 - lat0 + 1) * (lon1 - lon0 + 1) <= MAX_QUERY_CELLS)) {
      const all: number[] = [];
      boxes.forEach((box, index) => {
        if (bboxesOverlap(clipBox, box)) all.push(index);
      });
      return all;
    }
    const candidates = new Set<number>(unbucketed);
    for (let lat = lat0; lat <= lat1; lat++) {
      for (let lon = lon0; lon <= lon1; lon++) {
        for (const index of cells.get(gridKey(lat, lon)) ?? []) candidates.add(index);
      }
    }
    return [...candidates].filter((index) => bboxesOverlap(clipBox, boxes[index])).sort((a, b) => a - b);
  };
}

function pushKept(segment: LatLon[], keptSegments: LatLon[][], keptPoints: LatLon[]): void {
  if (segment.length >= 2) keptSegments.push(segment);
  else if (segment.length === 1) keptPoints.push(segment[0]);
}

/**
 * Applies a privacy radius to a prepared scope. Segments of clips no endpoint reaches are returned
 * by reference, so callers can reuse whatever they drew for them at a previous radius.
 */
export function applyPrivacyRadius(source: PrivacyPreviewSource, radiusM: number): PrivacyPreviewData {
  const effectiveRadiusM = clampPrivacyRadiusM(radiusM);
  const keptSegments: LatLon[][] = [];
  const keptPoints: LatLon[] = [];
  const omittedSegments: LatLon[][] = [];
  const { totalPoints } = source;

  if (effectiveRadiusM <= 0) {
    for (const clip of source.clips) {
      for (const segment of clip.segments) pushKept(segment, keptSegments, keptPoints);
    }
    return {
      endpoints: [],
      keptSegments,
      keptPoints,
      omittedSegments,
      totalPoints,
      keptPointCount: totalPoints,
      bounds: source.bounds,
    };
  }

  const { endpoints } = source;
  const endpointPoints = endpoints.map(({ point }) => point);
  const endpointBoxes = endpointPoints.map((point) => radiusBbox(point, effectiveRadiusM));
  const overlappingEndpoints = endpointBoxIndex(endpointBoxes);
  let keptPointCount = 0;

  for (const clip of source.clips) {
    const nearbyEndpoints = clip.box
      ? overlappingEndpoints(clip.box).map((index) => endpointPoints[index])
      : endpointPoints;

    if (nearbyEndpoints.length === 0) {
      keptPointCount += clip.recordedCount;
      for (const segment of clip.segments) pushKept(segment, keptSegments, keptPoints);
      continue;
    }

    const recorded = recordedFlags(clip);
    const redactWithMask = launchRedactionMask(nearbyEndpoints, effectiveRadiusM);
    clip.segments.forEach((segment, segmentIndex) => {
      const { runs, keptPoints: keptMask, cutEdges } = redactWithMask(segment);
      const recordedInSegment = recorded[segmentIndex];
      keptMask.forEach((kept, i) => {
        if (kept && recordedInSegment[i]) keptPointCount += 1;
      });
      if (runs.length === 1 && runs[0].length === segment.length) {
        pushKept(segment, keptSegments, keptPoints);
        return;
      }
      for (const run of runs) pushKept(run, keptSegments, keptPoints);

      // Collect contiguous omitted edges so the preview draws dashed lines only where geometry is redacted.
      let omittedRun: LatLon[] = [];
      const flushOmitted = () => {
        if (omittedRun.length >= 2) omittedSegments.push(omittedRun);
        omittedRun = [];
      };
      cutEdges.forEach((cut, i) => {
        if (!cut) {
          flushOmitted();
        } else if (omittedRun.length === 0) {
          omittedRun.push(segment[i], segment[i + 1]);
        } else {
          omittedRun.push(segment[i + 1]);
        }
      });
      flushOmitted();
    });
  }

  let bounds = source.bounds;
  for (const box of endpointBoxes) {
    bounds = mergeBbox(bounds, box);
  }

  return {
    endpoints,
    keptSegments,
    keptPoints,
    omittedSegments,
    totalPoints,
    keptPointCount,
    bounds,
  };
}

export function buildPrivacyPreview(
  flights: readonly ArchiveFlightDto[],
  radiusM: number,
  endpointFlights: readonly ArchiveFlightDto[] = flights,
): PrivacyPreviewData {
  return applyPrivacyRadius(preparePrivacyPreview(flights, endpointFlights), radiusM);
}

/** Deduplicates nearby takeoff/landing labels on the same flight so permanent tooltips never collide. */
export function endpointsAreCoincident(a: LatLon, b: LatLon, thresholdM = 25): boolean {
  return haversineM(a, b) <= thresholdM;
}

export function buildShareExportRequest(input: {
  outPath: string;
  format: ArchiveExportFormat;
  resolvedScope: ResolvedShareScope;
  redactRadiusM: number;
  offline?: boolean;
  includeGaze?: boolean;
}): ArchiveExportRequest {
  const { outPath, format, resolvedScope, redactRadiusM, offline = false, includeGaze = false } = input;
  const effectiveRadiusM = clampPrivacyRadiusM(redactRadiusM);
  const redacted = effectiveRadiusM > 0;
  return {
    outPath,
    format,
    ...(resolvedScope.flightIds !== undefined ? { flightIds: resolvedScope.flightIds } : {}),
    ...(resolvedScope.clipPaths !== undefined ? { clipPaths: resolvedScope.clipPaths } : {}),
    ...(redacted ? { redactLaunchM: effectiveRadiusM } : {}),
    ...(format === 'html' ? { includeGaze: includeGaze && !redacted, offline } : {}),
  };
}
