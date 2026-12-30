import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { SQLInputValue, StatementSync } from 'node:sqlite';

import { codedError } from 'drone-path-core/errors';
import { groupFlights } from 'drone-path-core/flight-grouping';
import type { FlightMembership } from 'drone-path-core/flight-grouping';
import type { Bbox, LatLon } from 'drone-path-core/geo';
import { DEFAULT_MEDIA_TYPE, MEDIA_TYPES } from 'drone-path-core/media';
import { foldPathCase, isWithinRoot } from 'drone-path-core/paths';
import type { ClipSharpnessSample, SharpnessAnalysisMode } from 'drone-path-core/sharpness';
import type { KinematicShot, ShotType } from 'drone-path-core/shot-segmentation';
import { bboxIntersects, longitudeRanges, resolveTrackBbox } from 'drone-path-core/spatial';

import { zonedTimeMs } from './camera-time.js';
import { parseFlightName } from './flight-names.js';
import { gazeBbox } from './gaze.js';
import type { GazeSample, TrackSegmentBounds } from './gaze.js';
import { groupSamples } from './scan-track.js';
import type { ScanPoint, SparseSample } from './scan-track.js';
import type { MediaType, ScanRecord } from './scanner.js';
import { archiveTagKey, parseArchiveTags } from './tags.js';

type ArchiveVideo = NonNullable<ScanRecord['video']>;

export const ARCHIVE_SCHEMA_VERSION = 11;
export const CLIP_FINGERPRINT_VERSION = 1;
const BUSY_TIMEOUT_MS = 5000;
// Codes that leave the archive in rollback mode: another connection is open, or the file is read-only.
const WAL_SWITCH_SKIPPED_CODES = new Set([5, 8]);
const MEDIA_TYPE_COLUMN = `media_type TEXT NOT NULL DEFAULT '${DEFAULT_MEDIA_TYPE}' CHECK (media_type IN (${
  MEDIA_TYPES.map((type) => `'${type}'`).join(', ')
}))`;

export function archiveClipKey(filePath: string): string {
  return foldPathCase(filePath);
}

export interface SegmentFilter {
  segmentType?: ShotType;
  minSmoothness?: number;
}

/** Clip filters shared by the archive's clip queries. */
export interface ClipFilter {
  bbox?: Bbox;
  availability?: IndexedClip['availability'];
  mediaType?: MediaType;
  segmentFilter?: SegmentFilter;
  tags?: readonly string[];
}

/** Clip filters supported by near-point queries. */
export type NearFilter = Pick<ClipFilter, 'mediaType' | 'tags'>;

export interface NearCandidates {
  tracks: { clip: IndexedFlightClip; samples: SparseSample[] }[];
  gaze: { clip: TaggedIndexedClip; samples: GazeSample[] }[];
}

export interface NearSelection<T> {
  selection: T;
  /** Full `record.track` of each selected clip key. */
  fullTracks: Map<string, ScanPoint[][]>;
}

export interface PointShotCandidate {
  clip: TaggedIndexedClip;
  gaze: GazeSample[];
  segments: KinematicShot[];
  trackSegments: TrackSegmentBounds[];
}

interface ClipQuery extends ClipFilter {
  /** Restrict to clips of these flights. */
  flightIds?: readonly string[];
  /** Restrict to these clip keys. */
  clipKeys?: readonly string[];
  /** Widen the bbox match to clips whose great-circle arcs may cross it. */
  includeArcs?: boolean;
  /** Select overview records (decimated track) instead of full tracks. */
  overviewOnly?: boolean;
  /** Select records with an empty track instead of full tracks. */
  tracklessOnly?: boolean;
}

export interface ClipFingerprint {
  size: number;
  mtimeMs: number;
  srtSize: number | null;
  srtMtimeMs: number | null;
  schemaVersion: number;
}

export interface IndexedClip {
  key: string;
  record: ScanRecord;
  fingerprint: ClipFingerprint;
  availability: 'online' | 'offline';
}

export interface ClipUpdate extends IndexedClip {
  overview: ScanPoint[][];
  samples: SparseSample[];
  gaze?: GazeSample[];
  segments?: KinematicShot[];
}

export interface TaggedIndexedClip extends IndexedClip {
  tags: string[];
}

export interface IndexedFlightClip extends TaggedIndexedClip {
  flight: FlightMembership;
}

export interface SharpnessRunRecord {
  runId: number;
  clipKey: string;
  fingerprintKey: string;
  method: string;
  version: string;
  settingsJson: string;
  sampleCount: number;
  analyzedAtMs: number;
}

export interface SaveSharpnessRunInput {
  clipKey: string;
  fingerprintKey: string;
  expectedFingerprint?: Pick<ClipFingerprint, 'size' | 'mtimeMs'>;
  method: string;
  version: string;
  settingsJson: string;
  analyzedAtMs?: number;
  samples: readonly ClipSharpnessSample[];
}

export interface SharpnessSampleFilter {
  startSec?: number;
  endSec?: number;
  limit?: number;
  offset?: number;
}

type SharpnessRunKey = Pick<
  SharpnessRunRecord,
  'clipKey' | 'fingerprintKey' | 'method' | 'version' | 'settingsJson'
>;

interface SharpnessRunRow {
  run_id: number;
  clip_key: string;
  fingerprint_key: string;
  method: string;
  version: string;
  settings_json: string;
  sample_count: number;
  analyzed_at_ms: number;
}

interface SharpnessSampleRow {
  frame_index: number;
  t_sec: number;
  sharpness_score: number | null;
  edge_coverage: number;
}

interface ClipRow {
  clip_key: string;
  availability: IndexedClip['availability'];
  size: number;
  mtime_ms: number;
  srt_size: number | null;
  srt_mtime_ms: number | null;
  schema_version: number;
  record_json: string;
}

interface TaggedClipRow extends ClipRow {
  tags_json: string;
}

interface FlightClipRow extends TaggedClipRow {
  flight_id: string;
  flight_order: number;
  split_from_key: string | null;
}

interface FlightClipOverviewRow extends FlightClipRow {
  overview_json: string;
}

interface SegmentRow {
  segment_type: ShotType;
  start_sec: number;
  end_sec: number;
  duration_sec: number;
  smoothness: number;
  exposure_stable: number;
  mean_speed_mps: number;
  mean_yaw_rate_deg_per_sec: number;
}

function decodeClip(row: ClipRow): IndexedClip {
  const record = JSON.parse(row.record_json) as ScanRecord;
  return {
    key: row.clip_key,
    availability: row.availability,
    fingerprint: {
      size: row.size, mtimeMs: row.mtime_ms,
      srtSize: row.srt_size, srtMtimeMs: row.srt_mtime_ms,
      schemaVersion: row.schema_version,
    },
    record: { ...record, mediaType: record.mediaType ?? DEFAULT_MEDIA_TYPE },
  };
}

function decodeFlightClip(row: FlightClipRow): IndexedFlightClip {
  return {
    ...decodeTaggedClip(row),
    flight: {
      key: row.clip_key, flightId: row.flight_id, order: row.flight_order, splitFromKey: row.split_from_key,
    },
  };
}

function decodeTaggedClip(row: TaggedClipRow): TaggedIndexedClip {
  return { ...decodeClip(row), tags: JSON.parse(row.tags_json) as string[] };
}

function decodeClipOverview(row: FlightClipOverviewRow): IndexedFlightClip {
  const clip = decodeFlightClip(row);
  return {
    ...clip,
    record: { ...clip.record, track: JSON.parse(row.overview_json) as ScanPoint[][] },
  };
}

const TRACKLESS_CLIP_COLUMNS = `clips.clip_key, clips.availability, clips.size, clips.mtime_ms, clips.srt_size,
  clips.srt_mtime_ms, clips.schema_version, clips.trackless_record_json AS record_json`;

const SEGMENT_COLUMNS = `segments.segment_type, segments.start_sec, segments.end_sec,
  segments.duration_sec, segments.smoothness, segments.exposure_stable,
  segments.mean_speed_mps, segments.mean_yaw_rate_deg_per_sec`;

function segmentFilterClauses(filter: SegmentFilter): { clauses: string[]; values: SQLInputValue[] } {
  const clauses: string[] = [];
  const values: SQLInputValue[] = [];
  if (filter.segmentType !== undefined) {
    clauses.push('segments.segment_type = ?');
    values.push(filter.segmentType);
  }
  if (filter.minSmoothness !== undefined) {
    clauses.push('segments.smoothness >= ?');
    values.push(filter.minSmoothness);
  }
  return { clauses, values };
}

function decodeSegment(row: SegmentRow): KinematicShot {
  return {
    type: row.segment_type,
    startSec: row.start_sec,
    endSec: row.end_sec,
    durationSec: row.duration_sec,
    smoothness: row.smoothness,
    exposureStable: row.exposure_stable === 1,
    meanSpeedMps: row.mean_speed_mps,
    meanYawRateDegPerSec: row.mean_yaw_rate_deg_per_sec,
  };
}

