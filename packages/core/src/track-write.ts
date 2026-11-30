// The imperative shell for track exports: routes one export input to the
// format its file extension selects and writes the bytes. The .json format is
// the telemetry document, byte-for-byte unchanged; the track formats export
// every decoded record of the recording.

import fs from 'node:fs';
import path from 'node:path';

import {
  buildTelemetryDocument,
  serializeTelemetryDocument,
  writeTelemetryDocument,
} from './telemetry-json.js';
import type { TelemetryDocumentInput } from './telemetry-json.js';
import { serializeGeoJson } from './track-geojson.js';
import { serializeGpx } from './track-gpx.js';
import { serializeKml } from './track-kml.js';
import { kmzBytes } from './track-kmz.js';
import { trackFormatOf } from './track-format.js';
import { buildTrack } from './track.js';
import type { TrackStream } from './track.js';

export interface TrackExportInput {
  /** The frame-indexed telemetry document records; serve the .json format. */
  document: TelemetryDocumentInput;
  /** The fix-faithful, time-keyed records; serve the track formats. */
  track: TrackStream;
}

function serializeTrack(
  format: Exclude<ReturnType<typeof trackFormatOf>, 'json'>,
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

export function writeTrackFile(
  file: string,
  input: TrackExportInput,
): void {
  const format = trackFormatOf(file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (format === 'json') {
    // Delegated so the telemetry document bytes can never drift.
    writeTelemetryDocument(file, input.document);
    return;
  }
  fs.writeFileSync(file, serializeTrack(format, input));
}
