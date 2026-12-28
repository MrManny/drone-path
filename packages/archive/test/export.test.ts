import fs from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { cleanupTmpDirs, probeFixture, tmpDir } from '../../../test/fixtures/core.js';
import { exportArchiveMap, exportArchiveMarkers, exportArchiveTracks } from '../src/export.js';
import { listArchiveFlights } from '../src/query.js';
import { ArchiveStore, CLIP_FINGERPRINT_VERSION } from '../src/store.js';
import type { ClipUpdate } from '../src/store.js';

afterEach(cleanupTmpDirs);

function clip(key: string, start: string, lons: number[], availability: ClipUpdate['availability']): ClipUpdate {
  const track = lons.map((lon, index) => ({ lat: 0, lon, tSec: index * 20 }));
  return {
    key, availability, overview: [track],
    samples: track.map((point) => ({ ...point, segment: 0 })),
    gaze: [{ tSec: 0, polygon: [
      { lat: 0, lon: 0 }, { lat: 0, lon: 0.002 }, { lat: 0.003, lon: 0.002 }, { lat: 0.003, lon: 0 },
    ] }],
    fingerprint: { size: 1, mtimeMs: 0, srtSize: null, srtMtimeMs: null, schemaVersion: CLIP_FINGERPRINT_VERSION },
    record: {
      path: key, size: 1, mtimeMs: 0, cameraCreationTime: start,
      video: { ...probeFixture(), durationSec: (lons.length - 1) * 20 }, status: 'ok',
      telemetry: { source: 'cammeta', method: 'dvtm-packets', fixCount: lons.length, noLock: 0, trackDistanceM: 200 },
      bbox: { minLat: 0, maxLat: 0, minLon: Math.min(...lons), maxLon: Math.max(...lons) },
      track: [track], error: null,
    },
  };
}

function fixture() {
  const dir = tmpDir();
  const db = path.join(dir, 'archive.sqlite');
  const store = new ArchiveStore(db);
  try {
    store.commit(0, [
      clip('/private/DJI_0001.MP4', '2025-01-01T00:00:00Z', [0, 0.004], 'offline'),
      clip('/private/DJI_0002.MP4', '2025-01-01T00:00:21Z', [0.004, 0.0002, 0.02, 0.03, 0.01], 'online'),
      clip('/separate/plan.MP4', '2025-01-03T00:00:00Z', [40, 41], 'online'),
    ], [], [], []);
  } finally {
    store.close();
  }
  return { dir, db };
}

it.each([
  ['gpx', /<trk>/gu],
  ['geojson', /"type": "Feature"/gu],
  ['kml', /<Folder>/gu],
  ['kmz', null],
] as const)('writes deterministic multi-flight %s', (format, flightPattern) => {
  const { dir, db } = fixture();
  const out = path.join(dir, 'flights.' + format);
  exportArchiveTracks(db, out);
  const bytes = fs.readFileSync(out);
  if (flightPattern) expect(bytes.toString('utf8').match(flightPattern)).toHaveLength(2);
  else expect(bytes.subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));
  expect(bytes.toString()).not.toContain('2025-01');
  exportArchiveTracks(db, out);
  expect(fs.readFileSync(out)).toEqual(bytes);
});

it('uses filtered clip selection but protects full-flight endpoints and removes identifying map fields', () => {
  const { dir, db } = fixture();
  const groups = listArchiveFlights(db);
  expect(groups.map(({ clips }) => clips.length)).toEqual([2, 1]);
  const out = path.join(dir, 'flights.html');
  const filters = { availability: 'online' as const, beforeMs: Date.parse('2025-01-02') };
  exportArchiveMap(db, out, { filters, includeGaze: true });
  const raw = fs.readFileSync(out, 'utf8');
  expect(raw).toContain('DJI_0002.MP4');
  expect(raw).not.toContain('DJI_0001.MP4');
  expect(raw).not.toContain('/private/');
  expect(raw).toContain('"gaze":[[');
  exportArchiveMap(db, out, { filters, redactLaunchM: 100, includeGaze: true });
  const text = fs.readFileSync(out, 'utf8');
  expect(text).toContain('"track":[[{"lat":0,"lon":0.004}],[{"lat":0,"lon":0.02},{"lat":0,"lon":0.03}]]');
  expect(text).toContain('"gaze":[]');
  expect(text).not.toContain('DJI_0002.MP4');
  expect(text).not.toContain('2025-01');
  expect(listArchiveFlights(db)).toEqual(groups);
  exportArchiveTracks(db, path.join(dir, 'safe.geojson'), { filters, redactLaunchM: 100 });
  const geojson = JSON.parse(fs.readFileSync(path.join(dir, 'safe.geojson'), 'utf8')) as {
    features: { geometry: { coordinates: number[][][] } }[];
  };
  expect(geojson.features.map(({ geometry }) => geometry.coordinates)).toEqual([[[[0.004, 0], [0.004, 0]], [[0.02, 0], [0.03, 0]]]]);
});

