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
export const DEFAULT_PRIVACY_RADIUS_M = 150;
export const MIN_PRIVACY_RADIUS_M = 0;
export const MAX_PRIVACY_RADIUS_M = 500;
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
  omittedSegments: LatLon[][];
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

export function buildPrivacyPreview(
  flights: readonly ArchiveFlightDto[],
  radiusM: number,
  endpointFlights: readonly ArchiveFlightDto[] = flights,
): PrivacyPreviewData {
  const effectiveRadiusM = clampPrivacyRadiusM(radiusM);
  const endpoints = extractFlightEndpoints(endpointFlights);
  const keptSegments: LatLon[][] = [];
  const omittedSegments: LatLon[][] = [];

  if (effectiveRadiusM <= 0) {
    for (const flight of flights) {
      for (const clip of flight.clips) {
        for (const segment of splitTrackAtAntimeridian(clip.track)) {
          const valid = segment
            .filter(isValidLatLon)
            .map(({ lat, lon }): LatLon => ({ lat, lon }));
          if (valid.length >= 2) keptSegments.push(valid);
        }
      }
    }
    const bounds = computeItemsBounds(extractClipSpatialItems(flights));
    return { endpoints: [], keptSegments, omittedSegments, bounds };
  }

  const redact = launchRedactor(
    endpoints.map(({ point }) => point),
    effectiveRadiusM,
  );

  for (const flight of flights) {
    for (const clip of flight.clips) {
      const split = splitTrackAtAntimeridian(clip.track);
      for (const rawSegment of split) {
        const segment = rawSegment
          .filter(isValidLatLon)
          .map(({ lat, lon }): LatLon => ({ lat, lon }));
        if (segment.length === 0) continue;

        const kept = redact([segment]);
        for (const run of kept) {
          if (run.length >= 2) keptSegments.push(run);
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
  for (const { point } of endpoints) {
    bounds = mergeBbox(bounds, radiusBbox(point, effectiveRadiusM));
  }

  return { endpoints, keptSegments, omittedSegments, bounds };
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