const SHARPNESS_RUN_COLUMNS =
  'run_id, clip_key, fingerprint_key, method, version, settings_json, sample_count, analyzed_at_ms';

// Mirrors the sharpness_runs UNIQUE constraint; sharpnessRunKeyValues binds in the same order.
const SHARPNESS_RUN_KEY_WHERE =
  'clip_key = ? AND fingerprint_key = ? AND method = ? AND version = ? AND settings_json = ?';

function sharpnessRunKeyValues(key: SharpnessRunKey): SQLInputValue[] {
  return [key.clipKey, key.fingerprintKey, key.method, key.version, key.settingsJson];
}

function decodeSharpnessRun(row: SharpnessRunRow): SharpnessRunRecord {
  return {
    runId: row.run_id,
    clipKey: row.clip_key,
    fingerprintKey: row.fingerprint_key,
    method: row.method,
    version: row.version,
    settingsJson: row.settings_json,
    sampleCount: row.sample_count,
    analyzedAtMs: row.analyzed_at_ms,
  };
}

function decodeSharpnessSample(row: SharpnessSampleRow): ClipSharpnessSample {
  return {
    frameIndex: row.frame_index,
    tSec: row.t_sec,
    sharpnessScore: row.sharpness_score,
    edgeCoverage: row.edge_coverage,
  };
}

const SCHEMA = `
  CREATE TABLE archive_revision (revision INTEGER NOT NULL) STRICT;
  INSERT INTO archive_revision VALUES (0);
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
    segments_indexed INTEGER NOT NULL DEFAULT 0,
    ${MEDIA_TYPE_COLUMN}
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
`;

const FLIGHT_SCHEMA = `
  CREATE TABLE clip_flights (
    clip_key TEXT PRIMARY KEY REFERENCES clips (clip_key) ON DELETE CASCADE,
    flight_id TEXT NOT NULL,
    flight_order INTEGER NOT NULL,
    split_from_key TEXT REFERENCES clips (clip_key) ON DELETE SET NULL
  ) STRICT;
`;

const GAZE_SCHEMA = `
  CREATE TABLE clip_gaze (
    clip_key TEXT PRIMARY KEY REFERENCES clips (clip_key) ON DELETE CASCADE,
    min_lat REAL,
    max_lat REAL,
    min_lon REAL,
    max_lon REAL,
    samples_json TEXT NOT NULL,
    camera_indexed INTEGER NOT NULL DEFAULT 0
  ) STRICT;
  CREATE INDEX clip_gaze_bbox ON clip_gaze (min_lat, max_lat, min_lon, max_lon);
`;