it('exports all clips of selected flights and keeps an explicit empty selection empty', () => {
  const { dir, db } = fixture();
  const [flight] = listArchiveFlights(db);
  const html = path.join(dir, 'flights.html');
  exportArchiveMap(db, html, { flightIds: [flight.flightId] });
  const map = fs.readFileSync(html, 'utf8');
  expect(map).toContain('DJI_0001.MP4');
  expect(map).toContain('DJI_0002.MP4');
  expect(map).not.toContain('plan.MP4');

  const track = path.join(dir, 'flights.gpx');
  exportArchiveTracks(db, track, { flightIds: [flight.flightId] });
  expect(fs.readFileSync(track, 'utf8').match(/<trk>/gu)).toHaveLength(1);
  exportArchiveTracks(db, track, { flightIds: [] });
  expect(fs.readFileSync(track, 'utf8')).not.toContain('<trk>');
});

it('rejects unsupported formats and prevents overwriting the archive at a custom filename', () => {
  const dir = tmpDir();
  const db = path.join(dir, 'archive.geojson');
  expect(() => exportArchiveTracks(db, path.join(dir, 'output.json'))).toThrow('expected a .gpx');
  expect(() => exportArchiveTracks(db, db)).toThrow('cannot overwrite the archive database');
  expect(listArchiveFlights(db)).toEqual([]);
});

it('exports selected clips, not their whole flight, in maps and tracks', () => {
  const { dir, db } = fixture();
  const [flight] = listArchiveFlights(db);
  const selection = { flightIds: [flight.flightId], clipKeys: ['/private/DJI_0001.MP4'] };
  const html = path.join(dir, 'clip.html');
  exportArchiveMap(db, html, selection);
  const map = fs.readFileSync(html, 'utf8');
  expect(map).toContain('DJI_0001.MP4');
  expect(map).not.toContain('DJI_0002.MP4');
  const gpx = path.join(dir, 'clip.gpx');
  exportArchiveTracks(db, gpx, selection);
  const track = fs.readFileSync(gpx, 'utf8');
  expect(track.match(/<trkpt /gu)).toHaveLength(2);
});

describe.for([
  { name: 'map', file: 'export.html', run: (db: string, out: string) => exportArchiveMap(db, out) },
  { name: 'tracks', file: 'export.gpx', run: (db: string, out: string) => exportArchiveTracks(db, out) },
  { name: 'markers', file: 'export.csv', run: (db: string, out: string) => exportArchiveMarkers(db, out) },
])('$name export', ({ file, run }) => {
  it.for(['-wal', '-shm', '-journal'])('refuses to write through a link onto the archive %s sidecar', (suffix) => {
    const { dir, db } = fixture();
    const link = path.join(dir, file);
    fs.symlinkSync(`${db}${suffix}`, link, 'file');
    expect(() => run(db, link)).toThrow('cannot overwrite the archive database');
  });
});

