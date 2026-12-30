import fs from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { serializeGeoJson, serializeGeoJsonTracks } from '../src/track-geojson.js';
import { serializeGpx, serializeGpxTracks } from '../src/track-gpx.js';
import { serializeKml, serializeKmlTracks } from '../src/track-kml.js';
import { kmzBytes } from '../src/track-kmz.js';
import { buildTrack } from '../src/track.js';
import type { TrackWaypoint } from '../src/track.js';
import type { TrackExportInput } from '../src/track-write.js';
import {
  photoTrackFileBytes,
  trackFileBytes,
  writePhotoTrackFile,
  writeTrackFile,
} from '../src/track-write.js';
import {
  buildTelemetryDocument,
  serializeTelemetryDocument,
} from '../src/telemetry-json.js';
import type { TelemetryFrameInput } from '../src/telemetry-json.js';
import {
  TRACK_ROWS,
  cleanupTmpDirs,
  tmpDir,
  trackDocumentFixture,
  trackExportFixture,
} from '../../../test/fixtures/core.js';

afterEach(cleanupTmpDirs);

describe('trackFileBytes', () => {
  const input = trackExportFixture();

  it.each([
    ['flight.gpx', serializeGpx(buildTrack(TRACK_ROWS))],
    ['flight.geojson', serializeGeoJson(buildTrack(TRACK_ROWS))],
    ['flight.kml', serializeKml(buildTrack(TRACK_ROWS))],
  ] as const)('matches the serializer bytes for %s', (file, expected) => {
    expect(trackFileBytes(file, input)).toBe(expected);
  });

  it('wraps the KML for .kmz', () => {
    expect(
      (trackFileBytes('flight.kmz', input) as Buffer).equals(
        kmzBytes(serializeKml(buildTrack(TRACK_ROWS))),
      ),
    ).toBe(true);
  });

  it('produces the unchanged telemetry document bytes for .json', () => {
    expect(trackFileBytes('flight.json', input)).toBe(
      serializeTelemetryDocument(buildTelemetryDocument(input.document)),
    );
  });
});

describe('full-recording track export', () => {
  it('keeps every record when the stream carries more records than frames', () => {
    const rows: TelemetryFrameInput[] = Array.from({ length: 7 }, (_, i) => ({
      lat: 46.6 + i / 1e5,
      lng: 14.2,
    }));
    const input: TrackExportInput = {
      document: { ...trackDocumentFixture(rows), frameCount: 5 },
      track: {
        records: rows.map((row, i) => ({ ...row, tSec: i / 30 })),
        fpsValue: 30,
        frameCount: 5,
      },
    };
    const gpx = trackFileBytes('flight.gpx', input) as string;
    expect(gpx.match(/<trkpt /g)).toHaveLength(7);
  });

  it('exports every fix across a spread cammeta-scan stream', () => {
    const scanRows: TelemetryFrameInput[] = [
      { lat: 1, lng: 2 },
      { lat: 3, lng: 4 },
      { lat: 5, lng: 6 },
    ];
    const scanInput: TrackExportInput = {
      document: { ...trackDocumentFixture(scanRows), frameCount: 300 },
      track: {
        records: [
          { ...scanRows[0], tSec: 0.5 },
          { ...scanRows[1], tSec: 5 },
          { ...scanRows[2], tSec: 10 },
        ],
        fpsValue: 30,
        frameCount: 300,
      },
    };
    const gpx = trackFileBytes('flight.gpx', scanInput) as string;
    expect(gpx.match(/<trkpt /g)).toHaveLength(3);
    expect(gpx).toContain('lat="1"');
    expect(gpx).toContain('lat="3"');
    expect(gpx).toContain('lat="5"');
  });
});

describe('writeTrackFile', () => {
  it('writes the format bytes under a created folder', () => {
    const file = path.join(tmpDir(), 'nested', 'flight.gpx');
    writeTrackFile(file, trackExportFixture());
    expect(fs.readFileSync(file, 'utf8')).toBe(serializeGpx(buildTrack(TRACK_ROWS)));
  });

  it('writes byte-identical telemetry documents for .json covering the full recording', () => {
    const file = path.join(tmpDir(), 'nested', 'flight.json');
    const input = trackExportFixture();
    writeTrackFile(file, input);
    expect(fs.readFileSync(file, 'utf8')).toBe(
      serializeTelemetryDocument(buildTelemetryDocument(input.document)),
    );
    const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as { frames: Array<{ frame: number }> };
    expect(doc.frames.map((f) => f.frame)).toEqual([0, 1, 2, 3, 4]);
  });

  it('rejects an unsupported extension before writing anything', () => {
    const file = path.join(tmpDir(), 'flight.txt');
    expect(() => writeTrackFile(file, trackExportFixture())).toThrow(
      'unsupported track file extension',
    );
    expect(fs.existsSync(file)).toBe(false);
  });
});

describe('photo track export', () => {
  const waypoint: TrackWaypoint = {
    lat: 47.3769,
    lon: 8.5417,
    altM: 520,
    altRelM: 85.4,
    time: '2026-05-01T10:00:00Z',
    name: 'DJI_0042.JPG',
    gimbalYawDeg: 135,
    gimbalPitchDeg: -30,
  };

  it.each([
    ['photo.gpx', serializeGpxTracks([], [waypoint])],
    ['photo.geojson', serializeGeoJsonTracks([], [waypoint])],
    ['photo.kml', serializeKmlTracks([], [waypoint])],
  ] as const)('matches the waypoint serializer bytes for %s', (file, expected) => {
    expect(photoTrackFileBytes(file, waypoint)).toBe(expected);
  });

  it('wraps the waypoint KML for .kmz', () => {
    expect(
      (photoTrackFileBytes('photo.kmz', waypoint) as Buffer).equals(
        kmzBytes(serializeKmlTracks([], [waypoint])),
      ),
    ).toBe(true);
  });

  it('rejects .json with PHOTO_TELEMETRY_JSON_UNSUPPORTED before writing anything', () => {
    const file = path.join(tmpDir(), 'photo.json');
    let caught: unknown;
    try {
      writePhotoTrackFile(file, waypoint);
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({
      code: 'PHOTO_TELEMETRY_JSON_UNSUPPORTED',
      message: 'telemetry JSON export is not supported for photos; choose .gpx, .geojson, .kml, or .kmz',
    });
    expect(fs.existsSync(file)).toBe(false);
  });

  it('writes the waypoint bytes under a created folder', () => {
    const file = path.join(tmpDir(), 'nested', 'photo.gpx');
    writePhotoTrackFile(file, waypoint);
    expect(fs.readFileSync(file, 'utf8')).toBe(serializeGpxTracks([], [waypoint]));
  });
});
