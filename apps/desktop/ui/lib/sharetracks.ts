import { archiveTagKey } from 'drone-path-archive/tags';
import { haversineM } from 'drone-path-core/geo';
import type { Bbox, LatLon } from 'drone-path-core/geo';
import { launchRedactor } from 'drone-path-core/launch-redaction';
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

export function buildPrivacyPreview(
  flights: readonly ArchiveFlightDto[],
  radiusM: number,
  endpointFlights: readonly ArchiveFlightDto[] = flights,
): PrivacyPreviewData {
  const effectiveRadiusM = clampPrivacyRadiusM(radiusM);
  const endpoints = extractFlightEndpoints(endpointFlights);
  const keptSegments: LatLon[][] = [];
  const keptPoints: LatLon[] = [];
  const omittedSegments: LatLon[][] = [];
  let totalPoints = 0;
  let keptPointCount = 0;

  if (effectiveRadiusM <= 0) {
    for (const flight of flights) {
      for (const clip of flight.clips) {
        for (const raw of clip.track) {
          const recorded = raw.filter(isValidLatLon).length;
          totalPoints += recorded;
          keptPointCount += recorded;
        }
        for (const segment of splitTrackAtAntimeridian(clip.track)) {
          const valid = segment
            .filter(isValidLatLon)
            .map(({ lat, lon }): LatLon => ({ lat, lon }));
          if (valid.length >= 2) keptSegments.push(valid);
          else if (valid.length === 1) keptPoints.push(valid[0]);
        }
      }
    }
    const bounds = computeItemsBounds(extractClipSpatialItems(flights));
    return {
      endpoints: [],
      keptSegments,
      keptPoints,
      omittedSegments,
      totalPoints,
      keptPointCount,
      bounds,
    };
  }

  const endpointBoxes = endpoints.map(({ point }) => ({
    point,
    box: radiusBbox(point, effectiveRadiusM),
  }));

  for (const flight of flights) {
    for (const clip of flight.clips) {
      // Count recorded points before antimeridian splitting so synthetic ±180° vertices
      // never inflate totalPoints or mask a zero-trackpoint export.
      const recordedSegments: LatLon[][] = [];
      let recordedCount = 0;
      for (const raw of clip.track) {
        const recorded = raw
          .filter(isValidLatLon)
          .map(({ lat, lon }): LatLon => ({ lat, lon }));
        if (recorded.length === 0) continue;
        recordedCount += recorded.length;
        recordedSegments.push(recorded);
      }
      totalPoints += recordedCount;

      const split = splitTrackAtAntimeridian(clip.track);
      const validSegments: LatLon[][] = [];
      let clipBox: Bbox | null = clip.bbox;
      for (const rawSegment of split) {
        const segment = rawSegment
          .filter(isValidLatLon)
          .map(({ lat, lon }): LatLon => ({ lat, lon }));
        if (segment.length === 0) continue;
        validSegments.push(segment);
        if (!clip.bbox) {
          clipBox = mergeBbox(clipBox, segmentBbox(segment));
        }
      }
      if (validSegments.length === 0) continue;

      const nearbyEndpoints = clipBox
        ? endpointBoxes
            .filter(({ box }) => bboxesOverlap(clipBox, box))
            .map(({ point }) => point)
        : endpointBoxes.map(({ point }) => point);

      if (nearbyEndpoints.length === 0) {
        keptPointCount += recordedCount;
        for (const segment of validSegments) {
          if (segment.length >= 2) keptSegments.push(segment);
          else if (segment.length === 1) keptPoints.push(segment[0]);
        }
        continue;
      }

      const redact = launchRedactor(nearbyEndpoints, effectiveRadiusM);
      for (const run of redact(recordedSegments)) {
        keptPointCount += run.length;
      }

      for (const segment of validSegments) {
        const kept = redact([segment]);
        for (const run of kept) {
          if (run.length >= 2) keptSegments.push(run);
          else if (run.length === 1) keptPoints.push(run[0]);
        }

        // Fast path: if every vertex survived as a single contiguous run, no edges were omitted.
        if (kept.length === 1 && kept[0].length === segment.length) {
          continue;
        }

        // Collect contiguous omitted edges so the preview draws dashed lines only where geometry is redacted.
        let omittedRun: LatLon[] = [];
        const flushOmitted = () => {
          if (omittedRun.length >= 2) omittedSegments.push(omittedRun);
          omittedRun = [];
        };
        for (let i = 1; i < segment.length; i += 1) {
          const start = segment[i - 1];
          const end = segment[i];
          const edgeKept = redact([[start, end]]);
          const isKeptEdge = edgeKept.length === 1 && edgeKept[0].length === 2;
          if (!isKeptEdge) {
            if (omittedRun.length === 0) {
              omittedRun.push(start, end);
            } else {
              omittedRun.push(end);
            }
          } else {
            flushOmitted();
          }
        }
        flushOmitted();
      }
    }
  }

  let bounds = computeItemsBounds(extractClipSpatialItems(flights));
  for (const { box } of endpointBoxes) {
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
