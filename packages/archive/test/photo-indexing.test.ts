import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { projectGroundFootprint } from 'drone-path-core/ground-footprint';

import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';
import { measureContinuousPointShots } from '../src/gaze.js';
import type { GazeSample } from '../src/gaze.js';
import { inspectClipInput, scanArchive } from '../src/indexed-scan.js';
import { findShotsAtPoint, listArchive, listArchiveFlights, nearArchive } from '../src/query.js';
import { discoverRecordings, isPhoto, scanRecording } from '../src/scanner.js';
import type { ScanRecord } from '../src/scanner.js';
import { ARCHIVE_SCHEMA_VERSION, ArchiveStore, CLIP_FINGERPRINT_VERSION, archiveClipKey } from '../src/store.js';
import type { ClipUpdate } from '../src/store.js';

afterEach(cleanupTmpDirs);

function buildXmpJpeg(xmpXml: string): Buffer {
  const header = Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'ascii');
  const body = Buffer.from(xmpXml, 'utf8');
  const payload = Buffer.concat([header, body]);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(payload.length + 2, 0);
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    Buffer.from([0xff, 0xe1]),
    length,
    payload,
    Buffer.from([0xff, 0xd9]),
  ]);
}

function makeDjiPhoto(lat: number, lon: number, altRel = 60): Buffer {
  const xml = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description xmlns:drone-dji="http://www.dji.com/drone-dji/1.0/"
      xmlns:xmp="http://ns.adobe.com/xap/1.0/"
      xmp:CreateDate="2026-06-15T12:30:00Z"
      drone-dji:GpsLatitude="${lat}"
      drone-dji:GpsLongitude="${lon}"
      drone-dji:AbsoluteAltitude="${altRel + 100}"
      drone-dji:RelativeAltitude="${altRel}"
      drone-dji:GimbalYawDegree="0"
      drone-dji:GimbalPitchDegree="-90"
      drone-dji:GimbalRollDegree="0"
      drone-dji:FlightYawDegree="0"
      drone-dji:FlightPitchDegree="0"
      drone-dji:FlightRollDegree="0" />
  </rdf:RDF>
</x:xmpmeta>`;
  return buildXmpJpeg(xml);
}

function makeRecord(filePath: string, lat: number, lon: number, mediaType: 'video' | 'photo'): ScanRecord {
  return {
    path: filePath,
    mediaType,
    size: 1000,
    mtimeMs: 1_700_000_000_000,
    status: 'ok',
    video: mediaType === 'video' ? { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 300, width: 3840, height: 2160, durationSec: 10 } : null,
    cameraCreationTime: '2026-06-15T12:30:00Z',
    telemetry: {
      source: mediaType === 'photo' ? 'xmp' : 'cammeta',
      method: mediaType === 'photo' ? 'photo-xmp' : 'dvtm-packets',
      fixCount: mediaType === 'photo' ? 1 : 2,
      noLock: 0,
      trackDistanceM: mediaType === 'photo' ? 0 : 10,
    },
    bbox: { minLat: lat, maxLat: lat, minLon: lon, maxLon: lon },
    track: [[{ tSec: 0, lat, lon }]],
    error: null,
  };
}

function makeGazeSample(lat: number, lon: number, tSec = 0): GazeSample {
  const camera = { lat, lon, altitudeM: 60, pitchDeg: -90, yawDeg: 0, rollDeg: 0 };
  const polygon = projectGroundFootprint(camera);
  if (!polygon) throw new Error('expected valid nadir footprint');
  return { tSec, polygon, camera };
}

describe('photo indexing and querying', () => {
  it('discovers .jpg, .jpeg, and .dng files alongside .mp4 and skips _map.mp4', async () => {
    const dir = tmpDir();
    writeFileSync(path.join(dir, 'DJI_0001.MP4'), '');
    writeFileSync(path.join(dir, 'DJI_0001_map.mp4'), '');
    writeFileSync(path.join(dir, 'DJI_0002.JPG'), '');
    writeFileSync(path.join(dir, 'DJI_0003.jpeg'), '');
    writeFileSync(path.join(dir, 'DJI_0004.DNG'), '');
    writeFileSync(path.join(dir, 'notes.txt'), '');

    const files = await discoverRecordings([dir]);
    expect(files.map((file) => path.basename(file))).toEqual([
      'DJI_0001.MP4',
      'DJI_0002.JPG',
      'DJI_0003.jpeg',
      'DJI_0004.DNG',
    ]);
    expect(isPhoto('DJI_0002.JPG')).toBe(true);
    expect(isPhoto('DJI_0003.jpeg')).toBe(true);
    expect(isPhoto('DJI_0004.DNG')).toBe(true);
    expect(isPhoto('DJI_0001.MP4')).toBe(false);
  });

  it('skips SRT sidecar lookup for photos in inspectClipInput', async () => {
    const dir = tmpDir();
    const photoPath = path.join(dir, 'DJI_0002.JPG');
    writeFileSync(photoPath, makeDjiPhoto(37.7749, -122.4194));
    const sidecarFor = vi.fn(async () => path.join(dir, 'DJI_0002.SRT'));

    const inspected = await inspectClipInput(photoPath, sidecarFor);
    expect(inspected).not.toBeNull();
    expect(inspected?.sidecar).toBeNull();
    expect(inspected?.fingerprint.srtSize).toBeNull();
    expect(inspected?.fingerprint.srtMtimeMs).toBeNull();
    expect(sidecarFor).not.toHaveBeenCalled();
  });

  it('scans a DJI XMP JPEG photo and emits gaze without needing ffmpeg', async () => {
    const dir = tmpDir();
    const photoPath = path.join(dir, 'DJI_0002.JPG');
    writeFileSync(photoPath, makeDjiPhoto(37.7749, -122.4194, 60));
    const onGaze = vi.fn();
    const onSegments = vi.fn();

    const record = await scanRecording(photoPath, {
      tools: { ffmpeg: 'missing', ffprobe: 'missing' },
      onGaze,
      onSegments,
    });

    expect(record.mediaType).toBe('photo');
    expect(record.status).toBe('ok');
    expect(record.video).toBeNull();
    expect(record.telemetry?.source).toBe('xmp');
    expect(record.telemetry?.method).toBe('photo-xmp');
    expect(record.bbox).toEqual({
      minLat: 37.7749,
      maxLat: 37.7749,
      minLon: -122.4194,
      maxLon: -122.4194,
    });
    expect(onGaze).toHaveBeenCalledTimes(1);
    expect(onSegments).not.toHaveBeenCalled();
  });

  it('marks JPEG photos without GPS as no-telemetry', async () => {
    const dir = tmpDir();
    const photoPath = path.join(dir, 'NO_GPS.jpg');
    writeFileSync(photoPath, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));

    const record = await scanRecording(photoPath, {
      tools: { ffmpeg: 'missing', ffprobe: 'missing' },
    });

    expect(record.mediaType).toBe('photo');
    expect(record.status).toBe('no-telemetry');
    expect(record.error).toBeNull();
  });

  it('marks DJI photos with (0, 0) XMP as no-gps while preserving metadata and without emitting gaze', async () => {
    const dir = tmpDir();
    const photoPath = path.join(dir, 'NO_LOCK.JPG');
    writeFileSync(photoPath, makeDjiPhoto(0, 0, 60));
    const onGaze = vi.fn();
    const onTrack = vi.fn();

    const record = await scanRecording(photoPath, {
      tools: { ffmpeg: 'missing', ffprobe: 'missing' },
      onGaze,
      onTrack,
    });

    expect(record.mediaType).toBe('photo');
    expect(record.status).toBe('no-gps');
    expect(record.error).toBeNull();
    expect(record.cameraCreationTime).toBe('2026-06-15T12:30:00Z');
    expect(record.photo).toEqual({
      altAbs: 160,
      altRel: 60,
      gimbalYawDeg: 0,
      gimbalPitchDeg: -90,
      gimbalRollDeg: 0,
    });
    expect(record.telemetry).toEqual({
      source: 'xmp',
      method: 'photo-xmp',
      fixCount: 0,
      noLock: 1,
      trackDistanceM: 0,
    });
    expect(record.bbox).toBeNull();
    expect(record.track).toEqual([]);
    expect(onGaze).not.toHaveBeenCalled();
    expect(onTrack).toHaveBeenCalledWith(photoPath, []);
  });

  it('migrates an existing v10 video-only archive to v11 with mediaType video', () => {
    const dir = tmpDir();
    const dbPath = path.join(dir, 'archive.db');
    const raw = new DatabaseSync(dbPath);
    raw.exec(`
      CREATE TABLE archive_revision (revision INTEGER NOT NULL, index_revision INTEGER NOT NULL DEFAULT 0) STRICT;
      INSERT INTO archive_revision VALUES (1, 1);
      CREATE TABLE clips (
        clip_key TEXT PRIMARY KEY,
        availability TEXT NOT NULL CHECK (availability IN ('online', 'offline')),
        size INTEGER NOT NULL,
        mtime_ms REAL NOT NULL,
        srt_size INTEGER,
        srt_mtime_ms REAL,
        schema_version INTEGER NOT NULL,
        min_lat REAL,
        min_lon REAL,
        max_lat REAL,
        max_lon REAL,
        record_json TEXT NOT NULL,
        overview_json TEXT NOT NULL,
        segments_indexed INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      CREATE TABLE clip_samples (
        clip_key TEXT NOT NULL REFERENCES clips (clip_key) ON DELETE CASCADE,
        segment INTEGER NOT NULL,
        sample_index INTEGER NOT NULL,
        t_sec REAL NOT NULL,
        lat REAL NOT NULL,
        lon REAL NOT NULL,
        PRIMARY KEY (clip_key, segment, sample_index)
      ) STRICT;
      CREATE TABLE clip_flights (
        clip_key TEXT PRIMARY KEY REFERENCES clips (clip_key) ON DELETE CASCADE,
        flight_id TEXT NOT NULL,
        flight_order INTEGER NOT NULL,
        split_from_key TEXT REFERENCES clips (clip_key) ON DELETE SET NULL
      ) STRICT;
      CREATE TABLE clip_gaze (
        clip_key TEXT PRIMARY KEY REFERENCES clips (clip_key) ON DELETE CASCADE,
        min_lat REAL,
        max_lat REAL,
        min_lon REAL,
        max_lon REAL,
        samples_json TEXT NOT NULL,
        camera_indexed INTEGER NOT NULL DEFAULT 0
      ) STRICT;
      CREATE TABLE segments (
        clip_key TEXT NOT NULL REFERENCES clips (clip_key) ON DELETE CASCADE,
        segment_index INTEGER NOT NULL,
        segment_type TEXT NOT NULL,
        start_sec REAL NOT NULL,
        end_sec REAL NOT NULL,
        duration_sec REAL NOT NULL,
        smoothness REAL NOT NULL,
        exposure_stable INTEGER NOT NULL,
        mean_speed_mps REAL NOT NULL,
        mean_yaw_rate_deg_per_sec REAL NOT NULL,
        PRIMARY KEY (clip_key, segment_index)
      ) STRICT;
      CREATE TABLE sharpness_runs (
        run_id INTEGER PRIMARY KEY,
        clip_key TEXT NOT NULL REFERENCES clips (clip_key) ON DELETE CASCADE,
        fingerprint_key TEXT NOT NULL,
        method TEXT NOT NULL,
        version TEXT NOT NULL,
        settings_json TEXT NOT NULL,
        sample_count INTEGER NOT NULL,
        analyzed_at_ms INTEGER NOT NULL,
        UNIQUE (clip_key, fingerprint_key, method, version, settings_json)
      ) STRICT;
      CREATE TABLE sharpness_samples (
        run_id INTEGER NOT NULL REFERENCES sharpness_runs (run_id) ON DELETE CASCADE,
        frame_index INTEGER NOT NULL,
        t_sec REAL NOT NULL,
        sharpness_score REAL,
        edge_coverage REAL NOT NULL,
        PRIMARY KEY (run_id, frame_index)
      ) STRICT;
      CREATE TABLE clip_tags (
        file_name TEXT NOT NULL,
        size INTEGER NOT NULL,
        tag TEXT NOT NULL,
        tag_key TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        PRIMARY KEY (file_name, size, tag_key)
      );
      CREATE TABLE flight_names (
        flight_id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        updated_at INTEGER NOT NULL
      ) STRICT;
      PRAGMA user_version = 10;
    `);
    const legacyRecord = {
      path: path.join(dir, 'OLD.MP4'),
      size: 123,
      mtimeMs: 1_700_000_000_000,
      status: 'ok',
      video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 300, width: 1920, height: 1080, durationSec: 10 },
      cameraCreationTime: null,
      telemetry: { source: 'cammeta', method: 'dvtm-packets', fixCount: 1, noLock: 0, trackDistanceM: 0 },
      bbox: { minLat: 37.77, maxLat: 37.77, minLon: -122.42, maxLon: -122.42 },
      track: [[{ tSec: 0, lat: 37.77, lon: -122.42 }]],
      error: null,
    };
    raw.prepare(`
      INSERT INTO clips (
        clip_key, availability, size, mtime_ms, srt_size, srt_mtime_ms, schema_version,
        min_lat, min_lon, max_lat, max_lon, record_json, overview_json, segments_indexed
      ) VALUES (?, 'online', 123, 1700000000000, NULL, NULL, 1, 37.77, -122.42, 37.77, -122.42, ?, '[]', 0)
    `).run(legacyRecord.path.toLowerCase(), JSON.stringify(legacyRecord));
    raw.prepare(`
      INSERT INTO clip_flights VALUES (?, 'flight-1', 0, NULL)
    `).run(legacyRecord.path.toLowerCase());
    raw.close();

    const store = new ArchiveStore(dbPath);
    try {
      expect(ARCHIVE_SCHEMA_VERSION).toBe(11);
      const clips = listArchive(store);
      expect(clips).toHaveLength(1);
      expect(clips[0].mediaType).toBe('video');
      expect(listArchive(store, { mediaType: 'photo' })).toHaveLength(0);
    } finally {
      store.close();
    }
  });

  it('cleans up cached v11 (0, 0) photo rows on open without changing schema version and re-indexes them on rescan', async () => {
    const dir = tmpDir();
    const dbPath = path.join(dir, 'archive.db');
    const noLockPhoto = path.join(dir, 'DJI_0001.JPG');
    const validPhoto = path.join(dir, 'DJI_0002.JPG');
    writeFileSync(noLockPhoto, makeDjiPhoto(0, 0, 60));
    writeFileSync(validPhoto, makeDjiPhoto(37.7749, -122.4194, 60));

    const getTools = vi.fn(async () => ({ ffmpeg: 'missing', ffprobe: 'missing' }));
    await scanArchive([dir], { db: dbPath, getTools });

    // Simulate a v11 archive that cached the (0, 0) photo as ok with Null Island coordinates.
    const key = archiveClipKey(noLockPhoto);
    const raw = new DatabaseSync(dbPath);
    try {
      raw.function('clip_basename', { deterministic: true }, (file) =>
        typeof file === 'string' ? path.basename(file) : null);
      const legacyRecord = makeRecord(noLockPhoto, 0, 0, 'photo');
      const gaze = makeGazeSample(0, 0, 0);
      raw.prepare(`
        UPDATE clips SET
          min_lat = 0, min_lon = 0, max_lat = 0, max_lon = 0,
          schema_version = ?,
          overview_json = ?,
          record_json = ?
        WHERE clip_key = ?
      `).run(
        CLIP_FINGERPRINT_VERSION,
        JSON.stringify([[{ tSec: 0, lat: 0, lon: 0 }]]),
        JSON.stringify(legacyRecord),
        key,
      );
      raw.prepare('INSERT INTO clip_samples VALUES (?, 0, 0, 0, 0, 0)').run(key);
      raw.prepare('INSERT INTO clip_gaze VALUES (?, -0.01, 0.01, -0.01, 0.01, ?, 1)').run(key, JSON.stringify([gaze]));
      raw.exec('PRAGMA user_version = 11');
    } finally {
      raw.close();
    }

    const store = new ArchiveStore(dbPath);
    let revAfterCleanup: number;
    try {
      expect(ARCHIVE_SCHEMA_VERSION).toBe(11);
      revAfterCleanup = store.currentIndexRevision();
      store.updateClipTags(key, 'add', ['Indoor']);
      const clips = listArchive(store);
      const cleaned = clips.find((c) => c.path === noLockPhoto)!;
      const kept = clips.find((c) => c.path === validPhoto)!;
      expect(cleaned.status).toBe('no-gps');
      expect(cleaned.bbox).toBeNull();
      expect(cleaned.track).toEqual([]);
      expect(cleaned.telemetry).toEqual({
        source: 'xmp',
        method: 'photo-xmp',
        fixCount: 0,
        noLock: 1,
        trackDistanceM: 0,
      });
      expect(cleaned.cameraCreationTime).toBe('2026-06-15T12:30:00Z');
      expect(cleaned.tags).toEqual(['Indoor']);
      expect(kept.status).toBe('ok');
      expect(kept.bbox).toEqual({ minLat: 37.7749, maxLat: 37.7749, minLon: -122.4194, maxLon: -122.4194 });
      expect(listArchive(store, { bbox: { minLat: -1, maxLat: 1, minLon: -1, maxLon: 1 } })).toEqual([]);
      expect(nearArchive(store, { lat: 0, lon: 0 }, { radiusM: 1000, includeGaze: true })).toEqual([]);
      expect(store.snapshot().clips.find((c) => c.key === key)?.fingerprint.schemaVersion).toBe(0);
    } finally {
      store.close();
    }

    const check = new DatabaseSync(dbPath);
    try {
      expect(check.prepare('PRAGMA user_version').get()?.user_version).toBe(11);
    } finally {
      check.close();
    }

    // Re-opening is a no-op once cleaned (does not bump index_revision).
    const reopened = new ArchiveStore(dbPath);
    try {
      expect(reopened.currentIndexRevision()).toBe(revAfterCleanup);
    } finally {
      reopened.close();
    }

    // Rescanning updates the cleaned photo's fingerprint back to current without touching valid clips.
    const rescanned = await scanArchive([dir], { db: dbPath, getTools });
    expect(rescanned.find((c) => c.path === noLockPhoto)).toMatchObject({
      status: 'no-gps',
      bbox: null,
      track: [],
    });
    const verify = new ArchiveStore(dbPath);
    try {
      expect(verify.snapshot().clips.find((c) => c.key === key)?.fingerprint.schemaVersion)
        .toBe(CLIP_FINGERPRINT_VERSION);
    } finally {
      verify.close();
    }
  });

  it('filters list, near, bbox, and shots-at queries by mediaType', () => {
    const dir = tmpDir();
    const store = new ArchiveStore(':memory:');
    try {
      const lat = 37.7749;
      const lon = -122.4194;
      const videoPath = path.join(dir, 'VIDEO.MP4');
      const photoPath = path.join(dir, 'PHOTO.JPG');
      const gaze = makeGazeSample(lat, lon, 0);
      const updates: ClipUpdate[] = [
        {
          key: videoPath.toLowerCase(),
          availability: 'online',
          fingerprint: { size: 1000, mtimeMs: 1_700_000_000_000, srtSize: null, srtMtimeMs: null, schemaVersion: CLIP_FINGERPRINT_VERSION },
          record: makeRecord(videoPath, lat, lon, 'video'),
          overview: [[{ tSec: 0, lat, lon }]],
          samples: [{ segment: 0, tSec: 0, lat, lon }, { segment: 0, tSec: 1, lat, lon }],
          gaze: [makeGazeSample(lat, lon, 0), makeGazeSample(lat, lon, 1)],
          segments: [{
            type: 'hover',
            startSec: 0,
            endSec: 1,
            durationSec: 1,
            smoothness: 0.9,
            exposureStable: true,
            meanSpeedMps: 0,
            meanYawRateDegPerSec: 0,
          }],
        },
        {
          key: photoPath.toLowerCase(),
          availability: 'online',
          fingerprint: { size: 1000, mtimeMs: 1_700_000_000_000, srtSize: null, srtMtimeMs: null, schemaVersion: CLIP_FINGERPRINT_VERSION },
          record: makeRecord(photoPath, lat, lon, 'photo'),
          overview: [[{ tSec: 0, lat, lon }]],
          samples: [{ segment: 0, tSec: 0, lat, lon }],
          gaze: [gaze],
        },
      ];
      store.commit(store.currentIndexRevision(), updates, [], [], []);

      const bbox = { minLat: lat - 0.01, maxLat: lat + 0.01, minLon: lon - 0.01, maxLon: lon + 0.01 };
      expect(listArchive(store, { bbox })).toHaveLength(2);
      expect(listArchive(store, { bbox, mediaType: 'photo' }).map((c) => c.path)).toEqual([photoPath]);
      expect(listArchive(store, { bbox, mediaType: 'video' }).map((c) => c.path)).toEqual([videoPath]);

      expect(nearArchive(store, { lat, lon }, { radiusM: 50, includeGaze: true, mediaType: 'photo' }).map((h) => h.clip.path))
        .toContain(photoPath);
      expect(nearArchive(store, { lat, lon }, { radiusM: 50, includeGaze: true, mediaType: 'video' }).every((h) => h.clip.mediaType === 'video'))
        .toBe(true);

      const allShots = findShotsAtPoint(store, { lat, lon });
      expect(allShots).toHaveLength(2);
      const photoShots = findShotsAtPoint(store, { lat, lon }, { mediaType: 'photo' });
      expect(photoShots).toHaveLength(1);
      expect(photoShots[0].clip.mediaType).toBe('photo');
      expect(photoShots[0].durationSec).toBe(0);
    } finally {
      store.close();
    }
  });

  it('matches single-sample gaze footprints in measureContinuousPointShots', () => {
    const sample = makeGazeSample(37.7749, -122.4194, 0);
    const inFrame = measureContinuousPointShots([sample], [], [], { lat: 37.7749, lon: -122.4194 });
    expect(inFrame).toHaveLength(1);
    expect(inFrame[0].startSec).toBe(0);
    expect(inFrame[0].endSec).toBe(0);
    expect(inFrame[0].durationSec).toBe(0);
    expect(inFrame[0].smoothness).toBe(1);

    const outOfFrame = measureContinuousPointShots([sample], [], [], { lat: 38.5, lon: -122.0 });
    expect(outOfFrame).toEqual([]);
  });

  it('groups photos with nearby video flights in ArchiveStore', () => {
    const dir = tmpDir();
    const store = new ArchiveStore(':memory:');
    try {
      const lat = 37.7749;
      const lon = -122.4194;
      const videoPath = path.join(dir, 'DJI_0001.MP4');
      const photoPath = path.join(dir, 'DJI_0002.JPG');
      const updates: ClipUpdate[] = [
        {
          key: videoPath.toLowerCase(),
          availability: 'online',
          fingerprint: { size: 1000, mtimeMs: 1_700_000_000_000, srtSize: null, srtMtimeMs: null, schemaVersion: CLIP_FINGERPRINT_VERSION },
          record: makeRecord(videoPath, lat, lon, 'video'),
          overview: [[{ tSec: 0, lat, lon }]],
          samples: [{ segment: 0, tSec: 0, lat, lon }, { segment: 0, tSec: 10, lat, lon }],
        },
        {
          key: photoPath.toLowerCase(),
          availability: 'online',
          fingerprint: { size: 1000, mtimeMs: 1_700_000_000_000, srtSize: null, srtMtimeMs: null, schemaVersion: CLIP_FINGERPRINT_VERSION },
          record: { ...makeRecord(photoPath, lat, lon, 'photo'), cameraCreationTime: '2026-06-15T12:30:05Z' },
          overview: [[{ tSec: 0, lat, lon }]],
          samples: [{ segment: 0, tSec: 0, lat, lon }],
        },
      ];
      store.commit(store.currentIndexRevision(), updates, [], [], []);
      const flights = listArchiveFlights(store);
      expect(flights).toHaveLength(1);
      expect(flights[0].clips.map((c) => c.path)).toEqual([videoPath, photoPath]);
    } finally {
      store.close();
    }
  });
});