it('cuts dateline crossings into adjacent pieces in the exported tracks', () => {
  const dir = tmpDir();
  const db = path.join(dir, 'archive.sqlite');
  const store = new ArchiveStore(db);
  try {
    store.commit(0, [clip('/survey/DJI_0001.MP4', '2025-01-01T00:00:00Z',
      [180, 179.9, -179.9, -179.8], 'online')], [], [], []);
  } finally {
    store.close();
  }

  const geojson = path.join(dir, 'flights.geojson');
  exportArchiveTracks(db, geojson);
  function lines(): number[][][] {
    const contents = JSON.parse(fs.readFileSync(geojson, 'utf8')) as {
      features: { geometry: { coordinates: number[][][] } }[];
    };
    return contents.features[0].geometry.coordinates;
  }
  expect(lines()).toEqual([
    [[180, 0], [179.9, 0], [180, 0]], [[-180, 0], [-179.9, 0], [-179.8, 0]],
  ]);

  const gpx = path.join(dir, 'flights.gpx');
  exportArchiveTracks(db, gpx);
  const xml = fs.readFileSync(gpx, 'utf8');
  expect(xml.match(/<trkseg>/gu)).toHaveLength(2);
  expect(xml).toContain('lon="179.99999999999997"');
  expect(xml).toContain('lon="-180"');
  expect(xml).not.toContain('lon="180"');

  const kml = path.join(dir, 'flights.kml');
  exportArchiveTracks(db, kml);
  const kmlXml = fs.readFileSync(kml, 'utf8');
  expect(kmlXml).toContain('<coordinates>180,0,0 179.9,0,0 180,0,0</coordinates>');
  expect(kmlXml).toContain('<coordinates>-180,0,0 -179.9,0,0 -179.8,0,0</coordinates>');

  exportArchiveTracks(db, geojson, { redactLaunchM: 100 });
  expect(lines()).toEqual([
    [[179.9, 0], [179.9, 0]], [[-179.9, 0], [-179.9, 0]],
  ]);
});

it('exports matching archive shot segments as DaVinci Resolve CSV and FCPXML markers', () => {
  const dir = tmpDir();
  const db = path.join(dir, 'archive.sqlite');
  const store = new ArchiveStore(db);
  try {
    store.commit(0, [
      {
        ...clip('/survey/DJI_0001.MP4', '2025-01-01T00:00:00Z', [0, 0.004], 'online'),
        segments: [
          {
            type: 'smooth-glide',
            startSec: 1.5,
            endSec: 20.0002,
            durationSec: 18.5,
            smoothness: 0.912,
            exposureStable: true,
            meanSpeedMps: 4.5,
            meanYawRateDegPerSec: 0.25,
          },
        ],
      },
      {
        ...clip('/survey/DJI_0002.MP4', '2025-01-01T00:01:00Z', [0.004, 0.008], 'offline'),
        segments: [
          {
            type: 'orbit',
            startSec: 2,
            endSec: 8,
            durationSec: 6,
            smoothness: 0.5,
            exposureStable: true,
            meanSpeedMps: 3.1,
            meanYawRateDegPerSec: 12.4,
          },
        ],
      },
    ], [], [], []);
  } finally {
    store.close();
  }

  const csvOut = path.join(dir, 'markers.csv');
  exportArchiveMarkers(db, csvOut, {
    filters: { availability: 'online', segmentType: 'smooth-glide', minSmoothness: 0.8 },
  });
  const csv = fs.readFileSync(csvOut, 'utf8');
  expect(csv).toContain('DJI_0001.MP4,00:00:01:15,00:00:20:00,00:00:18:15,Blue,smooth-glide');
  expect(csv).toContain('smoothness 0.912, speed 4.50 m/s, yawRate 0.25 deg/s');
  expect(csv).not.toContain('DJI_0002.MP4');

  const fcpxmlOut = path.join(dir, 'markers.fcpxml');
  exportArchiveMarkers(db, fcpxmlOut);
  const fcpxml = fs.readFileSync(fcpxmlOut, 'utf8');
  expect(fcpxml).toContain('<fcpxml version="1.10">');
  expect(fcpxml).toContain('value="smooth-glide"');
  expect(fcpxml).toContain('value="orbit"');

  expect(() => exportArchiveMarkers(db, path.join(dir, 'bad.txt'))).toThrow(
    'expected a .csv or .fcpxml output file',
  );
  expect(() => exportArchiveMarkers(path.join(dir, 'db.csv'), path.join(dir, 'db.csv'))).toThrow(
    'cannot overwrite the archive database',
  );
});

function mixedFixture() {
  const dir = tmpDir();
  const db = path.join(dir, 'archive.sqlite');
  const store = new ArchiveStore(db);
  try {
    const photoPoint = { lat: 46.6135, lon: 14.263, tSec: 0 };
    const photoClip: ClipUpdate = {
      key: '/survey/DJI_0010.JPG',
      availability: 'online',
      overview: [[photoPoint]],
      samples: [{ ...photoPoint, segment: 0 }],
      gaze: [],
      fingerprint: { size: 1, mtimeMs: 0, srtSize: null, srtMtimeMs: null, schemaVersion: CLIP_FINGERPRINT_VERSION },
      record: {
        path: '/survey/DJI_0010.JPG',
        mediaType: 'photo',
        size: 1,
        mtimeMs: 0,
        cameraCreationTime: '2026-06-15T12:30:00Z',
        video: null,
        photo: { altAbs: 350.5, altRel: 60, gimbalYawDeg: 45, gimbalPitchDeg: -90 },
        status: 'ok',
        telemetry: { source: 'xmp', method: 'photo-xmp', fixCount: 1, noLock: 0, trackDistanceM: 0 },
        bbox: { minLat: 46.6135, maxLat: 46.6135, minLon: 14.263, maxLon: 14.263 },
        track: [[photoPoint]],
        error: null,
      },
    };
    store.commit(0, [
      clip('/survey/DJI_0001.MP4', '2026-06-15T12:00:00Z', [14.26, 14.27], 'online'),
      photoClip,
    ], [], [], []);
  } finally {
    store.close();
  }
  return { dir, db };
}

