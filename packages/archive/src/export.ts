import fs from 'node:fs';
import path from 'node:path';

import type { LatLon } from 'drone-path-core/geo';
import { launchRedactor } from 'drone-path-core/launch-redaction';
import {
  markerFormatOf,
  serializeDaVinciResolveCsv,
  serializeFcpxmlMarkers,
} from 'drone-path-core/nle-markers';
import type { MarkerRange } from 'drone-path-core/nle-markers';
import { splitTrackAtAntimeridian } from 'drone-path-core/track-antimeridian';
import { trackFormatOf } from 'drone-path-core/track-format';
import { serializeGeoJsonTracks } from 'drone-path-core/track-geojson';
import { serializeGpxTracks } from 'drone-path-core/track-gpx';
import { serializeKmlTracks } from 'drone-path-core/track-kml';
import { kmzBytes } from 'drone-path-core/track-kmz';
import type { TrackSegment, TrackWaypoint } from 'drone-path-core/track';

import { archiveMapHtml } from './export-map.js';
import type { MapFlight } from './export-map.js';
import { groupFlightMembers } from './flight-members.js';
import { assertNotArchiveFiles } from './output-guard.js';
import { listArchiveSegments, matchesMetadata, segmentFilterOf } from './query.js';
import type { ArchiveSegment, ListFilters } from './query.js';
import { withArchiveStore } from './store.js';

interface ExportOptions {
  filters?: ListFilters;
  flightIds?: readonly string[];
  clipKeys?: readonly string[];
  redactLaunchM?: number;
  includeGaze?: boolean;
}

function exportFlights(
  db: string, { filters = {}, flightIds, clipKeys, redactLaunchM = 0, includeGaze = false }: ExportOptions,
  splitDateline = false,
): MapFlight[] {
  if (!Number.isFinite(redactLaunchM) || redactLaunchM < 0) {
    throw new Error('expected a nonnegative launch redaction radius in meters');
  }
  const redact = redactLaunchM > 0;
  const segmentFilter = segmentFilterOf(filters);
  return withArchiveStore(db, (store) => {
    const { clips, endpoints } = store.readExportCandidates(
      {
        bbox: filters.bbox, availability: filters.availability, mediaType: filters.mediaType,
        segmentFilter, tags: filters.tags, flightIds, clipKeys,
      },
      ({ record }) => matchesMetadata(record, filters),
      { redact, includeGaze: includeGaze && !redact },
    );
    const redactTrack = launchRedactor(endpoints, redactLaunchM);
    const flights = groupFlightMembers(clips);
    return [...flights.values()].flatMap((members) => {
      const selected = members.flatMap(({ record, availability, gaze }) => {
        const geometry = splitDateline ? splitTrackAtAntimeridian(record.track) : record.track;
        const track = redactTrack(geometry).map((segment) => segment.map(({ lat, lon }): LatLon => ({ lat, lon })));
        if (track.length === 0 && gaze.length === 0) return [];
        return [{
          track,
          gaze: gaze.map(({ polygon }) => polygon),
          label: redact ? undefined : record.path.split(/[\\/]/u).at(-1),
          availability: redact ? undefined : availability,
          ...(record.mediaType === 'photo' ? {
            mediaType: 'photo' as const,
            timestamp: redact ? undefined : (record.cameraCreationTime ?? undefined),
            photo: record.photo ?? undefined,
          } : {}),
        }];
      });
      return selected.length > 0 ? [{ clips: selected }] : [];
    });
  });
}

function writeExport(db: string, output: string, content: string | Buffer): void {
  assertNotArchiveFiles(output, db);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, content);
}

export function exportArchiveMap(db: string, output: string, options: ExportOptions & { offline?: boolean } = {}): void {
  if (path.extname(output).toLowerCase() !== '.html') throw new Error('expected an .html output file');
  writeExport(db, output, archiveMapHtml(exportFlights(db, options), { offline: options.offline }));
}

export function exportArchiveTracks(db: string, output: string, options: Omit<ExportOptions, 'includeGaze'> = {}): void {
  const format = trackFormatOf(output);
  if (format === 'json') throw new Error('expected a .gpx, .geojson, .kml, or .kmz output file');
  const flights = exportFlights(db, { ...options, includeGaze: false }, true);
  const tracks: TrackSegment[][] = [];
  const waypoints: TrackWaypoint[] = [];
  for (const { clips } of flights) {
    const flightSegments: TrackSegment[] = [];
    for (const clip of clips) {
      if (clip.mediaType === 'photo') {
        const point = clip.track[0]?.[0];
        if (point) {
          waypoints.push({
            lat: point.lat,
            lon: point.lon,
            altM: clip.photo?.altAbs ?? null,
            altRelM: clip.photo?.altRel ?? null,
            time: clip.timestamp ?? null,
            name: clip.label ?? null,
            gimbalYawDeg: clip.photo?.gimbalYawDeg ?? null,
            gimbalPitchDeg: clip.photo?.gimbalPitchDeg ?? null,
          });
        }
      } else {
        for (const segment of clip.track) {
          flightSegments.push(segment.map(({ lat, lon }) => ({ lat, lon, altM: null, timeMs: null })));
        }
      }
    }
    if (flightSegments.length > 0) tracks.push(flightSegments);
  }
  switch (format) {
    case 'gpx': return writeExport(db, output, serializeGpxTracks(tracks, waypoints));
    case 'geojson': return writeExport(db, output, serializeGeoJsonTracks(tracks, waypoints));
    case 'kml': return writeExport(db, output, serializeKmlTracks(tracks, waypoints));
    case 'kmz': return writeExport(db, output, kmzBytes(serializeKmlTracks(tracks, waypoints)));
  }
}

export function segmentToMarkerRange(segment: ArchiveSegment): MarkerRange {
  const video = segment.clip.video;
  if (
    !video ||
    video.durationSec === null ||
    !Number.isFinite(video.durationSec) ||
    video.durationSec <= 0 ||
    !Number.isFinite(video.fps.value) ||
    video.fps.value <= 0
  ) {
    throw new Error(`clip ${segment.clip.path} is missing video timing metadata for marker export`);
  }
  const durationSec = video.durationSec;
  const startSec = Math.max(0, Math.min(durationSec, segment.startSec));
  const endSec = Math.max(startSec, Math.min(durationSec, segment.endSec));
  const clipName = segment.clip.path.split(/[\\/]/u).at(-1);
  return {
    clipPath: segment.clip.path,
    ...(clipName ? { clipName } : {}),
    fps: video.fps,
    durationSec,
    startSec,
    endSec,
    label: segment.type,
    note:
      `smoothness ${segment.smoothness.toFixed(3)}, ` +
      `speed ${segment.meanSpeedMps.toFixed(2)} m/s, ` +
      `yawRate ${segment.meanYawRateDegPerSec.toFixed(2)} deg/s`,
  };
}

export function exportArchiveMarkers(
  db: string,
  output: string,
  options: { filters?: ListFilters } = {},
): void {
  const format = markerFormatOf(output);
  const segments = listArchiveSegments(db, options.filters, false);
  const markers = segments.map(segmentToMarkerRange);
  writeExport(db, output, serializeMarkers(format, markers));
}

export function serializeMarkers(format: 'csv' | 'fcpxml', markers: readonly MarkerRange[]): string {
  return format === 'csv'
    ? serializeDaVinciResolveCsv(markers)
    : serializeFcpxmlMarkers(markers);
}
