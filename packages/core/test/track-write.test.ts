import fs from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { serializeGeoJson } from '../src/track-geojson.js';
import { serializeGpx } from '../src/track-gpx.js';
import { serializeKml } from '../src/track-kml.js';
import { kmzBytes } from '../src/track-kmz.js';
import { buildTrack } from '../src/track.js';
import type { TrackExportInput } from '../src/track-write.js';
import { trackFileBytes, writeTrackFile } from '../src/track-write.js';
import {
  buildTelemetryDocument,
  serializeTelemetryDocument,
  writeTelemetryDocument,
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
    const dir = tmpDir();
    const viaTrack = path.join(dir, 'a', 'flight.json');
    const viaDocument = path.join(dir, 'b', 'flight.json');
    const input = trackExportFixture();
    writeTrackFile(viaTrack, input);
    writeTelemetryDocument(viaDocument, input.document);
    expect(fs.readFileSync(viaTrack)).toEqual(fs.readFileSync(viaDocument));
    const doc = JSON.parse(fs.readFileSync(viaTrack, 'utf8')) as { frames: Array<{ frame: number }> };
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
