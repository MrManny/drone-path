import { archiveTagKey } from 'drone-path-archive/tags';
import type { Bbox, LatLon } from 'drone-path-core/geo';
import { splitTrackAtAntimeridian } from 'drone-path-core/track-antimeridian';

import { ARCHIVE_EXPORT_FORMATS } from '../../shared/ipc.js';
import type { ArchiveExportFormat, ArchiveExportRequest, ArchiveFlightDto } from '../../shared/ipc.js';
import { computeItemsBounds, extractClipSpatialItems } from './archivecluster.js';

export type ShareScopeKind = 'all' | 'atlas' | 'tag' | 'selected';
export type CombinedTrackFormat = Exclude<ArchiveExportFormat, 'html'>;

export const COMBINED_TRACK_FORMATS: readonly CombinedTrackFormat[] = ['gpx', 'geojson', 'kml', 'kmz'];

export interface ShareTagOption {
  tag: string;
  flightCount: number;
}

export interface SharePreviewData {
  segments: LatLon[][];
  points: LatLon[];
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

export function buildSharePreview(flights: readonly ArchiveFlightDto[]): SharePreviewData {
  const segments: LatLon[][] = [];
  const points: LatLon[] = [];
  for (const flight of flights) {
    for (const clip of flight.clips) {
      for (const rawSegment of splitTrackAtAntimeridian(clip.track)) {
        const segment = rawSegment
          .filter(isValidLatLon)
          .map(({ lat, lon }): LatLon => ({ lat, lon }));
        if (segment.length >= 2) segments.push(segment);
        else if (segment.length === 1) points.push(segment[0]);
      }
    }
  }
  return {
    segments,
    points,
    bounds: computeItemsBounds(extractClipSpatialItems(flights)),
  };
}

export function buildShareExportRequest(input: {
  outPath: string;
  format: ArchiveExportFormat;
  resolvedScope: ResolvedShareScope;
  offline?: boolean;
  includeGaze?: boolean;
}): ArchiveExportRequest {
  const { outPath, format, resolvedScope, offline = false, includeGaze = false } = input;
  return {
    outPath,
    format,
    ...(resolvedScope.flightIds !== undefined ? { flightIds: resolvedScope.flightIds } : {}),
    ...(resolvedScope.clipPaths !== undefined ? { clipPaths: resolvedScope.clipPaths } : {}),
    ...(format === 'html' ? { includeGaze, offline } : {}),
  };
}
