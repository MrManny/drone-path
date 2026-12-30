// The imperative shell for track exports: routes one export input to the
// format its file extension selects and writes the bytes. The .json format is
// the telemetry document, byte-for-byte unchanged; the track formats export
// every decoded record of the recording. A photo exports as one waypoint and
// has no telemetry document, so it supports the track formats only.

import fs from 'node:fs';
import path from 'node:path';

import { codedError } from './errors.js';
import {
  buildTelemetryDocument,
  serializeTelemetryDocument,
} from './telemetry-json.js';
import type { TelemetryDocumentInput } from './telemetry-json.js';
import { serializeGeoJson, serializeGeoJsonTracks } from './track-geojson.js';
import { serializeGpx, serializeGpxTracks } from './track-gpx.js';
import { serializeKml, serializeKmlTracks } from './track-kml.js';
import { kmzBytes } from './track-kmz.js';
import { trackFormatOf } from './track-format.js';
import { buildTrack } from './track.js';
import type { TrackStream, TrackWaypoint } from './track.js';

export interface TrackExportInput {
  /** The frame-indexed telemetry document records; serve the .json format. */
  document: TelemetryDocumentInput;
  /** The fix-faithful, time-keyed records; serve the track formats. */
  track: TrackStream;
}

type TrackOnlyFormat = Exclude<ReturnType<typeof trackFormatOf>, 'json'>;

function serializeTrack(
  format: TrackOnlyFormat,
  input: TrackExportInput,
): string | Buffer {
  const track = buildTrack(input.track.records);
  switch (format) {
    case 'gpx':
      return serializeGpx(track);
    case 'geojson':
      return serializeGeoJson(track);
    case 'kml':
      return serializeKml(track);
    case 'kmz':
      return kmzBytes(serializeKml(track));
  }
}

export function trackFileBytes(
  file: string,
  input: TrackExportInput,
): string | Buffer {
  const format = trackFormatOf(file);
  if (format === 'json') {
    return serializeTelemetryDocument(buildTelemetryDocument(input.document));
  }
  return serializeTrack(format, input);
}

function serializePhotoTrack(
  format: TrackOnlyFormat,
  waypoint: TrackWaypoint,
): string | Buffer {
  switch (format) {
    case 'gpx':
      return serializeGpxTracks([], [waypoint]);
    case 'geojson':
      return serializeGeoJsonTracks([], [waypoint]);
    case 'kml':
      return serializeKmlTracks([], [waypoint]);
    case 'kmz':
      return kmzBytes(serializeKmlTracks([], [waypoint]));
  }
}

export function photoTrackFileBytes(
  file: string,
  waypoint: TrackWaypoint,
): string | Buffer {
  const format = trackFormatOf(file);
  if (format === 'json') {
    throw codedError(
      'telemetry JSON export is not supported for photos; choose .gpx, .geojson, .kml, or .kmz',
      { code: 'PHOTO_TELEMETRY_JSON_UNSUPPORTED' },
    );
  }
  return serializePhotoTrack(format, waypoint);
}

function writeBytes(file: string, bytes: string | Buffer): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, bytes);
}

export function writeTrackFile(
  file: string,
  input: TrackExportInput,
): void {
  writeBytes(file, trackFileBytes(file, input));
}

export function writePhotoTrackFile(
  file: string,
  waypoint: TrackWaypoint,
): void {
  writeBytes(file, photoTrackFileBytes(file, waypoint));
}