const SEGMENTS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS segments (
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
  CREATE INDEX IF NOT EXISTS segments_type_smoothness ON segments (segment_type, smoothness DESC);
`;

const SHARPNESS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS sharpness_runs (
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
  CREATE INDEX IF NOT EXISTS sharpness_runs_clip_latest
    ON sharpness_runs (clip_key, analyzed_at_ms DESC, run_id DESC);
  CREATE TABLE IF NOT EXISTS sharpness_samples (
    run_id INTEGER NOT NULL REFERENCES sharpness_runs (run_id) ON DELETE CASCADE,
    frame_index INTEGER NOT NULL,
    t_sec REAL NOT NULL,
    sharpness_score REAL,
    edge_coverage REAL NOT NULL,
    PRIMARY KEY (run_id, frame_index)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS sharpness_samples_run_time
    ON sharpness_samples (run_id, t_sec, frame_index);
`;

const TAGS_SCHEMA = `
  CREATE TABLE clip_tags (
    file_name TEXT NOT NULL,
    size INTEGER NOT NULL,
    tag TEXT NOT NULL,
    tag_key TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (file_name, size, tag_key)
  );
  CREATE INDEX clip_tags_by_tag ON clip_tags(tag_key);
`;

const FLIGHT_NAMES_SCHEMA = `
  CREATE TABLE IF NOT EXISTS flight_names (
    flight_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT;
`;

const CLIP_TAG_IDENTITY = 'clip_tags.file_name = clips.file_name AND clip_tags.size = clips.size';
const CLIP_TAGS_COLUMN = `(SELECT json_group_array(tag ORDER BY tag_key) FROM clip_tags
  WHERE ${CLIP_TAG_IDENTITY}) AS tags_json`;

function clipTagFilter(tags: readonly string[] | undefined): { clause: string; values: SQLInputValue[] } {
  if (!tags?.length) return { clause: '', values: [] };
  return {
    clause: `NOT EXISTS (
      SELECT 1 FROM json_each(?) AS requested WHERE NOT EXISTS (
        SELECT 1 FROM clip_tags WHERE ${CLIP_TAG_IDENTITY} AND tag_key = requested.value
      )
    )`,
    values: [JSON.stringify(parseArchiveTags(tags).map(archiveTagKey))],
  };
}

function clipAttributeClauses(
  { availability, mediaType, tags }: Pick<ClipFilter, 'availability' | 'mediaType' | 'tags'>,
): { clauses: string[]; values: SQLInputValue[] } {
  const clauses: string[] = [];
  const values: SQLInputValue[] = [];
  if (availability !== undefined) {
    clauses.push('clips.availability = ?');
    values.push(availability);
  }
  if (mediaType !== undefined) {
    clauses.push('clips.media_type = ?');
    values.push(mediaType);
  }
  const filter = clipTagFilter(tags);
  if (filter.clause) {
    clauses.push(filter.clause);
    values.push(...filter.values);
  }
  return { clauses, values };
}

// Gaze bboxes store the antimeridian as -180, so a +180 query point must match that edge.
function gazePointClauses({ lat, lon }: LatLon): { clauses: string[]; values: SQLInputValue[] } {
  const longitude = lon === 180 ? -180 : lon;
  return {
    clauses: [
      'clip_gaze.min_lat <= ? AND clip_gaze.max_lat >= ?',
      'clip_gaze.min_lon <= ? AND clip_gaze.max_lon >= ?',
    ],
    values: [lat, lat, longitude, longitude],
  };
}

interface FlightInputRow {
  clip_key: string;
  size: number;
  media_type: MediaType;
  camera_time: string | null;
  duration_sec: number | null;
  first_lat: number | null;
  first_lon: number | null;
  first_t_sec: number | null;
  last_lat: number | null;
  last_lon: number | null;
  last_t_sec: number | null;
}

/** `node:sqlite` rows are untyped records; callers name the row shape their column list selects. */
function allRows<T>(statement: StatementSync, ...params: SQLInputValue[]): T[] {
  return statement.all(...params) as unknown as T[];
}

function getRow<T>(statement: StatementSync, ...params: SQLInputValue[]): T | undefined {
  return statement.get(...params) as unknown as T | undefined;
}

/** Smallest string above every string that starts with `prefix` in SQLite's binary (UTF-8) order, if cheaply known. */
function prefixUpperBound(prefix: string): string | null {
  const last = prefix.charCodeAt(prefix.length - 1);
  if (!(last < 0xd7ff)) return null;
  return prefix.slice(0, -1) + String.fromCharCode(last + 1);
}

function clipMatchesViewport(
  bbox: Bbox, raw: Bbox | null, track: readonly ScanPoint[][], samples: readonly SparseSample[],
): boolean {
  if (raw === null) return false;
  if (!spansAntimeridian(raw)) return true;
  return bboxIntersects(bbox, resolveTrackBbox(raw, [...track, ...groupSamples(samples)]));
}

function spansAntimeridian(raw: Bbox | null): boolean {
  return raw !== null && raw.maxLon - raw.minLon > 180;
}

export class ArchiveStore {
  private readonly db: DatabaseSync;
  private readonly statements = new Map<string, StatementSync>();
  private samplesByClipStatement?: StatementSync;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    try {
      this.db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
      this.db.exec('PRAGMA foreign_keys = ON');
      this.db.function('clip_basename', { deterministic: true }, (file) =>
        typeof file === 'string' ? path.basename(file) : null);
      if (this.schemaVersion() !== ARCHIVE_SCHEMA_VERSION) this.migrate();
      this.ensureFlightIndexes();
      this.ensureListingColumns();
      this.cleanupNullIslandPhotos();
      if (file !== ':memory:') this.enableWal();
    } catch (error) {
      this.db.close();
      throw error;
    }
  }

  private enableWal(): void {
    // WAL lets desktop, CLI and MCP processes read while another one commits a scan.
    this.db.exec('PRAGMA busy_timeout = 0');
    try {
      this.db.exec('PRAGMA journal_mode = WAL');
    } catch (error) {
      if (!WAL_SWITCH_SKIPPED_CODES.has((error as { errcode?: number }).errcode ?? 0)) throw error;
    } finally {
      this.db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
    }
  }

  private ensureFlightIndexes(): void {
    // Older archive readers can still use the same schema after the indexes are added.
    const indexes = {
      clip_flight_starts: 'clip_flights (flight_id) WHERE flight_order = 0',
      clip_flights_flight: 'clip_flights (flight_id, flight_order)',
      // Lets clip deletes resolve the ON DELETE SET NULL foreign key without scanning clip_flights.
      clip_flights_split_from: 'clip_flights (split_from_key)',
    };
    const present = this.db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'index' AND name = ?");
    for (const [name, definition] of Object.entries(indexes)) {
      if (!present.get(name)) this.db.exec(`CREATE INDEX IF NOT EXISTS ${name} ON ${definition}`);
    }
  }

  private ensureListingColumns(): void {
    // Listing queries read these instead of re-parsing the track-heavy record_json per clip.
    // Triggers keep them current for every writer, including older readers of this schema
    // version that do not know the columns.
    const present = this.db.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'trigger' AND name = 'clips_listing_update'");
    if (present.get()) return;
    this.transaction('BEGIN IMMEDIATE', () => {
      if (!present.get()) this.addListingColumns();
    });
  }

  private addListingColumns(): void {
    const derived = `
      file_name = clip_basename(json_extract(record_json, '$.path')),
      trackless_record_json = json_set(record_json, '$.track', json('[]'))`;
    const columns = allRows<{ name: string }>(this.db.prepare('PRAGMA table_info(clips)'));
    if (!columns.some((col) => col.name === 'file_name')) {
      this.db.exec("ALTER TABLE clips ADD COLUMN file_name TEXT NOT NULL DEFAULT ''");
    }
    if (!columns.some((col) => col.name === 'trackless_record_json')) {
      this.db.exec("ALTER TABLE clips ADD COLUMN trackless_record_json TEXT NOT NULL DEFAULT '{}'");
    }
    this.db.exec(`
      UPDATE clips SET ${derived};
      CREATE TRIGGER IF NOT EXISTS clips_listing_insert AFTER INSERT ON clips BEGIN
        UPDATE clips SET ${derived} WHERE clip_key = NEW.clip_key;
      END;
      CREATE TRIGGER IF NOT EXISTS clips_listing_update AFTER UPDATE OF record_json ON clips BEGIN
        UPDATE clips SET ${derived} WHERE clip_key = NEW.clip_key;
      END;
    `);
  }

  private schemaVersion() {
    return this.db.prepare('PRAGMA user_version').get()?.user_version;
  }

  private migrate(): void {
    this.transaction('BEGIN IMMEDIATE', () => {
      const version = this.schemaVersion();
      if (version === ARCHIVE_SCHEMA_VERSION) return;
      if (typeof version !== 'number' || !Number.isInteger(version) || version < 0 || version > ARCHIVE_SCHEMA_VERSION) {
        throw codedError(`unsupported archive database schema version: ${String(version)}`, {
          code: 'ARCHIVE_SCHEMA_UNSUPPORTED',
          params: { version: String(version) },
        });
      }
      if (version === 0) {
        if (this.db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()) {
          throw new Error('existing database has no archive schema');
        }
        this.db.exec(SCHEMA);
      }
      if (version < 2) {
        this.db.exec(FLIGHT_SCHEMA);
        if (version === 1) {
          this.db.exec(FLIGHT_NAMES_SCHEMA);
          this.addListingColumns();
          // Flight grouping reads clips.media_type, which later versions add.
          this.addMediaTypeColumn();
          this.refreshFlights();
        }
      }
      if (version < 3) {
        this.db.exec(GAZE_SCHEMA);
      }
      if (version < 4) {
        const columns = allRows<{ name: string }>(this.db.prepare('PRAGMA table_info(clips)'));
        if (!columns.some((col) => col.name === 'segments_indexed')) {
          this.db.exec('ALTER TABLE clips ADD COLUMN segments_indexed INTEGER NOT NULL DEFAULT 0');
        }
        this.db.exec(SEGMENTS_SCHEMA);
      }
      if (version < 5) {
        this.db.exec(SHARPNESS_SCHEMA);
      }
      if (version < 6) {
        this.db.exec(TAGS_SCHEMA);
      }
      if (version < 7) {
        this.db.exec(`
          ALTER TABLE archive_revision ADD COLUMN index_revision INTEGER NOT NULL DEFAULT 0;
          UPDATE archive_revision SET index_revision = revision;
        `);
      }
      if (version < 8) {
        // Recompute stored DVTM footprints with compass-aligned gimbal yaw on the next scan.
        this.db.exec('DELETE FROM clip_gaze');
      }
      if (version < 9) {
        // Keep existing polygons for older offline records while flagging missing camera pose for rescan backfill.
        const columns = allRows<{ name: string }>(this.db.prepare('PRAGMA table_info(clip_gaze)'));
        if (!columns.some((col) => col.name === 'camera_indexed')) {
          this.db.exec('ALTER TABLE clip_gaze ADD COLUMN camera_indexed INTEGER NOT NULL DEFAULT 0');
        }
      }
      if (version < 10) {
        this.db.exec(FLIGHT_NAMES_SCHEMA);
      }
      if (version < 11) {
        this.addMediaTypeColumn();
      }
      this.db.exec(`PRAGMA user_version = ${ARCHIVE_SCHEMA_VERSION}`);
    });
  }

  private addMediaTypeColumn(): void {
    const columns = allRows<{ name: string }>(this.db.prepare('PRAGMA table_info(clips)'));
    if (!columns.some((col) => col.name === 'media_type')) {
      this.db.exec(`ALTER TABLE clips ADD COLUMN ${MEDIA_TYPE_COLUMN}`);
    }
  }

  private cleanupNullIslandPhotos(): void {
    const findAffected = this.db.prepare(`
      SELECT clip_key FROM clips
      WHERE media_type = 'photo' AND min_lat = 0 AND max_lat = 0 AND min_lon = 0 AND max_lon = 0
    `);
    if (allRows<{ clip_key: string }>(findAffected).length === 0) return;
    this.transaction('BEGIN IMMEDIATE', () => {
      const affected = allRows<{ clip_key: string }>(findAffected);
      if (affected.length === 0) return;
      const keys = affected.map(({ clip_key }) => clip_key);
      const keysJson = JSON.stringify(keys);
      this.db.prepare('DELETE FROM clip_samples WHERE clip_key IN (SELECT value FROM json_each(?))').run(keysJson);
      this.db.prepare('DELETE FROM clip_gaze WHERE clip_key IN (SELECT value FROM json_each(?))').run(keysJson);
      // Clear cached Null Island geometry immediately and reset schema_version so the next scan
      // re-evaluates these photos (recovering valid EXIF GPS if present under invalid XMP).
      this.db.prepare(`
        UPDATE clips SET
          schema_version = 0,
          min_lat = NULL,
          min_lon = NULL,
          max_lat = NULL,
          max_lon = NULL,
          overview_json = '[]',
          record_json = json_set(
            record_json,
            '$.status', 'no-gps',
            '$.bbox', json('null'),
            '$.track', json('[]')
          )
        WHERE clip_key IN (SELECT value FROM json_each(?))
      `).run(keysJson);
      this.db.prepare(`
        UPDATE clips SET
          record_json = json_set(
            record_json,
            '$.telemetry.fixCount', 0,
            '$.telemetry.noLock', 1,
            '$.telemetry.trackDistanceM', 0
          )
        WHERE clip_key IN (SELECT value FROM json_each(?))
          AND json_type(record_json, '$.telemetry') = 'object'
      `).run(keysJson);
      this.refreshFlights(keys);
      this.bumpIndexRevision();
    });
  }

  close(): void {
    this.db.close();
  }

  /** Every indexed clip with its scan state; `tracks: false` returns records with `track: []`. */
  snapshot({ tracks = true }: { tracks?: boolean } = {}): {
    revision: number; clips: (IndexedClip & { gazePending: boolean; segmentsPending: boolean })[];
  } {
    const record = tracks ? 'clips.record_json' : 'clips.trackless_record_json AS record_json';
    return this.transaction('BEGIN', () => ({
      revision: this.currentIndexRevision(),
      clips: this.all<ClipRow & { gaze_pending: number; segments_pending: number }>(`
        SELECT clips.clip_key, clips.availability, clips.size, clips.mtime_ms, clips.srt_size, clips.srt_mtime_ms,
          clips.schema_version, ${record},
          (clip_gaze.clip_key IS NULL OR clip_gaze.camera_indexed = 0) AND
            json_extract(trackless_record_json, '$.telemetry.method') IS 'dvtm-packets' AS gaze_pending,
          segments_indexed = 0 AND
            json_extract(trackless_record_json, '$.status') IS 'ok' AS segments_pending
        FROM clips LEFT JOIN clip_gaze USING (clip_key) ORDER BY clip_key
      `).map((row) => ({
        ...decodeClip(row),
        gazePending: row.gaze_pending === 1,
        segmentsPending: row.segments_pending === 1,
      })),
    }));
  }

  currentRevision(): number {
    return this.db.prepare('SELECT revision FROM archive_revision').get()?.revision as number;
  }

  currentIndexRevision(): number {
    return this.db.prepare('SELECT index_revision FROM archive_revision').get()?.index_revision as number;
  }

  availabilityOf(key: string): IndexedClip['availability'] | null {
    const row = this.get<{ availability: IndexedClip['availability'] }>(
      'SELECT availability FROM clips WHERE clip_key = ?', key,
    );
    return row?.availability ?? null;
  }

  indexedPaths(): string[] {
    const rows = this.all<{ clip_path: string | null }>(`
      SELECT json_extract(trackless_record_json, '$.path') AS clip_path FROM clips ORDER BY clip_key
    `);
    return rows.flatMap(({ clip_path }) => (typeof clip_path === 'string' ? [clip_path] : []));
  }

  indexedVideos(): { path: string; video: ScanRecord['video'] }[] {
    const rows = this.all<{ clip_path: string | null; video_json: string | null }>(`
      SELECT json_extract(trackless_record_json, '$.path') AS clip_path,
        json_extract(trackless_record_json, '$.video') AS video_json
      FROM clips ORDER BY clip_key
    `);
    return rows.flatMap(({ clip_path, video_json }) => (typeof clip_path === 'string'
      ? [{ path: clip_path, video: video_json === null ? null : JSON.parse(video_json) as ScanRecord['video'] }]
      : []));
  }

  listClips(
    { bbox, availability, mediaType, segmentFilter, tags }: ClipFilter = {},
    { trackless = false }: { trackless?: boolean } = {},
  ): IndexedFlightClip[] {
    return this.listMatchingClips({ bbox, availability, mediaType, segmentFilter, tags, tracklessOnly: trackless });
  }

  listClipOverviews({ bbox, availability, mediaType, segmentFilter, tags }: ClipFilter = {}): IndexedFlightClip[] {
    return this.listMatchingClips({ bbox, availability, mediaType, segmentFilter, tags, overviewOnly: true });
  }

  private listMatchingClips(query: Omit<ClipQuery, 'includeArcs'>): IndexedFlightClip[] {
    if (query.bbox === undefined) return this.selectClips(query);
    return this.transaction('BEGIN', () => this.selectClipViewport(query));
  }

  private viewportMatcher(
    bbox: Bbox, clips: readonly IndexedClip[], reducedTracks = false,
  ): (clip: IndexedClip) => boolean {
    const wide = [...new Set(clips.filter(({ record }) => spansAntimeridian(record.bbox)).map(({ key }) => key))];
    const samples = this.readSamplesByClip(wide);
    // Overview and trackless records lack fixes that can reach the viewport.
    const tracks = reducedTracks ? this.readClipTracks(wide) : undefined;
    return ({ key, record }) => clipMatchesViewport(
      bbox, record.bbox, tracks ? tracks.get(key) ?? [] : record.track, samples.get(key) ?? [],
    );
  }

  private readTaggedClipsByKey(keys: readonly string[], trackless = false): Map<string, TaggedIndexedClip> {
    if (keys.length === 0) return new Map();
    const rows = this.all<TaggedClipRow>(`
      SELECT ${trackless ? TRACKLESS_CLIP_COLUMNS : 'clips.*'}, ${CLIP_TAGS_COLUMN} FROM clips
      WHERE clip_key IN (SELECT value FROM json_each(?))
    `, JSON.stringify(keys));
    return new Map(rows.map((row) => [row.clip_key, decodeTaggedClip(row)]));
  }

  /** Reads the full `record.track` of each clip in `keys`. */
  readClipTracks(keys: readonly string[]): Map<string, ScanPoint[][]> {
    if (keys.length === 0) return new Map();
    const rows = this.all<{ clip_key: string; track_json: string | null }>(`
      SELECT clip_key, json_extract(record_json, '$.track') AS track_json FROM clips
      WHERE clip_key IN (SELECT value FROM json_each(?))
    `, JSON.stringify(keys));
    return new Map(rows.map(({ clip_key, track_json }) => [
      clip_key, track_json ? JSON.parse(track_json) as ScanPoint[][] : [],
    ]));
  }

  private selectClipViewport(query: Omit<ClipQuery, 'includeArcs'>): IndexedFlightClip[] {
    const clips = this.selectClips(query);
    if (query.bbox === undefined) return clips;
    return clips.filter(
      this.viewportMatcher(query.bbox, clips, query.overviewOnly === true || query.tracklessOnly === true),
    );
  }

  /** `flightIds`/`clipKeys` narrow the read in SQL; `matches` then filters the decoded clips. */
  readExportCandidates(
    { bbox, availability, mediaType, segmentFilter, tags, flightIds, clipKeys }: Pick<ClipQuery, keyof ClipFilter | 'flightIds' | 'clipKeys'>,
    matches: (clip: IndexedFlightClip) => boolean,
    options: { includeGaze: boolean; redact: boolean },
  ) {
    return this.transaction('BEGIN', () => {
      const clips = this.selectClipViewport({ bbox, availability, mediaType, segmentFilter, tags, flightIds, clipKeys })
        .filter(matches);
      const endpoints = options.redact ? this.readLaunchEndpoints(new Set(clips.map(({ flight }) => flight.flightId))) : [];
      const gaze = options.includeGaze ? this.readGazeByClip(clips.map(({ key }) => key)) : new Map<string, GazeSample[]>();
      return {
        endpoints,
        clips: clips.map((clip) => ({ ...clip, gaze: gaze.get(clip.key) ?? [] })),
      };
    });
  }

  private readGazeByClip(keys: readonly string[]): Map<string, GazeSample[]> {
    if (keys.length === 0) return new Map();
    const rows = this.all<{ clip_key: string; samples_json: string }>(`
      SELECT clip_key, samples_json FROM clip_gaze WHERE clip_key IN (SELECT value FROM json_each(?))
    `, JSON.stringify(keys));
    return new Map(rows.map(({ clip_key, samples_json }) => [clip_key, JSON.parse(samples_json) as GazeSample[]]));
  }

  private readLaunchEndpoints(flightIds: ReadonlySet<string>): LatLon[] {
    if (flightIds.size === 0) return [];
    const endpointId = (direction: 'ASC' | 'DESC') => `(
      SELECT rowid FROM clip_samples WHERE clip_key = (
        SELECT clip_key FROM clip_flights
        WHERE flight_id = ids.value AND EXISTS (SELECT 1 FROM clip_samples WHERE clip_samples.clip_key = clip_flights.clip_key)
        ORDER BY flight_order ${direction} LIMIT 1
      )
      ORDER BY segment ${direction}, sample_index ${direction} LIMIT 1
    )`;
    const rows = this.all<{ first_lat: number | null; first_lon: number; last_lat: number | null; last_lon: number }>(`
      SELECT launch.lat AS first_lat, launch.lon AS first_lon, landing.lat AS last_lat, landing.lon AS last_lon
      FROM json_each(?) AS ids
      LEFT JOIN clip_samples AS launch ON launch.rowid = ${endpointId('ASC')}
      LEFT JOIN clip_samples AS landing ON landing.rowid = ${endpointId('DESC')}
      ORDER BY ids.key
    `, JSON.stringify([...flightIds]));
    return [
      ...rows.flatMap(({ first_lat, first_lon }) => first_lat === null ? [] : [{ lat: first_lat, lon: first_lon }]),
      ...rows.flatMap(({ last_lat, last_lon }) => last_lat === null ? [] : [{ lat: last_lat, lon: last_lon }]),
    ];
  }

  readNearCandidates(bbox: Bbox, point?: LatLon, filter: NearFilter = {}): NearCandidates {
    return this.transaction('BEGIN', () => this.selectNearCandidates(bbox, point, filter, false));
  }

  /**
   * Reads near candidates with empty tracks, passes them to `select`, and reads the full tracks
   * of the clip keys it returns, all in one read transaction.
   */
  readNearSelection<T>(
    bbox: Bbox, point: LatLon | undefined, filter: NearFilter,
    select: (candidates: NearCandidates) => { selection: T; trackKeys: readonly string[] },
  ): NearSelection<T> {
    return this.transaction('BEGIN', () => {
      const { selection, trackKeys } = select(this.selectNearCandidates(bbox, point, filter, true));
      return { selection, fullTracks: this.readClipTracks(trackKeys) };
    });
  }

  /**
   * Reads gaze/segment/track-break candidates covering `point` without full tracks, passes them to `select`,
   * and reads the full tracks of selected clips inside the same read transaction.
   */
  readPointShotSelection<T>(
    point: LatLon,
    filter: Pick<ClipFilter, 'availability' | 'mediaType' | 'tags'> & { includeTrack?: boolean },
    select: (candidates: PointShotCandidate[]) => { selection: T; trackKeys: readonly string[] },
  ): NearSelection<T> {
    return this.transaction('BEGIN', () => {
      const candidates = this.selectPointShotCandidates(point, filter);
      const { selection, trackKeys } = select(candidates);
      const fullTracks = filter.includeTrack === false ? new Map<string, ScanPoint[][]>() : this.readClipTracks(trackKeys);
      return { selection, fullTracks };
    });
  }

  readClipGaze(key: string): GazeSample[] {
    const row = this.get<{ samples_json: string }>('SELECT samples_json FROM clip_gaze WHERE clip_key = ?', key);
    return row ? JSON.parse(row.samples_json) as GazeSample[] : [];
  }

  private selectPointShotCandidates(
    point: LatLon,
    { availability, mediaType, tags }: Pick<ClipFilter, 'availability' | 'mediaType' | 'tags'>,
  ): PointShotCandidate[] {
    const { clauses, values } = gazePointClauses(point);
    clauses.push("(clips.media_type = 'photo' OR EXISTS (SELECT 1 FROM segments WHERE segments.clip_key = clips.clip_key))");
    const attributes = clipAttributeClauses({ availability, mediaType, tags });
    clauses.push(...attributes.clauses);
    values.push(...attributes.values);
    const rows = this.all<TaggedClipRow & { samples_json: string }>(`
      SELECT ${TRACKLESS_CLIP_COLUMNS}, clip_gaze.samples_json, ${CLIP_TAGS_COLUMN}
      FROM clips JOIN clip_gaze USING (clip_key)
      WHERE ${clauses.join(' AND ')}
      ORDER BY clips.clip_key
    `, ...values);
    if (rows.length === 0) return [];

    const keysJson = JSON.stringify(rows.map((row) => row.clip_key));
    const segmentRows = this.all<SegmentRow & { clip_key: string }>(`
      SELECT clip_key, ${SEGMENT_COLUMNS}
      FROM segments
      WHERE clip_key IN (SELECT value FROM json_each(?))
      ORDER BY clip_key ASC, segment_index ASC
    `, keysJson);
    const segmentsByClip = new Map<string, KinematicShot[]>();
    for (const row of segmentRows) {
      const list = segmentsByClip.get(row.clip_key) ?? [];
      list.push(decodeSegment(row));
      segmentsByClip.set(row.clip_key, list);
    }

    const boundRows = this.all<{ clip_key: string; min_t_sec: number; max_t_sec: number }>(`
      SELECT clip_key, MIN(t_sec) AS min_t_sec, MAX(t_sec) AS max_t_sec
      FROM clip_samples
      WHERE clip_key IN (SELECT value FROM json_each(?))
      GROUP BY clip_key, segment
      ORDER BY clip_key ASC, segment ASC
    `, keysJson);
    const boundsByClip = new Map<string, TrackSegmentBounds[]>();
    for (const row of boundRows) {
      const list = boundsByClip.get(row.clip_key) ?? [];
      list.push({ minTSec: row.min_t_sec, maxTSec: row.max_t_sec });
      boundsByClip.set(row.clip_key, list);
    }

    return rows.map((row) => ({
      clip: decodeTaggedClip(row),
      gaze: JSON.parse(row.samples_json) as GazeSample[],
      segments: segmentsByClip.get(row.clip_key) ?? [],
      trackSegments: boundsByClip.get(row.clip_key) ?? [],
    }));
  }

  private selectNearCandidates(
    bbox: Bbox, point: LatLon | undefined, { mediaType, tags }: NearFilter, trackless: boolean,
  ): NearCandidates {
    const clips = this.selectClips({ bbox, mediaType, tags, includeArcs: true, tracklessOnly: trackless });
    const samples = this.readSamplesByClip(clips.map(({ key }) => key));
    return {
      tracks: clips.map((clip) => ({ clip, samples: samples.get(clip.key) ?? [] })),
      gaze: point ? this.selectGazeCandidates(point, { mediaType, tags }, trackless) : [],
    };
  }

  private selectGazeCandidates(point: LatLon, { mediaType, tags }: NearFilter, trackless: boolean) {
    const { clauses, values } = gazePointClauses(point);
    const attributes = clipAttributeClauses({ mediaType, tags });
    clauses.push(...attributes.clauses);
    values.push(...attributes.values);
    const columns = trackless ? TRACKLESS_CLIP_COLUMNS : 'clips.*';
    const rows = this.all<TaggedClipRow & { samples_json: string }>(`
      SELECT ${columns}, samples_json, ${CLIP_TAGS_COLUMN} FROM clips JOIN clip_gaze USING (clip_key)
      WHERE ${clauses.join(' AND ')}
      ORDER BY clip_key
    `, ...values);
    return rows.map((row) => ({ clip: decodeTaggedClip(row), samples: JSON.parse(row.samples_json) as GazeSample[] }));
  }

  private readSamplesByClip(keys: readonly string[]): Map<string, SparseSample[]> {
    const samples = new Map(keys.map((key) => [key, [] as SparseSample[]]));
    if (keys.length === 0) return samples;
    if (this.samplesByClipStatement === undefined) {
      this.samplesByClipStatement = this.db.prepare(`
        SELECT clip_key, segment, lat, lon, t_sec FROM clip_samples
        WHERE clip_key IN (SELECT value FROM json_each(?)) ORDER BY clip_key, segment, sample_index
      `);
      // Array rows skip per-row named-object materialization, which dominates this query's cost.
      this.samplesByClipStatement.setReturnArrays(true);
    }
    const rows = allRows<[string, number, number, number, number]>(this.samplesByClipStatement, JSON.stringify(keys));
    let current: string | undefined;
    let list: SparseSample[] | undefined;
    for (const [key, segment, lat, lon, tSec] of rows) {
      if (key !== current) {
        current = key;
        list = samples.get(key);
      }
      list?.push({ segment, lat, lon, tSec });
    }
    return samples;
  }

  getClipByKey(key: string): TaggedIndexedClip | null {
    const row = this.get<TaggedClipRow>(`SELECT clips.*, ${CLIP_TAGS_COLUMN} FROM clips WHERE clip_key = ?`, key);
    return row ? decodeTaggedClip(row) : null;
  }

  readTagsForClips(keys: readonly string[]): Map<string, string[]> {
    if (keys.length === 0) return new Map();
    const rows = this.all<{ clip_key: string; tags_json: string }>(`
      SELECT clip_key, ${CLIP_TAGS_COLUMN} FROM clips WHERE clip_key IN (SELECT value FROM json_each(?))
    `, JSON.stringify(keys));
    return new Map(rows.map(({ clip_key, tags_json }) => [clip_key, JSON.parse(tags_json) as string[]]));
  }

  listTags(): string[] {
    return this.all<{ tag: string }>(`
      SELECT tag FROM (
        SELECT tag, tag_key, ROW_NUMBER() OVER (PARTITION BY tag_key ORDER BY created_at, rowid) AS first_added
        FROM clip_tags
      ) WHERE first_added = 1 ORDER BY tag_key
    `).map(({ tag }) => tag);
  }

  updateClipTags(key: string, operation: 'add' | 'remove', tags: readonly string[]): string[] {
    if (tags.length === 0) throw new Error('expected at least one tag');
    const values = parseArchiveTags(tags);
    return this.transaction('BEGIN IMMEDIATE', () => {
      const clip = this.get<{ file_name: string; size: number }>(`
        SELECT file_name, size FROM clips WHERE clip_key = ?
      `, key);
      if (!clip) throw new Error(`clip is not indexed: ${key}`);
      const { file_name: fileName, size } = clip;
      const write = operation === 'add'
        ? this.statement('INSERT INTO clip_tags (file_name, size, tag, tag_key, created_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
        : this.statement('DELETE FROM clip_tags WHERE file_name = ? AND size = ? AND tag_key = ?');
      const now = Date.now();
      let changed = false;
      for (const tag of values) {
        const tagKey = archiveTagKey(tag);
        const { changes } = operation === 'add'
          ? write.run(fileName, size, tag, tagKey, now)
          : write.run(fileName, size, tagKey);
        if (changes) changed = true;
      }
      if (changed) this.bumpRevision();
      return this.readTagsForClips([key]).get(key) ?? [];
    });
  }

  readClipVideos(keys: readonly string[]): Map<string, ArchiveVideo> {
    if (keys.length === 0) return new Map();
    const rows = this.all<{ clip_key: string; video_json: string }>(`
      SELECT clip_key, json_extract(trackless_record_json, '$.video') AS video_json
      FROM clips JOIN clip_flights USING (clip_key)
      WHERE clip_key IN (SELECT value FROM json_each(?)) AND video_json IS NOT NULL
    `, JSON.stringify(keys));
    return new Map(rows.map((row) => [row.clip_key, JSON.parse(row.video_json) as ArchiveVideo]));
  }

  getSharpnessRun(runId: number): SharpnessRunRecord | null {
    const row = this.get<SharpnessRunRow>(`
      SELECT ${SHARPNESS_RUN_COLUMNS}
      FROM sharpness_runs
      WHERE run_id = ?
    `, runId);
    return row ? decodeSharpnessRun(row) : null;
  }

  findSharpnessRun(query: SharpnessRunKey): SharpnessRunRecord | null {
    const row = this.get<SharpnessRunRow>(`
      SELECT ${SHARPNESS_RUN_COLUMNS}
      FROM sharpness_runs
      WHERE ${SHARPNESS_RUN_KEY_WHERE}
    `, ...sharpnessRunKeyValues(query));
    return row ? decodeSharpnessRun(row) : null;
  }

  latestSharpnessRun(
    clipKey: string,
    filter?: {
      fingerprintKey?: string;
      mode?: SharpnessAnalysisMode;
      method?: string;
      version?: string;
      settingsJson?: string;
    },
  ): SharpnessRunRecord | null {
    const clauses = ['clip_key = ?'];
    const values: SQLInputValue[] = [clipKey];
    if (filter?.fingerprintKey !== undefined) {
      clauses.push('fingerprint_key = ?');
      values.push(filter.fingerprintKey);
    }
    if (filter?.mode !== undefined) {
      clauses.push("json_extract(settings_json, '$.mode') = ?");
      values.push(filter.mode);
    }
    if (filter?.method !== undefined) {
      clauses.push('method = ?');
      values.push(filter.method);
    }
    if (filter?.version !== undefined) {
      clauses.push('version = ?');
      values.push(filter.version);
    }
    if (filter?.settingsJson !== undefined) {
      clauses.push('settings_json = ?');
      values.push(filter.settingsJson);
    }
    const row = this.get<SharpnessRunRow>(`
      SELECT ${SHARPNESS_RUN_COLUMNS}
      FROM sharpness_runs
      WHERE ${clauses.join(' AND ')}
      ORDER BY analyzed_at_ms DESC, run_id DESC
      LIMIT 1
    `, ...values);
    return row ? decodeSharpnessRun(row) : null;
  }

  saveSharpnessRun(input: SaveSharpnessRunInput): SharpnessRunRecord {
    const analyzedAtMs = input.analyzedAtMs ?? Date.now();
    return this.transaction('BEGIN IMMEDIATE', () => {
      const clip = this.getClipByKey(input.clipKey);
      if (!clip) {
        throw new Error(`clip is not indexed in archive: ${input.clipKey}`);
      }
      if (
        input.expectedFingerprint !== undefined &&
        (clip.fingerprint.size !== input.expectedFingerprint.size ||
          clip.fingerprint.mtimeMs !== input.expectedFingerprint.mtimeMs)
      ) {
        throw new Error(`clip fingerprint changed during sharpness analysis: ${input.clipKey}`);
      }
      this.db.prepare(`
        DELETE FROM sharpness_runs
        WHERE ${SHARPNESS_RUN_KEY_WHERE}
      `).run(...sharpnessRunKeyValues(input));
      const inserted = this.db.prepare(`
        INSERT INTO sharpness_runs (
          clip_key, fingerprint_key, method, version, settings_json, sample_count, analyzed_at_ms
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        input.clipKey,
        input.fingerprintKey,
        input.method,
        input.version,
        input.settingsJson,
        input.samples.length,
        analyzedAtMs,
      );
      const runId = Number(inserted.lastInsertRowid);
      const addSample = this.db.prepare(`
        INSERT INTO sharpness_samples (run_id, frame_index, t_sec, sharpness_score, edge_coverage)
        VALUES (?, ?, ?, ?, ?)
      `);
      for (const sample of input.samples) {
        addSample.run(
          runId,
          sample.frameIndex,
          sample.tSec,
          sample.sharpnessScore,
          sample.edgeCoverage,
        );
      }
      const saved = this.getSharpnessRun(runId);
      if (!saved) {
        throw new Error(`sharpness run vanished after insert: ${runId}`);
      }
      return saved;
    });
  }

  private sharpnessSampleWhere(
    runId: number,
    filter?: Pick<SharpnessSampleFilter, 'startSec' | 'endSec'>,
  ): { where: string; values: SQLInputValue[] } {
    const clauses = ['run_id = ?'];
    const values: SQLInputValue[] = [runId];
    if (filter?.startSec !== undefined) {
      clauses.push('t_sec >= ?');
      values.push(filter.startSec);
    }
    if (filter?.endSec !== undefined) {
      clauses.push('t_sec <= ?');
      values.push(filter.endSec);
    }
    return { where: `WHERE ${clauses.join(' AND ')}`, values };
  }

  countSharpnessSamples(
    runId: number,
    filter?: Pick<SharpnessSampleFilter, 'startSec' | 'endSec'>,
  ): number {
    const { where, values } = this.sharpnessSampleWhere(runId, filter);
    const row = this.get<{ count: number }>(`SELECT COUNT(*) AS count FROM sharpness_samples ${where}`, ...values);
    return row!.count;
  }

  readSharpnessSamples(runId: number, filter?: SharpnessSampleFilter): ClipSharpnessSample[] {
    const { where, values } = this.sharpnessSampleWhere(runId, filter);
    let paging = '';
    if (filter?.limit !== undefined) {
      paging += ' LIMIT ?';
      values.push(filter.limit);
      if (filter.offset !== undefined) {
        paging += ' OFFSET ?';
        values.push(filter.offset);
      }
    } else if (filter?.offset !== undefined) {
      paging += ' LIMIT -1 OFFSET ?';
      values.push(filter.offset);
    }
    const rows = this.all<SharpnessSampleRow>(`
      SELECT frame_index, t_sec, sharpness_score, edge_coverage
      FROM sharpness_samples
      ${where}
      ORDER BY frame_index ASC
      ${paging}
    `, ...values);
    return rows.map(decodeSharpnessSample);
  }

  readClipSegments(key: string): KinematicShot[] {
    const rows = this.all<SegmentRow>(`
      SELECT ${SEGMENT_COLUMNS}
      FROM segments
      WHERE clip_key = ?
      ORDER BY segment_index ASC
    `, key);
    return rows.map(decodeSegment);
  }

  /** With `tracklessOnly`, each result's `clip.record.track` is empty. */
  listSegments(
    filters: Omit<ClipFilter, 'segmentFilter'> & SegmentFilter & Pick<ClipQuery, 'tracklessOnly'> = {},
  ): { clip: TaggedIndexedClip; segment: KinematicShot }[] {
    return this.transaction('BEGIN', () => {
      const { bbox, availability, tags, tracklessOnly = false } = filters;
      const { clauses, values } = this.clipFilterClauses({ bbox, availability, tags });
      const segment = segmentFilterClauses(filters);
      clauses.push(...segment.clauses);
      values.push(...segment.values);
      const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
      const rows = this.all<SegmentRow & { clip_key: string }>(`
        SELECT segments.clip_key, ${SEGMENT_COLUMNS}
        FROM segments JOIN clips USING (clip_key)
        ${where}
        ORDER BY segments.smoothness DESC, segments.clip_key ASC, segments.start_sec ASC
      `, ...values);

      const clips = this.readTaggedClipsByKey([...new Set(rows.map(({ clip_key }) => clip_key))], tracklessOnly);
      const matchesViewport = bbox === undefined
        ? undefined
        : this.viewportMatcher(bbox, [...clips.values()], tracklessOnly);
      const viewportCache = new Map<string, boolean>();
      const results: { clip: TaggedIndexedClip; segment: KinematicShot }[] = [];
      for (const row of rows) {
        const clip = clips.get(row.clip_key);
        if (clip === undefined) continue;
        if (matchesViewport !== undefined) {
          let matches = viewportCache.get(clip.key);
          if (matches === undefined) {
            matches = matchesViewport(clip);
            viewportCache.set(clip.key, matches);
          }
          if (!matches) continue;
        }
        results.push({ clip, segment: decodeSegment(row) });
      }
      return results;
    });
  }

  commit(
    expectedRevision: number, updates: readonly ClipUpdate[],
    online: readonly string[], offline: readonly string[], removed: readonly string[],
  ): void {
    this.transaction('BEGIN IMMEDIATE', () => {
      if (this.currentIndexRevision() !== expectedRevision) {
        throw new Error('archive index changed during scan, rerun the scan');
      }
      for (const update of updates) this.writeClip(update);
      const setAvailability = this.db.prepare('UPDATE clips SET availability = ? WHERE clip_key = ?');
      for (const key of online) setAvailability.run('online', key);
      for (const key of offline) setAvailability.run('offline', key);
      const remove = this.db.prepare('DELETE FROM clips WHERE clip_key = ?');
      for (const key of removed) remove.run(key);
      if (updates.length + removed.length > 0) this.refreshFlights([...updates.map(({ key }) => key), ...removed]);
      if (updates.length + online.length + offline.length + removed.length > 0) {
        this.bumpIndexRevision();
      }
    });
  }

  removeClipsUnder(root: string): number {
    return this.transaction('BEGIN IMMEDIATE', () => {
      const rows = this.all<{ clip_key: string; clip_path: string | null }>(`
        SELECT clip_key, json_extract(trackless_record_json, '$.path') AS clip_path FROM clips
      `);
      const matched = rows
        .filter((row) => typeof row.clip_path === 'string' && isWithinRoot(root, row.clip_path))
        .map((row) => row.clip_key);
      if (matched.length === 0) return 0;
      const remove = this.db.prepare('DELETE FROM clips WHERE clip_key = ?');
      for (const key of matched) remove.run(key);
      this.refreshFlights(matched);
      this.bumpIndexRevision();
      return matched.length;
    });
  }

  pruneOffline(): number {
    return this.transaction('BEGIN IMMEDIATE', () => {
      const removed = this.all<{ clip_key: string }>("DELETE FROM clips WHERE availability = 'offline' RETURNING clip_key");
      const count = removed.length;
      if (count === 0) return 0;
      this.refreshFlights(removed.map(({ clip_key }) => clip_key));
      this.bumpIndexRevision();
      return count;
    });
  }

  // Metadata edits leave index_revision alone so they don't invalidate in-flight scans.
  private bumpRevision(): void {
    this.db.exec('UPDATE archive_revision SET revision = revision + 1');
  }

  private bumpIndexRevision(): void {
    this.db.exec('UPDATE archive_revision SET revision = revision + 1, index_revision = index_revision + 1');
  }

  private clipFilterClauses(
    { bbox, availability, mediaType, segmentFilter, tags, flightIds, clipKeys, includeArcs = false }: Omit<ClipQuery, 'overviewOnly' | 'tracklessOnly'>,
  ): { clauses: string[]; values: SQLInputValue[] } {
    const { clauses, values } = clipAttributeClauses({ availability, mediaType });
    if (flightIds !== undefined) {
      clauses.push('clips.clip_key IN (SELECT clip_key FROM clip_flights WHERE flight_id IN (SELECT value FROM json_each(?)))');
      values.push(JSON.stringify(flightIds));
    }
    if (clipKeys !== undefined) {
      clauses.push('clips.clip_key IN (SELECT value FROM json_each(?))');
      values.push(JSON.stringify(clipKeys));
    }
    if (bbox !== undefined) {
      const ranges = longitudeRanges(bbox);
      const longitude = ranges.map(() => '(clips.min_lon <= ? AND clips.max_lon >= ?)').join(' OR ');
      const latitude = 'clips.min_lat <= ? AND clips.max_lat >= ?';
      if (includeArcs) {
        // An arc's length in degrees is at most the latitude difference plus the
        // longitude span. An excursion beyond either latitude endpoint adds
        // twice its height to that lower bound, so half the span covers it.
        // Wider raw longitude ranges may span the antimeridian or contain a pole-crossing arc.
        clauses.push(`(clips.max_lon - clips.min_lon >= 180 OR (
          clips.min_lat - (clips.max_lon - clips.min_lon) / 2 <= ? AND clips.max_lat + (clips.max_lon - clips.min_lon) / 2 >= ?
          AND (${longitude})
        ))`);
      } else {
        clauses.push(`(${latitude}) AND (clips.max_lon - clips.min_lon > 180 OR (${longitude}))`);
      }
      values.push(bbox.maxLat, bbox.minLat, ...ranges.flatMap(([west, east]) => [east, west]));
    }
    const segment = segmentFilterClauses(segmentFilter ?? {});
    if (segment.clauses.length > 0) {
      const segmentClauses = ['segments.clip_key = clips.clip_key', ...segment.clauses];
      clauses.push(`EXISTS (SELECT 1 FROM segments WHERE ${segmentClauses.join(' AND ')})`);
      values.push(...segment.values);
    }
    const tagged = clipAttributeClauses({ tags });
    clauses.push(...tagged.clauses);
    values.push(...tagged.values);
    return { clauses, values };
  }

  private selectClips({ overviewOnly = false, tracklessOnly = false, ...filter }: ClipQuery): IndexedFlightClip[] {
    const { clauses, values } = this.clipFilterClauses(filter);
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const flightColumns = 'clip_flights.flight_id, clip_flights.flight_order, clip_flights.split_from_key';
    const columns = overviewOnly
      ? `${TRACKLESS_CLIP_COLUMNS}, clips.overview_json, ${flightColumns}`
      : tracklessOnly ? `${TRACKLESS_CLIP_COLUMNS}, ${flightColumns}` : '*';
    const sql = `
      SELECT ${columns}, ${CLIP_TAGS_COLUMN} FROM clips JOIN clip_flights USING (clip_key) ${where} ORDER BY clip_key
    `;
    return overviewOnly
      ? this.all<FlightClipOverviewRow>(sql, ...values).map(decodeClipOverview)
      : this.all<FlightClipRow>(sql, ...values).map(decodeFlightClip);
  }

  readFlightStartTimes(flightIds: readonly string[]): Map<string, string | null> {
    if (flightIds.length === 0) return new Map();
    const rows = this.all<{ flight_id: string; camera_time: string | null }>(`
      SELECT flight_id, json_extract(trackless_record_json, '$.cameraCreationTime') AS camera_time
      FROM clip_flights JOIN clips USING (clip_key)
      WHERE flight_order = 0 AND flight_id IN (SELECT value FROM json_each(?))
    `, JSON.stringify(flightIds));
    return new Map(rows.map(({ flight_id, camera_time }) => [flight_id, camera_time]));
  }

  readFlightNames(flightIds?: readonly string[]): Map<string, string> {
    if (flightIds !== undefined && flightIds.length === 0) return new Map();
    const rows = flightIds === undefined
      ? this.all<{ flight_id: string; name: string }>('SELECT flight_id, name FROM flight_names')
      : this.all<{ flight_id: string; name: string }>(`
          SELECT flight_id, name FROM flight_names
          WHERE flight_id IN (SELECT value FROM json_each(?))
        `, JSON.stringify(flightIds));
    return new Map(rows.map(({ flight_id, name }) => [flight_id, name]));
  }

  setFlightName(flightId: string, name: string | null): string | null {
    const normalized = parseFlightName(name);
    return this.transaction('BEGIN IMMEDIATE', () => {
      const exists = this.get<{ present: number }>(
        'SELECT 1 AS present FROM clip_flights WHERE flight_id = ? LIMIT 1',
        flightId,
      );
      if (!exists) throw new Error(`flight is not indexed: ${flightId}`);
      const existing = this.get<{ name: string }>(
        'SELECT name FROM flight_names WHERE flight_id = ?',
        flightId,
      );
      let changed = false;
      if (normalized === null) {
        if (existing !== undefined) {
          this.statement('DELETE FROM flight_names WHERE flight_id = ?').run(flightId);
          changed = true;
        }
      } else if (existing?.name !== normalized) {
        this.statement(`
          INSERT INTO flight_names (flight_id, name, updated_at) VALUES (?, ?, ?)
          ON CONFLICT (flight_id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at
        `).run(flightId, normalized, Date.now());
        changed = true;
      }
      if (changed) this.bumpRevision();
      return normalized;
    });
  }

  /** Regroup the streams that hold `changedKeys` (every clip when omitted); other memberships cannot change. */
  private refreshFlights(changedKeys?: readonly string[]): void {
    const keys = changedKeys === undefined ? undefined : this.clipKeysInDirectories(changedKeys);
    if (keys?.length === 0) {
      this.pruneOrphanedFlightNames();
      return;
    }
    const filter = keys === undefined ? '' : 'WHERE clip_key IN (SELECT value FROM json_each(?))';
    const params = keys === undefined ? [] : [JSON.stringify(keys)];
    const previousNameRows = this.all<{ clip_key: string; name: string; updated_at: number }>(`
      SELECT clip_flights.clip_key, flight_names.name, flight_names.updated_at
      FROM clip_flights JOIN flight_names USING (flight_id)
      ${keys === undefined ? '' : 'WHERE clip_flights.clip_key IN (SELECT value FROM json_each(?))'}
    `, ...params);
    const previousNamesByClip = new Map(
      previousNameRows.map(({ clip_key, name, updated_at }) => [clip_key, { name, updatedAt: updated_at }]),
    );
    const rows = this.all<FlightInputRow>(`
      SELECT clip.clip_key, clip.size, clip.media_type, clip.camera_time, clip.duration_sec,
        first_fix.lat AS first_lat, first_fix.lon AS first_lon, first_fix.t_sec AS first_t_sec,
        last_fix.lat AS last_lat, last_fix.lon AS last_lon, last_fix.t_sec AS last_t_sec
      FROM (
        SELECT clip_key, size,
          media_type,
          json_extract(trackless_record_json, '$.cameraCreationTime') AS camera_time,
          json_extract(trackless_record_json, '$.video.durationSec') AS duration_sec,
          (SELECT rowid FROM clip_samples WHERE clip_samples.clip_key = clips.clip_key
            ORDER BY segment, sample_index LIMIT 1) AS first_id,
          (SELECT rowid FROM clip_samples WHERE clip_samples.clip_key = clips.clip_key
            ORDER BY segment DESC, sample_index DESC LIMIT 1) AS last_id
        FROM clips ${filter}
      ) AS clip
      LEFT JOIN clip_samples AS first_fix ON first_fix.rowid = clip.first_id
      LEFT JOIN clip_samples AS last_fix ON last_fix.rowid = clip.last_id
      ORDER BY clip.clip_key
    `, ...params);
    const memberships = groupFlights(rows.map((row) => ({
      key: row.clip_key, size: row.size, mediaType: row.media_type,
      startMs: row.camera_time === null ? null : zonedTimeMs(row.camera_time),
      durationSec: row.duration_sec,
      firstFix: row.first_lat === null ? undefined : { lat: row.first_lat, lon: row.first_lon!, tSec: row.first_t_sec! },
      lastFix: row.last_lat === null ? undefined : { lat: row.last_lat, lon: row.last_lon!, tSec: row.last_t_sec! },
    })));
    if (keys === undefined) this.db.exec('DELETE FROM clip_flights');
    else this.db.prepare('DELETE FROM clip_flights WHERE clip_key IN (SELECT value FROM json_each(?))').run(params[0]);
    const add = this.db.prepare('INSERT INTO clip_flights VALUES (?, ?, ?, ?)');
    for (const { key, flightId, order, splitFromKey } of memberships) add.run(key, flightId, order, splitFromKey);
    if (previousNamesByClip.size > 0) {
      this.inheritFlightNames(memberships, previousNamesByClip);
    }
    this.pruneOrphanedFlightNames();
  }

  private inheritFlightNames(
    memberships: readonly FlightMembership[],
    previousNamesByClip: ReadonlyMap<string, { name: string; updatedAt: number }>,
  ): void {
    const byFlight = new Map<string, FlightMembership[]>();
    for (const membership of memberships) {
      const list = byFlight.get(membership.flightId);
      if (list) list.push(membership);
      else byFlight.set(membership.flightId, [membership]);
    }
    const existingIds = new Set(this.readFlightNames([...byFlight.keys()]).keys());
    const insertName = this.statement(
      'INSERT OR IGNORE INTO flight_names (flight_id, name, updated_at) VALUES (?, ?, ?)',
    );
    for (const [flightId, members] of byFlight) {
      if (existingIds.has(flightId)) continue;
      members.sort((a, b) => a.order - b.order);
      for (const member of members) {
        const inherited = previousNamesByClip.get(member.key);
        if (inherited) {
          insertName.run(flightId, inherited.name, inherited.updatedAt);
          break;
        }
      }
    }
  }

  private pruneOrphanedFlightNames(): void {
    this.db.exec(`
      DELETE FROM flight_names
      WHERE NOT EXISTS (SELECT 1 FROM clip_flights WHERE clip_flights.flight_id = flight_names.flight_id)
    `);
  }

  /** Flight streams never span directories (`groupFlights` partitions by `path.dirname`). */
  private clipKeysInDirectories(changedKeys: readonly string[]): string[] {
    const directories = new Set(changedKeys.map((key) => path.dirname(key)));
    const bounds = [...directories].map((directory) => [directory, prefixUpperBound(directory)] as const);
    // Bare and `./` keys share the `.` directory without sharing a key prefix.
    const scanAll = directories.has('.') || changedKeys.some((key) => !key.startsWith(path.dirname(key))) ||
      bounds.some(([, upper]) => upper === null);
    const candidates = scanAll
      ? this.all<{ clip_key: string }>('SELECT clip_key FROM clips')
      : bounds.flatMap(([lower, upper]) => this.all<{ clip_key: string }>(
        'SELECT clip_key FROM clips WHERE clip_key >= ? AND clip_key < ?', lower, upper,
      ));
    return [...new Set(candidates.map(({ clip_key }) => clip_key))]
      .filter((key) => directories.has(path.dirname(key)))
      .sort();
  }

  private all<T>(sql: string, ...params: SQLInputValue[]): T[] {
    return allRows<T>(this.statement(sql), ...params);
  }

  private get<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
    return getRow<T>(this.statement(sql), ...params);
  }

  private statement(sql: string): StatementSync {
    let statement = this.statements.get(sql);
    if (!statement) {
      statement = this.db.prepare(sql);
      this.statements.set(sql, statement);
    }
    return statement;
  }

  private transaction<T>(begin: 'BEGIN' | 'BEGIN IMMEDIATE', body: () => T): T {
    this.db.exec(begin);
    try {
      const result = body();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private writeClip({ key, availability, fingerprint, record, overview, samples, gaze, segments }: ClipUpdate): void {
    const { size, mtimeMs, srtSize, srtMtimeMs, schemaVersion } = fingerprint;
    const bbox = record.bbox;
    const segmentsIndexed = segments !== undefined ? 1 : 0;
    const mediaType: MediaType = record.mediaType ?? DEFAULT_MEDIA_TYPE;
    this.statement(`
      INSERT INTO clips (
        clip_key, availability, size, mtime_ms, srt_size, srt_mtime_ms, schema_version,
        min_lat, min_lon, max_lat, max_lon, record_json, overview_json, segments_indexed, media_type
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (clip_key) DO UPDATE SET
        availability = excluded.availability,
        size = excluded.size, mtime_ms = excluded.mtime_ms,
        srt_size = excluded.srt_size, srt_mtime_ms = excluded.srt_mtime_ms,
        schema_version = excluded.schema_version,
        min_lat = excluded.min_lat, min_lon = excluded.min_lon,
        max_lat = excluded.max_lat, max_lon = excluded.max_lon,
        record_json = excluded.record_json, overview_json = excluded.overview_json,
        segments_indexed = excluded.segments_indexed,
        media_type = excluded.media_type
    `).run(
      key, availability, size, mtimeMs, srtSize, srtMtimeMs, schemaVersion,
      bbox?.minLat ?? null, bbox?.minLon ?? null, bbox?.maxLat ?? null, bbox?.maxLon ?? null,
      JSON.stringify({ ...record, mediaType }), JSON.stringify(overview), segmentsIndexed, mediaType,
    );
    this.statement('DELETE FROM clip_samples WHERE clip_key = ?').run(key);
    this.writeGaze(key, gaze);
    this.writeSegments(key, segments);
    const add = this.statement('INSERT INTO clip_samples VALUES (?, ?, ?, ?, ?, ?)');
    for (const [index, sample] of samples.entries()) {
      add.run(key, sample.segment, index, sample.tSec, sample.lat, sample.lon);
    }
  }

  private writeGaze(key: string, gaze: GazeSample[] | undefined): void {
    this.statement('DELETE FROM clip_gaze WHERE clip_key = ?').run(key);
    if (!gaze) return;
    const bbox = gazeBbox(gaze);
    this.statement(
      'INSERT INTO clip_gaze (clip_key, min_lat, max_lat, min_lon, max_lon, samples_json, camera_indexed) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(
      key, bbox?.minLat ?? null, bbox?.maxLat ?? null, bbox?.minLon ?? null, bbox?.maxLon ?? null,
      JSON.stringify(gaze), 1,
    );
  }

  private writeSegments(key: string, segments: readonly KinematicShot[] | undefined): void {
    this.statement('DELETE FROM segments WHERE clip_key = ?').run(key);
    if (!segments) return;
    const add = this.statement(`
      INSERT INTO segments (
        clip_key, segment_index, segment_type, start_sec, end_sec, duration_sec,
        smoothness, exposure_stable, mean_speed_mps, mean_yaw_rate_deg_per_sec
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const [index, segment] of segments.entries()) {
      add.run(
        key, index, segment.type, segment.startSec, segment.endSec, segment.durationSec,
        segment.smoothness, segment.exposureStable ? 1 : 0,
        segment.meanSpeedMps, segment.meanYawRateDegPerSec,
      );
    }
  }
}

export function withArchiveStore<T>(db: string, run: (store: ArchiveStore) => T): T {
  const store = new ArchiveStore(db);
  try {
    return run(store);
  } finally {
    store.close();
  }
}

/** An archive database path, or an already-open store that the caller keeps open. */
export type ArchiveSource = string | ArchiveStore;

/** Runs against `source` when it is an open store; otherwise opens and closes a store for the call. */
export function withArchiveSource<T>(source: ArchiveSource, run: (store: ArchiveStore) => T): T {
  return source instanceof ArchiveStore ? run(source) : withArchiveStore(source, run);
}

export async function withArchiveSourceAsync<T>(
  source: ArchiveSource, run: (store: ArchiveStore) => Promise<T>,
): Promise<T> {
  return source instanceof ArchiveStore ? run(source) : withArchiveStoreAsync(source, run);
}

export async function withArchiveStoreAsync<T>(db: string, run: (store: ArchiveStore) => Promise<T>): Promise<T> {
  const store = new ArchiveStore(db);
  try {
    return await run(store);
  } finally {
    store.close();
  }
}
