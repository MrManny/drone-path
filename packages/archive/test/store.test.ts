import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, describe, expect, it } from 'vitest';

import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';
import { archiveClipKey as sharpnessArchiveClipKey } from '../src/sharpness.js';
import { ARCHIVE_SCHEMA_VERSION, ArchiveStore, archiveClipKey } from '../src/store.js';

afterEach(cleanupTmpDirs);

describe('archiveClipKey', () => {
  it('lower-cases keys only on win32', () => {
    const file = path.join('Media', 'DJI_0001.MP4');
    expect(archiveClipKey(file)).toBe(process.platform === 'win32' ? file.toLowerCase() : file);
  });

  it('stays re-exported from the sharpness module', () => {
    expect(sharpnessArchiveClipKey).toBe(archiveClipKey);
  });
});

it('opens and reads a current archive while another connection holds a write reservation', () => {
  const file = path.join(tmpDir(), 'archive.sqlite');
  new ArchiveStore(file).close();
  const writer = new DatabaseSync(file);
  try {
    writer.exec('BEGIN IMMEDIATE');
    const reader = new ArchiveStore(file);
    try {
      expect(reader.listClips()).toEqual([]);
    } finally {
      reader.close();
    }
  } finally {
    writer.close();
  }
});

it('opens a file archive in WAL mode', () => {
  const file = path.join(tmpDir(), 'archive.sqlite');
  new ArchiveStore(file).close();
  const db = new DatabaseSync(file);
  try {
    expect(db.prepare('PRAGMA journal_mode').get()?.journal_mode).toBe('wal');
  } finally {
    db.close();
  }
});

it('opens a rollback-journal archive that another connection is reading', () => {
  const file = path.join(tmpDir(), 'archive.sqlite');
  new ArchiveStore(file).close();
  const reader = new DatabaseSync(file);
  try {
    reader.exec('PRAGMA journal_mode = DELETE');
    reader.exec('BEGIN');
    reader.prepare('SELECT * FROM clips').all();
    const store = new ArchiveStore(file);
    try {
      expect(store.listClips()).toEqual([]);
      expect(reader.prepare('PRAGMA journal_mode').get()?.journal_mode).toBe('delete');
    } finally {
      store.close();
    }
  } finally {
    reader.close();
  }
});

it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)(
  'reads a read-only rollback-journal archive without switching it to WAL',
  () => {
    const file = path.join(tmpDir(), 'archive.sqlite');
    new ArchiveStore(file).close();
    const db = new DatabaseSync(file);
    db.exec('PRAGMA journal_mode = DELETE');
    db.close();
    fs.chmodSync(file, 0o444);
    const store = new ArchiveStore(file);
    try {
      expect(store.listClips()).toEqual([]);
    } finally {
      store.close();
    }
  },
);

it('leaves the journal mode of a rejected non-archive database alone', () => {
  const file = path.join(tmpDir(), 'other.sqlite');
  const db = new DatabaseSync(file);
  try {
    db.exec('CREATE TABLE notes (body TEXT)');
    expect(() => new ArchiveStore(file)).toThrow('existing database has no archive schema');
    expect(db.prepare('PRAGMA journal_mode').get()?.journal_mode).toBe('delete');
  } finally {
    db.close();
  }
});

it.for(['clip_flight_starts', 'clip_flights_flight', 'clip_flights_split_from'])(
  'adds the %s index to an existing archive without changing its schema version',
  (index) => {
    const file = path.join(tmpDir(), 'archive.sqlite');
    new ArchiveStore(file).close();

    const db = new DatabaseSync(file);
    try {
      db.exec(`DROP INDEX ${index}`);
      new ArchiveStore(file).close();
      expect(db.prepare('PRAGMA user_version').get()?.user_version).toBe(ARCHIVE_SCHEMA_VERSION);
      expect(db.prepare('SELECT name FROM sqlite_schema WHERE name = ?').get(index)).toEqual({ name: index });
    } finally {
      db.close();
    }
  },
);

it('reads launch endpoints from the first and last flight clips that have samples', () => {
  const base = tmpDir();
  const file = path.join(base, 'archive.sqlite');
  const clip = (name: string, samples: { segment: number; tSec: number; lat: number; lon: number }[]) => ({
    key: path.join(base, name),
    availability: 'online' as const,
    fingerprint: { size: 100, mtimeMs: 1000, srtSize: null, srtMtimeMs: null, schemaVersion: 1 },
    record: {
      path: path.join(base, name), size: 100, mtimeMs: 1000, status: 'ok' as const, video: null,
      cameraCreationTime: null, telemetry: null, bbox: null, track: [], error: null,
    },
    overview: [],
    samples,
  });
  const clips = [
    clip('a.mp4', []),
    clip('b.mp4', [
      { segment: 0, tSec: 0, lat: 1, lon: 1 }, { segment: 0, tSec: 1, lat: 1, lon: 2 },
      { segment: 1, tSec: 2, lat: 1, lon: 3 },
    ]),
    clip('c.mp4', [{ segment: 0, tSec: 0, lat: 2, lon: 1 }, { segment: 1, tSec: 1, lat: 2, lon: 2 }]),
    clip('d.mp4', []),
    clip('e.mp4', [{ segment: 0, tSec: 0, lat: 3, lon: 1 }]),
  ];
  const store = new ArchiveStore(file);
  const db = new DatabaseSync(file);
  try {
    store.commit(0, clips, [], [], []);
    const assign = db.prepare('UPDATE clip_flights SET flight_id = ?, flight_order = ? WHERE clip_key = ?');
    for (const [order, { key }] of clips.slice(0, 4).entries()) assign.run('flight-1', order, key);
    assign.run('flight-2', 0, clips[4].key);

    const { endpoints } = store.readExportCandidates(undefined, undefined, () => true, { includeGaze: false, redact: true });
    expect(endpoints).toEqual([
      { lat: 1, lon: 1 }, { lat: 3, lon: 1 },
      { lat: 2, lon: 2 }, { lat: 3, lon: 1 },
    ]);
  } finally {
    db.close();
    store.close();
  }
});