it('exports photos as point/waypoint geometry alongside video tracks across GeoJSON, GPX, KML, and HTML map', () => {
  const { dir, db } = mixedFixture();
  const geojsonOut = path.join(dir, 'mixed.geojson');
  exportArchiveTracks(db, geojsonOut);
  const geojson = JSON.parse(fs.readFileSync(geojsonOut, 'utf8')) as {
    features: { geometry: { type: string; coordinates: unknown }; properties: Record<string, unknown> }[];
  };
  expect(geojson.features).toHaveLength(2);
  expect(geojson.features[0].geometry.type).toBe('MultiLineString');
  expect(geojson.features[1]).toEqual({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [14.263, 46.6135, 350.5] },
    properties: {
      mediaType: 'photo',
      name: 'DJI_0010.JPG',
      timestamp: '2026-06-15T12:30:00Z',
      altitudeM: 350.5,
      relativeAltitudeM: 60,
      gimbalYawDeg: 45,
      gimbalPitchDeg: -90,
    },
  });

  const gpxOut = path.join(dir, 'mixed.gpx');
  exportArchiveTracks(db, gpxOut);
  const gpx = fs.readFileSync(gpxOut, 'utf8');
  expect(gpx.match(/<wpt /gu)).toHaveLength(1);
  expect(gpx.match(/<trk>/gu)).toHaveLength(1);
  expect(gpx).toContain('<name>DJI_0010.JPG</name>');
  expect(gpx).toContain('<ele>350.5</ele>');
  expect(gpx).toContain('<time>2026-06-15T12:30:00Z</time>');
  expect(gpx).toContain('gimbalYaw=45, gimbalPitch=-90');

  const kmlOut = path.join(dir, 'mixed.kml');
  exportArchiveTracks(db, kmlOut);
  const kml = fs.readFileSync(kmlOut, 'utf8');
  expect(kml.match(/<LineString>/gu)).toHaveLength(1);
  expect(kml.match(/<Point>/gu)).toHaveLength(1);
  expect(kml).toContain('<coordinates>14.263,46.6135,350.5</coordinates>');
  expect(kml).toContain('<Data name="gimbalPitchDeg"><value>-90</value></Data>');

  const htmlOut = path.join(dir, 'mixed.html');
  exportArchiveMap(db, htmlOut);
  const html = fs.readFileSync(htmlOut, 'utf8');
  expect(html).toContain('"mediaType":"photo"');
  expect(html).toContain('"gimbalPitchDeg":-90');
  expect(html).toContain('DJI_0010.JPG');
});

it.for([
  ['photo', { waypoints: 1, tracks: 0 }, 'DJI_0010.JPG', 'DJI_0001.MP4'],
  ['video', { waypoints: 0, tracks: 1 }, 'DJI_0001.MP4', 'DJI_0010.JPG'],
] as const)('restricts track and map exports to %s media', ([mediaType, counts, kept, dropped]) => {
  const { dir, db } = mixedFixture();
  const gpxOut = path.join(dir, 'filtered.gpx');
  exportArchiveTracks(db, gpxOut, { filters: { mediaType } });
  const gpx = fs.readFileSync(gpxOut, 'utf8');
  expect({ waypoints: gpx.match(/<wpt /gu)?.length ?? 0, tracks: gpx.match(/<trk>/gu)?.length ?? 0 }).toEqual(counts);

  const htmlOut = path.join(dir, 'filtered.html');
  exportArchiveMap(db, htmlOut, { filters: { mediaType } });
  const html = fs.readFileSync(htmlOut, 'utf8');
  expect(html).toContain(kept);
  expect(html).not.toContain(dropped);
});