it('rejects an unsupported database schema and leaves its version intact', () => {
  const file = path.join(tmpDir(), 'archive.sqlite');
  const newer = ARCHIVE_SCHEMA_VERSION + 1;
  const db = new DatabaseSync(file);
  try {
    db.exec(`PRAGMA user_version = ${newer}`);
    let caught: unknown;
    try {
      new ArchiveStore(file);
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(Error);
    expect((caught as Error).message).toBe(`unsupported archive database schema version: ${newer}`);
    expect((caught as Error & { code?: string }).code).toBe('ARCHIVE_SCHEMA_UNSUPPORTED');
    expect(db.prepare('PRAGMA user_version').get()?.user_version).toBe(newer);
  } finally {
    db.close();
  }
});

it('does not initialize the archive in an existing database without an archive schema', () => {
  const file = path.join(tmpDir(), 'archive.sqlite');
  const db = new DatabaseSync(file);
  try {
    db.exec('CREATE TABLE other_app (value TEXT)');
    expect(() => new ArchiveStore(file)).toThrow('existing database has no archive schema');
    expect(db.prepare('SELECT name FROM sqlite_schema').all().map(({ name }) => name)).toEqual(['other_app']);
  } finally {
    db.close();
  }
});

describe.each([1, 2, 3, 4])('migrating archive schema v%i to the current version', (sourceVersion) => {
  it('adds segments and sharpness schema while preserving existing clips', () => {
    const file = path.join(tmpDir(), 'archive.sqlite');
    const legacy = new DatabaseSync(file);
    try {
      legacy.exec(`
        CREATE TABLE archive_revision (revision INTEGER NOT NULL) STRICT;
        INSERT INTO archive_revision VALUES (1);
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
          overview_json TEXT NOT NULL
        ) STRICT;
        CREATE INDEX clips_bbox ON clips (min_lat, max_lat, min_lon, max_lon);
        CREATE TABLE clip_samples (
          clip_key TEXT NOT NULL REFERENCES clips (clip_key) ON DELETE CASCADE,
          segment INTEGER NOT NULL,
          sample_index INTEGER NOT NULL,
          t_sec REAL NOT NULL,
          lat REAL NOT NULL,
          lon REAL NOT NULL,
          PRIMARY KEY (clip_key, segment, sample_index)
        ) STRICT;
      `);
      if (sourceVersion >= 2) {
        legacy.exec(`
          CREATE TABLE clip_flights (
            clip_key TEXT PRIMARY KEY REFERENCES clips (clip_key) ON DELETE CASCADE,
            flight_id TEXT NOT NULL,
            flight_order INTEGER NOT NULL,
            split_from_key TEXT REFERENCES clips (clip_key) ON DELETE SET NULL
          ) STRICT;
        `);
      }
      if (sourceVersion >= 3) {
        legacy.exec(`
          CREATE TABLE clip_gaze (
            clip_key TEXT PRIMARY KEY REFERENCES clips (clip_key) ON DELETE CASCADE,
            min_lat REAL,
            max_lat REAL,
            min_lon REAL,
            max_lon REAL,
            samples_json TEXT NOT NULL
          ) STRICT;
        `);
      }
      if (sourceVersion >= 4) {
        legacy.exec(`
          ALTER TABLE clips ADD COLUMN segments_indexed INTEGER NOT NULL DEFAULT 0;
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
          CREATE INDEX segments_type_smoothness ON segments (segment_type, smoothness DESC);
        `);
      }
      const okRecord = JSON.stringify({
        path: 'ok.mp4', size: 1, mtimeMs: 1, status: 'ok', video: null,
        cameraCreationTime: null, telemetry: { source: 'srt', method: 'srt-cues', fixCount: 1, noLock: 0, trackDistanceM: 0 },
        bbox: null, track: [], error: null,
      });
      const noTelRecord = JSON.stringify({
        path: 'notel.mp4', size: 1, mtimeMs: 1, status: 'no-telemetry', video: null,
        cameraCreationTime: null, telemetry: null, bbox: null, track: [], error: null,
      });
      if (sourceVersion >= 4) {
        legacy.prepare('INSERT INTO clips VALUES (?, ?, 1, 1, NULL, NULL, 1, NULL, NULL, NULL, NULL, ?, ?, 1)').run('ok.mp4', 'online', okRecord, '[]');
        legacy.prepare('INSERT INTO clips VALUES (?, ?, 1, 1, NULL, NULL, 1, NULL, NULL, NULL, NULL, ?, ?, 0)').run('notel.mp4', 'online', noTelRecord, '[]');
      } else {
        legacy.prepare('INSERT INTO clips VALUES (?, ?, 1, 1, NULL, NULL, 1, NULL, NULL, NULL, NULL, ?, ?)').run('ok.mp4', 'online', okRecord, '[]');
        legacy.prepare('INSERT INTO clips VALUES (?, ?, 1, 1, NULL, NULL, 1, NULL, NULL, NULL, NULL, ?, ?)').run('notel.mp4', 'online', noTelRecord, '[]');
      }
      legacy.exec(`PRAGMA user_version = ${sourceVersion}`);
    } finally {
      legacy.close();
    }

    const store = new ArchiveStore(file);
    try {
      const snap = store.snapshot();
      expect(snap.clips.map(({ key, segmentsPending }) => [key, segmentsPending])).toEqual([
        ['notel.mp4', false],
        ['ok.mp4', sourceVersion < 4],
      ]);
      expect(store.listSegments()).toEqual([]);
      expect(store.latestSharpnessRun('ok.mp4')).toBeNull();
    } finally {
      store.close();
    }

    const check = new DatabaseSync(file);
    try {
      expect(check.prepare('PRAGMA user_version').get()?.user_version).toBe(ARCHIVE_SCHEMA_VERSION);
      expect(check.prepare("SELECT name FROM sqlite_schema WHERE name = 'segments'").get()).toEqual({ name: 'segments' });
      expect(check.prepare("SELECT name FROM sqlite_schema WHERE name = 'segments_type_smoothness'").get()).toEqual({
        name: 'segments_type_smoothness',
      });
      expect(check.prepare("SELECT name FROM sqlite_schema WHERE name = 'sharpness_runs'").get()).toEqual({
        name: 'sharpness_runs',
      });
      expect(check.prepare("SELECT name FROM sqlite_schema WHERE name = 'sharpness_samples'").get()).toEqual({
        name: 'sharpness_samples',
      });
    } finally {
      check.close();
    }
  });
});

describe('ArchiveStore clip tags', () => {
  function sampleClip(file: string, size = 100) {
    return {
      key: archiveClipKey(file),
      availability: 'online' as const,
      fingerprint: { size, mtimeMs: 1000, srtSize: null, srtMtimeMs: null, schemaVersion: 1 },
      record: {
        path: file, size, mtimeMs: 1000, status: 'no-telemetry' as const, video: null,
        cameraCreationTime: null, telemetry: null, bbox: null, track: [], error: null,
      },
      overview: [],
      samples: [],
    };
  }

  it('upgrades a populated schema 5 without changing existing tables or revision', () => {
    const base = tmpDir();
    const dbPath = path.join(base, 'archive.sqlite');
    const clip = sampleClip(path.join(base, 'DJI_0001.MP4'));
    const initial = new ArchiveStore(dbPath);
    initial.commit(0, [clip], [], [], []);
    const run = initial.saveSharpnessRun({
      clipKey: clip.key, fingerprintKey: 'fixture', method: 'fixture', version: '1', settingsJson: '{}',
      samples: [{ frameIndex: 0, tSec: 0, sharpnessScore: 10, edgeCoverage: 0.1 }],
    });
    initial.close();

    using legacy = new DatabaseSync(dbPath);
    legacy.exec('DROP TABLE clip_tags; ALTER TABLE archive_revision DROP COLUMN index_revision; PRAGMA user_version = 5');
    const originalSchema = legacy.prepare(
      "SELECT name, sql FROM sqlite_schema WHERE tbl_name NOT IN ('archive_revision', 'clip_gaze') ORDER BY name",
    ).all();

    const migrated = new ArchiveStore(dbPath);
    try {
      expect(legacy.prepare('PRAGMA user_version').get()?.user_version).toBe(ARCHIVE_SCHEMA_VERSION);
      expect(legacy.prepare("SELECT name, sql FROM sqlite_schema WHERE tbl_name NOT IN ('archive_revision', 'clip_tags', 'clip_gaze') ORDER BY name")
        .all()).toEqual(originalSchema);
      expect(legacy.prepare("SELECT name FROM sqlite_schema WHERE name = 'clip_tags_by_tag'").get())
        .toEqual({ name: 'clip_tags_by_tag' });
      expect(migrated.snapshot()).toMatchObject({ revision: 1, clips: [{ key: clip.key, record: clip.record }] });
      expect(migrated.getSharpnessRun(run.runId)).toEqual(run);
      expect(migrated.readSharpnessSamples(run.runId)).toHaveLength(1);
      expect(migrated.updateClipTags(clip.key, 'add', ['Castle'])).toEqual(['Castle']);
    } finally {
      migrated.close();
    }
  });

  it('trims and edits tags case-insensitively for the same filename and size and bumps revisions on changes', () => {
    const base = tmpDir();
    const original = sampleClip(path.join(base, 'first', 'DJI_0001.MP4'));
    const otherLocation = sampleClip(path.join(base, 'second', 'DJI_0001.MP4'));
    const otherSize = sampleClip(path.join(base, 'third', 'DJI_0001.MP4'), 101);
    const store = new ArchiveStore(path.join(base, 'archive.sqlite'));
    try {
      store.commit(0, [original, otherLocation, otherSize], [], [], []);
      expect(store.updateClipTags(original.key, 'add', ['  Castle  ', 'castle', 'Golden hour'])).toEqual([
        'Castle', 'Golden hour',
      ]);
      expect(store.currentRevision()).toBe(2);
      expect(store.getClipByKey(otherLocation.key)?.tags).toEqual(['Castle', 'Golden hour']);
      expect(store.getClipByKey(otherSize.key)?.tags).toEqual([]);
      expect(store.updateClipTags(original.key, 'add', ['CASTLE'])).toEqual(['Castle', 'Golden hour']);
      expect(store.updateClipTags(original.key, 'remove', ['missing'])).toEqual(['Castle', 'Golden hour']);
      expect(store.currentRevision()).toBe(2);
      expect(() => store.updateClipTags(original.key, 'add', ['not stored', '   '])).toThrow('expected a nonempty tag');
      expect(() => store.updateClipTags(path.join(base, 'missing.MP4'), 'add', ['test'])).toThrow('clip is not indexed');
      expect(store.listTags()).toEqual(['Castle', 'Golden hour']);
      expect(store.updateClipTags(otherLocation.key, 'remove', ['  cAsTlE  '])).toEqual(['Golden hour']);
      expect(store.currentRevision()).toBe(3);
      expect(store.getClipByKey(original.key)?.tags).toEqual(['Golden hour']);
    } finally {
      store.close();
    }
  });

  it('commits a scan after a concurrent tag edit, but rejects a concurrent index change', () => {
    const base = tmpDir();
    const dbPath = path.join(base, 'archive.sqlite');
    const existing = sampleClip(path.join(base, 'existing.mp4'));
    const discovered = sampleClip(path.join(base, 'discovered.mp4'));
    const store = new ArchiveStore(dbPath);
    const other = new ArchiveStore(dbPath);
    try {
      store.commit(0, [existing], [], [], []);
      const { revision } = store.snapshot();
      other.updateClipTags(existing.key, 'add', ['Castle']);
      expect(store.currentRevision()).toBe(2);

      store.commit(revision, [discovered], [], [], []);
      expect(store.currentRevision()).toBe(3);
      expect(store.getClipByKey(existing.key)?.tags).toEqual(['Castle']);
      expect(store.getClipByKey(discovered.key)).not.toBeNull();
      expect(() => other.commit(revision, [], [], [existing.key], [])).toThrow('archive index changed during scan');
    } finally {
      other.close();
      store.close();
    }
  });

  it('preserves tagged recordings and their revision when migrating schema 6', () => {
    const base = tmpDir();
    const dbPath = path.join(base, 'archive.sqlite');
    const clip = sampleClip(path.join(base, 'existing.mp4'));
    const initial = new ArchiveStore(dbPath);
    initial.commit(0, [clip], [], [], []);
    initial.updateClipTags(clip.key, 'add', ['Castle']);
    initial.close();

    using legacy = new DatabaseSync(dbPath);
    legacy.exec('ALTER TABLE archive_revision DROP COLUMN index_revision; PRAGMA user_version = 6');
    const migrated = new ArchiveStore(dbPath);
    try {
      expect(migrated.currentIndexRevision()).toBe(2);
      expect(migrated.currentRevision()).toBe(2);
      expect(migrated.getClipByKey(clip.key)?.tags).toEqual(['Castle']);
    } finally {
      migrated.close();
    }
  });

  it('clears cached gaze footprints when migrating schema 7 so DVTM clips backfill with compass yaw', () => {
    const base = tmpDir();
    const dbPath = path.join(base, 'archive.sqlite');
    const dvtmClip = {
      ...sampleClip(path.join(base, 'dvtm.mp4')),
      record: {
        ...sampleClip(path.join(base, 'dvtm.mp4')).record,
        status: 'ok' as const,
        telemetry: { source: 'cammeta' as const, method: 'dvtm-packets' as const, fixCount: 1, noLock: 0, trackDistanceM: 10 },
      },
      gaze: [{
        tSec: 1,
        target: { lat: 46.601, lon: 14.261 },
        polygon: [
          { lat: 46.6, lon: 14.26 },
          { lat: 46.6, lon: 14.262 },
          { lat: 46.602, lon: 14.262 },
          { lat: 46.602, lon: 14.26 },
        ] as [
          { lat: number; lon: number },
          { lat: number; lon: number },
          { lat: number; lon: number },
          { lat: number; lon: number },
        ],
      }],
    };
    const initial = new ArchiveStore(dbPath);
    initial.commit(0, [dvtmClip], [], [], []);
    initial.updateClipTags(dvtmClip.key, 'add', ['Pier']);
    expect(initial.snapshot().clips[0].gazePending).toBe(false);
    initial.close();

    using legacy = new DatabaseSync(dbPath);
    legacy.exec('PRAGMA user_version = 7');
    const migrated = new ArchiveStore(dbPath);
    try {
      expect(migrated.snapshot().clips[0]).toMatchObject({ key: dvtmClip.key, gazePending: true });
      expect(migrated.getClipByKey(dvtmClip.key)?.tags).toEqual(['Pier']);
    } finally {
      migrated.close();
    }
  });

  it('preserves cached gaze polygons for offline records when migrating schema 8 while marking them pending camera backfill', () => {
    const base = tmpDir();
    const dbPath = path.join(base, 'archive.sqlite');
    const polygon = [
      { lat: 46.6, lon: 14.26 },
      { lat: 46.6, lon: 14.262 },
      { lat: 46.602, lon: 14.262 },
      { lat: 46.602, lon: 14.26 },
    ];
    const offlineDvtm = {
      ...sampleClip(path.join(base, 'offline-dvtm.mp4')),
      availability: 'offline' as const,
      record: {
        ...sampleClip(path.join(base, 'offline-dvtm.mp4')).record,
        status: 'ok' as const,
        telemetry: { source: 'cammeta' as const, method: 'dvtm-packets' as const, fixCount: 1, noLock: 0, trackDistanceM: 10 },
      },
      gaze: [{ tSec: 1, polygon }],
    };
    const initial = new ArchiveStore(dbPath);
    initial.commit(0, [offlineDvtm], [], [], []);
    initial.close();

    using legacy = new DatabaseSync(dbPath);
    legacy.exec('ALTER TABLE clip_gaze DROP COLUMN camera_indexed; PRAGMA user_version = 8');
    const migrated = new ArchiveStore(dbPath);
    try {
      expect(legacy.prepare('PRAGMA user_version').get()?.user_version).toBe(ARCHIVE_SCHEMA_VERSION);
      expect(migrated.snapshot().clips[0]).toMatchObject({ key: offlineDvtm.key, availability: 'offline', gazePending: true });
      expect(migrated.readClipGaze(offlineDvtm.key)).toEqual([{ tSec: 1, polygon }]);
    } finally {
      migrated.close();
    }
  });

  it('backfills listing columns on an archive without them and keeps them current for writers that omit them', () => {
    const base = tmpDir();
    const dbPath = path.join(base, 'archive.sqlite');
    const sample = sampleClip(path.join(base, 'DJI_0042.MP4'));
    const clip = {
      ...sample,
      record: { ...sample.record, track: [[{ lat: 46.6, lon: 14.26, tSec: 0 }, { lat: 46.61, lon: 14.27, tSec: 1 }]] },
      overview: [[{ lat: 46.6, lon: 14.26, tSec: 0 }]],
    };
    const initial = new ArchiveStore(dbPath);
    initial.commit(0, [clip], [], [], []);
    initial.updateClipTags(clip.key, 'add', ['Castle']);
    const expected = initial.listClipOverviews(undefined, undefined, undefined, ['Castle']);
    initial.close();

    using legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      DROP TRIGGER clips_listing_insert;
      DROP TRIGGER clips_listing_update;
      ALTER TABLE clips DROP COLUMN file_name;
      ALTER TABLE clips DROP COLUMN trackless_record_json;
    `);
    const migrated = new ArchiveStore(dbPath);
    try {
      expect(expected).toHaveLength(1);
      expect(legacy.prepare('PRAGMA user_version').get()?.user_version).toBe(ARCHIVE_SCHEMA_VERSION);
      expect(migrated.listClipOverviews(undefined, undefined, undefined, ['Castle'])).toEqual(expected);
      expect(migrated.listClips(undefined, undefined, undefined, ['Castle'])[0].record).toEqual({ ...clip.record, mediaType: 'video' });

      // Older archive readers register the same function the triggers call.
      legacy.function('clip_basename', (file) => (typeof file === 'string' ? path.basename(file) : null));
      const renamed = { ...clip.record, path: path.join(base, 'DJI_0043.MP4') };
      legacy.prepare('UPDATE clips SET record_json = ? WHERE clip_key = ?').run(JSON.stringify(renamed), clip.key);
      expect(migrated.listClipOverviews(undefined, undefined, undefined, ['Castle'])).toEqual([]);
      expect(migrated.listClipOverviews()[0].record).toEqual({ ...renamed, mediaType: 'video', track: clip.overview });
    } finally {
      migrated.close();
    }
  });

  it('validates writes and filters using trimmed code-point length and rejecting controls anywhere', () => {
    const base = tmpDir();
    const clip = sampleClip(path.join(base, 'clip.mp4'));
    const store = new ArchiveStore(path.join(base, 'archive.sqlite'));
    try {
      store.commit(0, [clip], [], [], []);
      const limit = '🚁'.repeat(64);
      expect(store.updateClipTags(clip.key, 'add', [`  ${limit}  , Castle `])).toEqual(['Castle', limit]);
      expect(store.listClips(undefined, undefined, undefined, [`  ${limit}  , castle `])).toHaveLength(1);
      for (const [tag, message] of [
        [limit + '🚁', 'expected a tag of at most 64 characters'],
        ['Castle\u0085garden', 'expected a tag with only printable characters'],
        ['Castle\t', 'expected a tag with only printable characters'],
        ['Cast\u200Ble', 'expected a tag with only printable characters'],
        ['Castle\u2028garden', 'expected a tag with only printable characters'],
        ['Castle, ', 'expected a nonempty tag'],
        ['Castle,,garden', 'expected a nonempty tag'],
      ]) {
        expect(() => store.updateClipTags(clip.key, 'add', ['not stored', tag])).toThrow(message);
        expect(() => store.listClips(undefined, undefined, undefined, [tag])).toThrow(message);
      }
      expect(store.listTags()).toEqual(['Castle', limit]);
      expect(store.currentRevision()).toBe(2);
    } finally {
      store.close();
    }
  });

  it('uses normalized Unicode case for uniqueness, filters and removal without changing display spelling', () => {
    const base = tmpDir();
    const clip = sampleClip(path.join(base, 'clip.mp4'));
    const other = sampleClip(path.join(base, 'other.mp4'));
    const store = new ArchiveStore(path.join(base, 'archive.sqlite'));
    try {
      store.commit(0, [clip, other], [], [], []);
      const display = ['Straße', 'A\u0308'];
      expect(store.updateClipTags(clip.key, 'add', [...display, 'ä', 'STRAẞE'])).toEqual(display);
      store.updateClipTags(other.key, 'add', ['strAße', 'Ä']);
      expect(store.listTags()).toEqual(display);
      expect(store.listClips(undefined, undefined, undefined, ['Ä', 'STRAẞE'])).toHaveLength(2);
      expect(store.updateClipTags(clip.key, 'remove', ['ä', 'STRaẞE'])).toEqual([]);
    } finally {
      store.close();
    }
  });

  it('matches a Greek uppercase tag whose lowercase form requires recomposition', () => {
    const base = tmpDir();
    const clip = sampleClip(path.join(base, 'clip.mp4'));
    const store = new ArchiveStore(path.join(base, 'archive.sqlite'));
    try {
      store.commit(0, [clip], [], [], []);
      const tag = 'Ταΰγετος';
      const uppercase = 'ΤΑΫ́ΓΕΤΟΣ';
      expect(store.updateClipTags(clip.key, 'add', [tag, uppercase])).toEqual([tag]);
      expect(store.listClips(undefined, undefined, undefined, [uppercase])[0].tags).toEqual([tag]);
      expect(store.updateClipTags(clip.key, 'remove', [uppercase])).toEqual([]);
    } finally {
      store.close();
    }
  });
});

describe('ArchiveStore.removeClipsUnder', () => {
  function sampleClip(filePath: string, key = process.platform === 'win32' ? filePath.toLowerCase() : filePath) {
    return {
      key,
      availability: 'online' as const,
      fingerprint: { size: 100, mtimeMs: 1000, srtSize: null, srtMtimeMs: null, schemaVersion: 1 },
      record: {
        path: filePath,
        size: 100,
        mtimeMs: 1000,
        status: 'ok' as const,
        video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 90, width: 1920, height: 1080, durationSec: 3 },
        cameraCreationTime: '2026-01-01T10:00:00Z',
        telemetry: { source: 'srt' as const, method: 'srt-cues' as const, fixCount: 1, noLock: 0, trackDistanceM: 10 },
        bbox: { minLat: 46.6, maxLat: 46.6, minLon: 14.2, maxLon: 14.2 },
        track: [[{ lat: 46.6, lon: 14.2, tSec: 0 }]],
        error: null,
      },
      overview: [[{ lat: 46.6, lon: 14.2, tSec: 0 }]],
      samples: [{ segment: 0, lat: 46.6, lon: 14.2, tSec: 0 }],
      gaze: [{ tSec: 0, polygon: [{ lat: 46.6, lon: 14.2 }, { lat: 46.61, lon: 14.2 }, { lat: 46.61, lon: 14.21 }] }],
      segments: [{
        type: 'hover' as const,
        startSec: 0,
        endSec: 3,
        durationSec: 3,
        smoothness: 0.9,
        exposureStable: true,
        meanSpeedMps: 0.1,
        meanYawRateDegPerSec: 0.2,
      }],
    };
  }

  it('removes nested clips under the given root, cascades related rows, refreshes flights, and bumps revision', () => {
    const base = tmpDir();
    const rootA = path.join(base, 'flights');
    const rootOther = path.join(base, 'flights-archive');
    const dbFile = path.join(base, 'archive.sqlite');
    const store = new ArchiveStore(dbFile);
    try {
      const clip1 = sampleClip(path.join(rootA, 'day1', 'DJI_0001.MP4'));
      const clip2 = sampleClip(path.join(rootA, 'DJI_0002.MP4'));
      const clipOther = sampleClip(path.join(rootOther, 'DJI_0003.MP4'));
      store.commit(0, [clip1, clip2, clipOther], [], [], []);
      expect(store.snapshot().revision).toBe(1);

      const deleted = store.removeClipsUnder(rootA + path.sep);
      expect(deleted).toBe(2);

      const snap = store.snapshot();
      expect(snap.revision).toBe(2);
      expect(snap.clips.map((c) => c.record.path)).toEqual([clipOther.record.path]);
      expect(store.listClips().map((c) => c.record.path)).toEqual([clipOther.record.path]);
    } finally {
      store.close();
    }

    const raw = new DatabaseSync(dbFile);
    try {
      expect(raw.prepare('SELECT COUNT(*) AS count FROM clip_gaze').get()?.count).toBe(1);
      expect(raw.prepare('SELECT COUNT(*) AS count FROM clip_flights').get()?.count).toBe(1);
      expect(raw.prepare('SELECT COUNT(*) AS count FROM clip_samples').get()?.count).toBe(1);
      expect(raw.prepare('SELECT COUNT(*) AS count FROM segments').get()?.count).toBe(1);
    } finally {
      raw.close();
    }
  });

  it('returns 0 and leaves revision unchanged when no clips match', () => {
    const base = tmpDir();
    const dbFile = path.join(base, 'archive.sqlite');
    const store = new ArchiveStore(dbFile);
    try {
      const clip = sampleClip(path.join(base, 'kept', 'DJI_0001.MP4'));
      store.commit(0, [clip], [], [], []);
      expect(store.removeClipsUnder(path.join(base, 'empty'))).toBe(0);
      expect(store.snapshot().revision).toBe(1);
      expect(store.snapshot().clips).toHaveLength(1);
    } finally {
      store.close();
    }
  });

  if (process.platform === 'win32') {
    it('matches paths case-insensitively on win32', () => {
      const base = tmpDir();
      const dbFile = path.join(base, 'archive.sqlite');
      const store = new ArchiveStore(dbFile);
      try {
        const root = path.join(base, 'Flights');
        const clip = sampleClip(path.join(base, 'flights', 'DJI_0001.MP4'));
        store.commit(0, [clip], [], [], []);
        expect(store.removeClipsUnder(root.toUpperCase())).toBe(1);
        expect(store.snapshot().clips).toHaveLength(0);
      } finally {
        store.close();
      }
    });
  }
});

describe('ArchiveStore narrow lookups', () => {
  function sampleClip(filePath: string, availability: 'online' | 'offline' = 'online', video = true) {
    return {
      key: filePath,
      availability,
      fingerprint: { size: 100, mtimeMs: 1000, srtSize: null, srtMtimeMs: null, schemaVersion: 1 },
      record: {
        path: filePath,
        size: 100,
        mtimeMs: 1000,
        status: 'ok' as const,
        video: video
          ? { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 90, width: 1920, height: 1080, durationSec: 3 }
          : null,
        cameraCreationTime: null,
        telemetry: null,
        bbox: null,
        track: [[{ lat: 46.6, lon: 14.2, tSec: 0 }]],
        error: null,
      },
      overview: [],
      samples: [],
    };
  }

  it('matches the snapshot revision, availability, paths, and videos without decoding records', () => {
    const base = tmpDir();
    const store = new ArchiveStore(path.join(base, 'archive.sqlite'));
    try {
      expect(store.currentRevision()).toBe(0);
      expect(store.availabilityOf(path.join(base, 'a.mp4'))).toBeNull();
      expect(store.indexedPaths()).toEqual([]);
      expect(store.indexedVideos()).toEqual([]);

      const online = sampleClip(path.join(base, 'b.mp4'));
      const offline = sampleClip(path.join(base, 'a.mp4'), 'offline', false);
      store.commit(0, [online, offline], [], [], []);

      const snap = store.snapshot();
      expect(store.currentRevision()).toBe(snap.revision);
      for (const clip of snap.clips) expect(store.availabilityOf(clip.key)).toBe(clip.availability);
      expect(store.availabilityOf(path.join(base, 'missing.mp4'))).toBeNull();
      expect(store.indexedPaths()).toEqual(snap.clips.map((clip) => clip.record.path));
      expect(store.indexedVideos()).toEqual(snap.clips.map(({ record }) => ({ path: record.path, video: record.video })));
    } finally {
      store.close();
    }
  });
});

describe('ArchiveStore.readNearCandidates', () => {
  function trackClip(filePath: string, samples: { segment: number; tSec: number; lat: number; lon: number }[]) {
    return {
      key: filePath,
      availability: 'online' as const,
      fingerprint: { size: 100, mtimeMs: 1000, srtSize: null, srtMtimeMs: null, schemaVersion: 1 },
      record: {
        path: filePath, size: 100, mtimeMs: 1000, status: 'ok' as const, video: null, cameraCreationTime: null,
        telemetry: null, bbox: { minLat: 1, maxLat: 2, minLon: 1, maxLon: 2 }, track: [], error: null,
      },
      overview: [],
      samples,
    };
  }

  it('returns each candidate with its own samples in segment and sample order', () => {
    const base = tmpDir();
    const store = new ArchiveStore(path.join(base, 'archive.sqlite'));
    try {
      const clips = [
        trackClip(path.join(base, 'b.mp4'), [
          { segment: 1, tSec: 5, lat: 1.5, lon: 1.5 },
          { segment: 0, tSec: 0, lat: 1.1, lon: 1.1 },
          { segment: 0, tSec: 1, lat: 1.2, lon: 1.2 },
        ]),
        trackClip(path.join(base, 'a.mp4'), []),
        trackClip(path.join(base, 'c.mp4'), [{ segment: 0, tSec: 0, lat: 1.9, lon: 1.9 }]),
      ];
      store.commit(0, clips, [], [], []);

      const { tracks } = store.readNearCandidates({ minLat: 0, maxLat: 3, minLon: 0, maxLon: 3 });
      expect(tracks.map(({ clip, samples }) => [clip.key, samples])).toEqual([
        [clips[1].key, []],
        [clips[0].key, [
          { segment: 0, tSec: 0, lat: 1.1, lon: 1.1 },
          { segment: 0, tSec: 1, lat: 1.2, lon: 1.2 },
          { segment: 1, tSec: 5, lat: 1.5, lon: 1.5 },
        ]],
        [clips[2].key, [{ segment: 0, tSec: 0, lat: 1.9, lon: 1.9 }]],
      ]);
    } finally {
      store.close();
    }
  });
});

describe('ArchiveStore.listClipOverviews', () => {
  it('returns decimated overview tracks instead of full record.track and honors filters', () => {
    const base = tmpDir();
    const dbFile = path.join(base, 'archive.sqlite');
    const store = new ArchiveStore(dbFile);
    try {
      const fullTrack = Array.from({ length: 120 }, (_, i) => ({
        lat: 46.6 + i * 0.0001,
        lon: 14.2 + i * 0.0001,
        tSec: i,
      }));
      const overviewTrack = [
        [fullTrack[0], fullTrack[60], fullTrack[119]],
      ];
      const clipA = {
        key: 'a.mp4',
        availability: 'online' as const,
        fingerprint: { size: 100, mtimeMs: 1000, srtSize: null, srtMtimeMs: null, schemaVersion: 1 },
        record: {
          path: 'a.mp4',
          size: 100,
          mtimeMs: 1000,
          status: 'ok' as const,
          video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 3600, width: 1920, height: 1080, durationSec: 120 },
          cameraCreationTime: '2026-01-01T10:00:00Z',
          telemetry: { source: 'srt' as const, method: 'srt-cues' as const, fixCount: 120, noLock: 0, trackDistanceM: 420 },
          bbox: { minLat: 46.6, maxLat: 46.612, minLon: 14.2, maxLon: 14.212 },
          track: [fullTrack],
          error: null,
        },
        overview: overviewTrack,
        samples: [{ segment: 0, lat: 46.6, lon: 14.2, tSec: 0 }],
        segments: [{
          type: 'smooth-glide' as const,
          startSec: 0,
          endSec: 10,
          durationSec: 10,
          smoothness: 0.9,
          exposureStable: true,
          meanSpeedMps: 4,
          meanYawRateDegPerSec: 0.2,
        }],
      };
      const clipB = {
        ...clipA,
        key: 'b.mp4',
        availability: 'offline' as const,
        record: {
          ...clipA.record,
          path: 'b.mp4',
          bbox: { minLat: 10, maxLat: 10.01, minLon: 10, maxLon: 10.01 },
          track: [[{ lat: 10, lon: 10, tSec: 0 }]],
        },
        overview: [[{ lat: 10, lon: 10, tSec: 0 }]],
        samples: [{ segment: 0, lat: 10, lon: 10, tSec: 0 }],
        segments: undefined,
      };
      store.commit(0, [clipA, clipB], [], [], []);

      const full = store.listClips();
      expect(full[0].record.track[0]).toHaveLength(120);

      const overviews = store.listClipOverviews();
      expect(overviews).toHaveLength(2);
      expect(overviews[0].record.track).toEqual(overviewTrack);
      expect(overviews[0].record.telemetry).toEqual(clipA.record.telemetry);
      expect(overviews[0].flight.flightId).toBe(full[0].flight.flightId);

      expect(
        store.listClipOverviews(
          { minLat: 46.5, maxLat: 46.7, minLon: 14.1, maxLon: 14.3 },
          'online',
          { segmentType: 'smooth-glide', minSmoothness: 0.8 },
        ).map((c) => c.key),
      ).toEqual(['a.mp4']);
    } finally {
      store.close();
    }
  });
});

describe('ArchiveStore.pruneOffline', () => {
  function offlineOrOnlineClip(
    filePath: string,
    availability: 'online' | 'offline',
    cameraCreationTime = '2026-01-01T10:00:00Z',
    size = 100,
  ) {
    const key = process.platform === 'win32' ? filePath.toLowerCase() : filePath;
    return {
      key,
      availability,
      fingerprint: { size, mtimeMs: 1000, srtSize: null, srtMtimeMs: null, schemaVersion: 1 },
      record: {
        path: filePath,
        size,
        mtimeMs: 1000,
        status: 'ok' as const,
        video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 90, width: 1920, height: 1080, durationSec: 3 },
        cameraCreationTime,
        telemetry: { source: 'srt' as const, method: 'srt-cues' as const, fixCount: 1, noLock: 0, trackDistanceM: 10 },
        bbox: { minLat: 46.6, maxLat: 46.6, minLon: 14.2, maxLon: 14.2 },
        track: [[{ lat: 46.6, lon: 14.2, tSec: 0 }]],
        error: null,
      },
      overview: [[{ lat: 46.6, lon: 14.2, tSec: 0 }, { lat: 46.6, lon: 14.2, tSec: 3 }]],
      samples: [
        { segment: 0, lat: 46.6, lon: 14.2, tSec: 0 },
        { segment: 0, lat: 46.6, lon: 14.2, tSec: 3 },
      ],
      gaze: [{ tSec: 0, polygon: [{ lat: 46.6, lon: 14.2 }, { lat: 46.61, lon: 14.2 }, { lat: 46.61, lon: 14.21 }] }],
      segments: [{
        type: 'hover' as const,
        startSec: 0,
        endSec: 3,
        durationSec: 3,
        smoothness: 0.9,
        exposureStable: true,
        meanSpeedMps: 0.1,
        meanYawRateDegPerSec: 0.2,
      }],
    };
  }

  it('deletes offline clips, cascades related rows, refreshes flights, and bumps revision', () => {
    const base = tmpDir();
    const dbFile = path.join(base, 'archive.sqlite');
    const store = new ArchiveStore(dbFile);
    try {
      const offlineA = offlineOrOnlineClip(path.join(base, 'DJI_0001.MP4'), 'offline', '2026-01-01T10:00:00Z', 4_000_000_000);
      const onlineB = offlineOrOnlineClip(path.join(base, 'DJI_0002.MP4'), 'online', '2026-01-01T10:00:03Z', 200);
      const offlineC = offlineOrOnlineClip(path.join(base, 'DJI_0003.MP4'), 'offline', '2026-01-01T12:00:00Z', 100);
      store.commit(0, [offlineA, onlineB, offlineC], [], [], []);
      expect(store.snapshot().revision).toBe(1);
      expect(store.listClips().find((c) => c.key === onlineB.key)?.flight.splitFromKey).toBe(offlineA.key);

      expect(store.pruneOffline()).toBe(2);

      const snap = store.snapshot();
      expect(snap.revision).toBe(2);
      expect(snap.clips.map((c) => c.key)).toEqual([onlineB.key]);
      const remaining = store.listClips();
      expect(remaining).toHaveLength(1);
      expect(remaining[0]?.flight.splitFromKey).toBeNull();
      expect(store.pruneOffline()).toBe(0);
      expect(store.snapshot().revision).toBe(2);
    } finally {
      store.close();
    }

    const raw = new DatabaseSync(dbFile);
    try {
      expect(raw.prepare('SELECT COUNT(*) AS count FROM clip_gaze').get()?.count).toBe(1);
      expect(raw.prepare('SELECT COUNT(*) AS count FROM clip_flights').get()?.count).toBe(1);
      expect(raw.prepare('SELECT COUNT(*) AS count FROM clip_samples').get()?.count).toBe(2);
      expect(raw.prepare('SELECT COUNT(*) AS count FROM segments').get()?.count).toBe(1);
    } finally {
      raw.close();
    }
  });
});

describe('ArchiveStore sharpness runs and samples', () => {
  function indexedClip(filePath: string) {
    const key = process.platform === 'win32' ? filePath.toLowerCase() : filePath;
    return {
      key,
      availability: 'online' as const,
      fingerprint: { size: 500, mtimeMs: 2000, srtSize: null, srtMtimeMs: null, schemaVersion: 1 },
      record: {
        path: filePath,
        size: 500,
        mtimeMs: 2000,
        status: 'no-telemetry' as const,
        video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 90, width: 1920, height: 1080, durationSec: 3 },
        cameraCreationTime: null,
        telemetry: null,
        bbox: null,
        track: [],
        error: null,
      },
      overview: [],
      samples: [],
    };
  }

  it('saves runs atomically, supports time-range/paged reads, rolls back failed writes, and cascades on clip delete', () => {
    const base = tmpDir();
    const dbFile = path.join(base, 'archive.sqlite');
    const store = new ArchiveStore(dbFile);
    try {
      const clip = indexedClip(path.join(base, 'DJI_0001.MP4'));
      store.commit(0, [clip], [], [], []);
      expect(store.getClipByKey(clip.key)?.record.path).toBe(clip.record.path);

      const sampledSettings = JSON.stringify({
        mode: 'sampled',
        stride: 30,
        analysisWidth: 640,
        minEdgeCoverage: 0.002,
      });
      const everySettings = JSON.stringify({
        mode: 'every-frame',
        stride: 1,
        analysisWidth: 640,
        minEdgeCoverage: 0.002,
      });

      const run1 = store.saveSharpnessRun({
        clipKey: clip.key,
        fingerprintKey: '{"size":500,"mtimeMs":2000}',
        method: 'ffmpeg-blurdetect',
        version: '1',
        settingsJson: sampledSettings,
        analyzedAtMs: 1000,
        samples: [
          { frameIndex: 0, tSec: 0, sharpnessScore: 45.2, edgeCoverage: 0.01 },
          { frameIndex: 30, tSec: 1, sharpnessScore: null, edgeCoverage: 0.0005 },
          { frameIndex: 60, tSec: 2, sharpnessScore: 52.1, edgeCoverage: 0.02 },
        ],
      });
      const run2 = store.saveSharpnessRun({
        clipKey: clip.key,
        fingerprintKey: '{"size":500,"mtimeMs":2000}',
        method: 'ffmpeg-blurdetect',
        version: '1',
        settingsJson: everySettings,
        analyzedAtMs: 2000,
        samples: [
          { frameIndex: 0, tSec: 0, sharpnessScore: 45.2, edgeCoverage: 0.01 },
          { frameIndex: 1, tSec: 0.033, sharpnessScore: 44.8, edgeCoverage: 0.01 },
        ],
      });

      expect(store.findSharpnessRun({
        clipKey: clip.key,
        fingerprintKey: '{"size":500,"mtimeMs":2000}',
        method: 'ffmpeg-blurdetect',
        version: '1',
        settingsJson: sampledSettings,
      })).toEqual(run1);
      expect(store.latestSharpnessRun(clip.key)).toEqual(run2);
      expect(store.latestSharpnessRun(clip.key, { mode: 'sampled' })).toEqual(run1);
      expect(store.latestSharpnessRun(clip.key, { fingerprintKey: '{"size":999,"mtimeMs":2000}' })).toBeNull();
      expect(store.countSharpnessSamples(run1.runId, { startSec: 0.5, endSec: 2 })).toBe(2);
      expect(store.readSharpnessSamples(run1.runId, { startSec: 0.5, endSec: 2, limit: 1, offset: 1 })).toEqual([
        { frameIndex: 60, tSec: 2, sharpnessScore: 52.1, edgeCoverage: 0.02 },
      ]);

      // Rejects and rolls back when expectedFingerprint does not match the indexed clip.
      expect(() =>
        store.saveSharpnessRun({
          clipKey: clip.key,
          fingerprintKey: '{"size":501,"mtimeMs":2000}',
          expectedFingerprint: { size: 501, mtimeMs: 2000 },
          method: 'ffmpeg-blurdetect',
          version: '1',
          settingsJson: sampledSettings,
          analyzedAtMs: 2500,
          samples: [{ frameIndex: 0, tSec: 0, sharpnessScore: 50, edgeCoverage: 0.02 }],
        }),
      ).toThrow('clip fingerprint changed during sharpness analysis');
      expect(store.latestSharpnessRun(clip.key)).toEqual(run2);

      // Duplicate frame_index fails PK constraint midway and must roll back the entire run atomically.
      expect(() =>
        store.saveSharpnessRun({
          clipKey: clip.key,
          fingerprintKey: '{"size":500,"mtimeMs":2001}',
          method: 'ffmpeg-blurdetect',
          version: '1',
          settingsJson: sampledSettings,
          analyzedAtMs: 3000,
          samples: [
            { frameIndex: 0, tSec: 0, sharpnessScore: 50, edgeCoverage: 0.02 },
            { frameIndex: 0, tSec: 0, sharpnessScore: 51, edgeCoverage: 0.02 },
          ],
        }),
      ).toThrow();
      expect(store.latestSharpnessRun(clip.key)).toEqual(run2);

      // Deleting the clip cascades to sharpness_runs and sharpness_samples.
      store.commit(1, [], [], [], [clip.key]);
      expect(store.latestSharpnessRun(clip.key)).toBeNull();
      expect(store.readSharpnessSamples(run1.runId)).toEqual([]);
    } finally {
      store.close();
    }

    const raw = new DatabaseSync(dbFile);
    try {
      expect(raw.prepare('SELECT COUNT(*) AS count FROM sharpness_runs').get()?.count).toBe(0);
      expect(raw.prepare('SELECT COUNT(*) AS count FROM sharpness_samples').get()?.count).toBe(0);
    } finally {
      raw.close();
    }
  });

  it('replaces a run with the same natural key and returns the stored record', () => {
    const base = tmpDir();
    const store = new ArchiveStore(path.join(base, 'archive.sqlite'));
    try {
      const clip = indexedClip(path.join(base, 'DJI_0001.MP4'));
      store.commit(0, [clip], [], [], []);
      const key = {
        clipKey: clip.key,
        fingerprintKey: '{"size":500,"mtimeMs":2000}',
        method: 'ffmpeg-blurdetect',
        version: '1',
        settingsJson: JSON.stringify({ mode: 'sampled', stride: 30 }),
      };

      store.saveSharpnessRun({
        ...key,
        analyzedAtMs: 1000,
        samples: [{ frameIndex: 0, tSec: 0, sharpnessScore: 40, edgeCoverage: 0.01 }],
      });
      const second = store.saveSharpnessRun({
        ...key,
        analyzedAtMs: 2000,
        samples: [
          { frameIndex: 0, tSec: 0, sharpnessScore: 41, edgeCoverage: 0.01 },
          { frameIndex: 30, tSec: 1, sharpnessScore: 42, edgeCoverage: 0.02 },
        ],
      });

      expect(second).toEqual({ ...key, runId: second.runId, sampleCount: 2, analyzedAtMs: 2000 });
      expect(store.getSharpnessRun(second.runId)).toEqual(second);
      expect(store.findSharpnessRun(key)).toEqual(second);
      expect(store.latestSharpnessRun(clip.key)).toEqual(second);
      expect(store.readSharpnessSamples(second.runId).map((sample) => sample.sharpnessScore)).toEqual([41, 42]);
    } finally {
      store.close();
    }
  });
});

describe('ArchiveStore flight refresh', () => {
  function flightClip(filePath: string, cameraCreationTime: string, size = 100, availability: 'online' | 'offline' = 'online') {
    const fix = { lat: 46.6, lon: 14.2 };
    return {
      key: archiveClipKey(filePath),
      availability,
      fingerprint: { size, mtimeMs: 1000, srtSize: null, srtMtimeMs: null, schemaVersion: 1 },
      record: {
        path: filePath, size, mtimeMs: 1000, status: 'ok' as const,
        video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 90, width: 1920, height: 1080, durationSec: 3 },
        cameraCreationTime,
        telemetry: null, bbox: null, track: [], error: null,
      },
      overview: [],
      samples: [{ segment: 0, ...fix, tSec: 0 }, { segment: 0, ...fix, tSec: 3 }],
    };
  }

  // DJI_0001 (≈4 GB) and DJI_0002 starting when it ends form one split recording.
  function splitPair(directory: string, start = '2026-01-01T10:00:00Z', next = '2026-01-01T10:00:03Z') {
    return [
      flightClip(path.join(directory, 'DJI_0001.MP4'), start, 4_000_000_000),
      flightClip(path.join(directory, 'DJI_0002.MP4'), next),
    ];
  }

  function flightRows(file: string) {
    const raw = new DatabaseSync(file);
    try {
      return raw.prepare('SELECT * FROM clip_flights ORDER BY clip_key').all();
    } finally {
      raw.close();
    }
  }

  it('regroups only the directories of changed clips', () => {
    const base = tmpDir();
    const file = path.join(base, 'archive.sqlite');
    const changed = splitPair(path.join(base, 'flights'));
    const untouched = [
      ...splitPair(path.join(base, 'flights-archive')),
      ...splitPair(path.join(base, 'flights', 'day1')),
      ...splitPair(path.join(base, 'other')),
    ];
    const store = new ArchiveStore(file);
    const raw = new DatabaseSync(file);
    try {
      store.commit(0, [...changed, ...untouched], [], [], []);
      raw.exec("UPDATE clip_flights SET flight_id = 'stale'");

      store.commit(1, [flightClip(changed[1].record.path, '2026-01-01T12:00:00Z')], [], [], []);

      const flights = new Map(store.listClips().map((clip) => [clip.key, clip.flight]));
      expect(flights.get(changed[0].key)).toMatchObject({ order: 0, splitFromKey: null });
      expect(flights.get(changed[1].key)).toMatchObject({ order: 0, splitFromKey: null });
      expect(flights.get(changed[0].key)?.flightId).not.toBe('stale');
      expect(flights.get(changed[1].key)?.flightId).not.toBe(flights.get(changed[0].key)?.flightId);
      for (const { key } of untouched) expect(flights.get(key)?.flightId).toBe('stale');
    } finally {
      raw.close();
      store.close();
    }
  });

  it('regroups clips whose keys have no directory', () => {
    const file = path.join(tmpDir(), 'archive.sqlite');
    const [first, second] = splitPair('');
    const store = new ArchiveStore(file);
    try {
      store.commit(0, [first, second], [], [], []);
      expect(store.listClips()[1].flight.splitFromKey).toBe(first.key);
      store.commit(1, [flightClip(second.record.path, '2026-01-01T12:00:00Z')], [], [], []);
      expect(store.listClips()[1].flight.splitFromKey).toBeNull();
      store.commit(2, [second], [], [], []);
      expect(store.listClips()[1].flight.splitFromKey).toBe(first.key);
    } finally {
      store.close();
    }
  });

  it('regroups a ./-prefixed clip with a bare-named clip from the same directory', () => {
    const file = path.join(tmpDir(), 'archive.sqlite');
    const [first, second] = splitPair('');
    const relative = flightClip(`.${path.sep}${second.record.path}`, second.record.cameraCreationTime);
    const store = new ArchiveStore(file);
    try {
      store.commit(0, [first], [], [], []);
      store.commit(1, [relative], [], [], []);
      expect(store.listClips().find((clip) => clip.key === relative.key)?.flight.splitFromKey).toBe(first.key);
    } finally {
      store.close();
    }
  });

  it('matches a full regroup after incremental commits, removals, and pruning', () => {
    const base = tmpDir();
    const [a1, a2] = splitPair(path.join(base, 'a'));
    const [b1, b2] = splitPair(path.join(base, 'b'));
    const [c1, c2] = splitPair(path.join(base, 'c'));
    const [d1, d2] = splitPair(path.join(base, 'd', 'nested'));
    const b0 = flightClip(path.join(base, 'b', 'DJI_0000.MP4'), '2026-01-01T09:59:57Z', 4_000_000_000);
    const offline = flightClip(path.join(base, 'a', 'DJI_0003.MP4'), '2026-01-01T10:00:06Z', 100, 'offline');

    const incremental = path.join(base, 'incremental.sqlite');
    const store = new ArchiveStore(incremental);
    try {
      store.commit(0, [a1, a2, offline], [], [], []);
      store.commit(1, [b1, b2, c1, c2, d1, d2], [], [], []);
      store.commit(2, [b0, { ...b1, fingerprint: { ...b1.fingerprint, size: 4_000_000_000 } }], [], [], [c2.key]);
      store.removeClipsUnder(path.join(base, 'd') + path.sep);
      store.pruneOffline();
    } finally {
      store.close();
    }

    const full = path.join(base, 'full.sqlite');
    const reference = new ArchiveStore(full);
    try {
      reference.commit(0, [a1, a2, b0, b1, b2, c1], [], [], []);
    } finally {
      reference.close();
    }
    expect(flightRows(incremental)).toEqual(flightRows(full));
  });

  it('stores, updates, clears, and preserves flight names across rescan membership changes', () => {
    const base = tmpDir();
    const file = path.join(base, 'archive.sqlite');
    const dir = path.join(base, 'castle');
    const clip0 = flightClip(path.join(dir, 'DJI_0000.MP4'), '2026-01-01T09:59:57Z', 4_000_000_000);
    const clip1 = flightClip(path.join(dir, 'DJI_0001.MP4'), '2026-01-01T10:00:00Z', 4_000_000_000);
    const clip2 = flightClip(path.join(dir, 'DJI_0002.MP4'), '2026-01-01T10:00:03Z', 4_000_000_000);
    const clip3 = flightClip(path.join(dir, 'DJI_0003.MP4'), '2026-01-01T10:00:06Z', 100);
    const store = new ArchiveStore(file);
    try {
      store.commit(0, [clip1, clip2, clip3], [], [], []);
      const initialFlightId = store.listClips()[0].flight.flightId;
      expect(store.readFlightNames([initialFlightId]).size).toBe(0);

      const revBefore = store.currentRevision();
      expect(store.setFlightName(initialFlightId, '  Hochosterwitz Castle  ')).toBe('Hochosterwitz Castle');
      expect(store.currentRevision()).toBe(revBefore + 1);
      expect(store.readFlightNames([initialFlightId]).get(initialFlightId)).toBe('Hochosterwitz Castle');

      // Pruning clip 1 changes the inferred flightId, but surviving members inherit the name.
      store.commit(store.currentIndexRevision(), [], [], [], [clip1.key]);
      const afterPruneId = store.listClips()[0].flight.flightId;
      expect(afterPruneId).not.toBe(initialFlightId);
      expect(store.readFlightNames([afterPruneId]).get(afterPruneId)).toBe('Hochosterwitz Castle');
      expect(store.readFlightNames([initialFlightId]).size).toBe(0);

      // Adding an earlier clip also changes the inferred flightId while keeping the custom name.
      store.commit(store.currentIndexRevision(), [clip0, clip1], [], [], []);
      const afterPrependId = store.listClips()[0].flight.flightId;
      expect(afterPrependId).not.toBe(afterPruneId);
      expect(store.readFlightNames([afterPrependId]).get(afterPrependId)).toBe('Hochosterwitz Castle');

      // Offline availability preserves the flight name.
      store.commit(store.currentIndexRevision(), [], [], [clip0.key, clip1.key, clip2.key, clip3.key], []);
      expect(store.readFlightNames([afterPrependId]).get(afterPrependId)).toBe('Hochosterwitz Castle');

      // Clearing the name removes it and bumps revision.
      expect(store.setFlightName(afterPrependId, '   ')).toBeNull();
      expect(store.readFlightNames([afterPrependId]).size).toBe(0);

      // Setting a name on an unknown flight fails.
      expect(() => store.setFlightName('missing-flight', 'Nope')).toThrow(/not indexed/);

      // Re-naming and then removing all clips cleans up orphaned flight_names rows.
      store.setFlightName(afterPrependId, 'Temporary Name');
      store.removeClipsUnder(dir);
      expect(store.readFlightNames().size).toBe(0);
    } finally {
      store.close();
    }
  });
});
