import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { sampleGaze } from 'drone-path-archive/gaze';
import type { ArchiveAvailability, NearHit, PointShotMatch, ShotsAtPointSort } from 'drone-path-archive/query';
import type { MediaType, ScanRecord } from 'drone-path-archive/scanner';
import { decimateSegments, sampleSegments, summarizeTrack } from 'drone-path-archive/scan-track';
import type { ScanPoint } from 'drone-path-archive/scan-track';
import { serializeSharpnessSettings, sharpnessFingerprintKey } from 'drone-path-archive/sharpness';
import { archiveClipKey, CLIP_FINGERPRINT_VERSION, withArchiveStore } from 'drone-path-archive/store';
import type { ClipUpdate } from 'drone-path-archive/store';
import {
  DEFAULT_MIN_EDGE_COVERAGE,
  SHARPNESS_ANALYSIS_WIDTH,
  SHARPNESS_ANALYZER_METHOD,
  SHARPNESS_ANALYZER_VERSION,
} from 'drone-path-core/sharpness';
import type { ClipSharpnessSample } from 'drone-path-core/sharpness';
import { segmentFlightShots } from 'drone-path-core/shot-segmentation';
import type { KinematicShot } from 'drone-path-core/shot-segmentation';
import type { TrackRecord } from 'drone-path-core/track';

import { resolveLocation, resolveRoute, routeToTrackRecords } from '../shared/locations.js';
import { REPO_ROOT } from '../shared/paths.js';
import { SEEDED_FPS, seededClipTimeMs } from '../shared/seeded-timeline.js';

import { RecordingMediaFolder } from './media.js';
import type { CamMetaContent, SrtContent } from './media.js';

export const CLI_ENTRY = path.join(REPO_ROOT, 'packages', 'cli', 'bin', 'drone-path.mjs');
const SEEDED_FILE_SIZE = 1024;
const SEEDED_SRT_SIZE = 256;
const SEEDED_VIDEO_WIDTH = 1920;
const SEEDED_VIDEO_HEIGHT = 1080;
const SEEDED_OVERVIEW_MAX_POINTS = 60;
const SEEDED_OVERVIEW_ZOOM = 9;
// Bounds a render that unexpectedly gets past telemetry loading and goes on to fetch tiles offline.
export const RENDER_TIMEOUT_MS = 120_000;

export interface SeededRecordingSpec {
  recording: string;
  route: string;
  availability?: 'online' | 'offline';
  cameraTime?: string;
  fileSize?: number;
  mediaType?: MediaType;
  tags?: readonly string[];
}

export interface CliRunOptions {
  timeoutMs?: number;
  /** Variables layered over the isolated per-user environment. */
  extraEnv?: NodeJS.ProcessEnv;
}

export interface CliOutcome {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface ArchiveSearchOutcome extends CliOutcome {
  hits: NearHit[];
}

export interface ArchiveShotsAtOutcome extends CliOutcome {
  shots: PointShotMatch[];
}

export interface ArchiveExportOutcome extends CliOutcome {
  outputPath: string;
}

export interface ArchiveScanOutcome extends CliOutcome {
  records: ScanRecord[];
}

export interface RenderOutcome extends CliOutcome {
  videoPath: string;
}

/** Where a spawned CLI process finds the seeded archive, with an isolated per-user environment. */
export interface ArchiveCliLaunch {
  dbPath: string;
  recordingsDir: string;
  env: NodeJS.ProcessEnv;
}

// Splits a command line on whitespace, keeping double-quoted arguments together.
export function splitCommandLine(command: string): string[] {
  const args: string[] = [];
  for (const match of command.matchAll(/"([^"]*)"|(\S+)/gu)) args.push(match[1] ?? match[2]);
  return args;
}

// Route-seeded clips stand in for SRT-backed recordings, camera tracks for CAM-meta recordings with
// gaze; everything else matches what the scanner would index for a 1080p30 clip.
interface SeededClipSource {
  availability: ArchiveAvailability;
  cameraTimeMs: number;
  size: number;
  mediaType?: MediaType;
  telemetry: Pick<NonNullable<ScanRecord['telemetry']>, 'source' | 'method'>;
  srtSize: number | null;
  includeGaze: boolean;
}

function buildSeededClip(filePath: string, trackRecords: readonly TrackRecord[], source: SeededClipSource): ClipUpdate {
  const { availability, cameraTimeMs, size, srtSize } = source;
  const mediaType = source.mediaType ?? 'video';
  const segments: ScanPoint[][] = [];
  const summary = summarizeTrack(trackRecords, (rawSegments) => {
    segments.push(...rawSegments);
  });
  const durationSec = trackRecords.at(-1)?.tSec ?? 0;
  return {
    key: archiveClipKey(filePath),
    availability,
    samples: sampleSegments(segments),
    overview: decimateSegments(segments, SEEDED_OVERVIEW_MAX_POINTS, SEEDED_OVERVIEW_ZOOM),
    ...(source.includeGaze ? { gaze: sampleGaze(trackRecords) } : {}),
    segments: mediaType === 'photo' ? [] : segmentFlightShots(trackRecords),
    fingerprint: {
      size,
      mtimeMs: cameraTimeMs,
      srtSize,
      srtMtimeMs: srtSize === null ? null : cameraTimeMs,
      schemaVersion: CLIP_FINGERPRINT_VERSION,
    },
    record: {
      path: filePath,
      mediaType,
      size,
      mtimeMs: cameraTimeMs,
      status: summary.fixCount > 0 ? 'ok' : 'no-gps',
      video: mediaType === 'photo'
        ? null
        : {
            fps: { num: SEEDED_FPS, den: 1, value: SEEDED_FPS, str: String(SEEDED_FPS) },
            frames: Math.max(1, Math.round(durationSec * SEEDED_FPS)),
            width: SEEDED_VIDEO_WIDTH,
            height: SEEDED_VIDEO_HEIGHT,
            durationSec,
          },
      ...(mediaType === 'photo'
        ? {
            photo: {
              altAbs: 300,
              altRel: 50,
              gimbalYawDeg: 0,
              gimbalPitchDeg: -90,
              gimbalRollDeg: 0,
            },
          }
        : {}),
      cameraCreationTime: new Date(cameraTimeMs).toISOString(),
      telemetry: {
        ...source.telemetry,
        fixCount: summary.fixCount,
        noLock: 0,
        trackDistanceM: summary.trackDistanceM,
      },
      bbox: summary.bbox,
      track: summary.track,
      error: null,
    },
  };
}

export class ArchiveCliDriver {
  private tmpRoot: string | null = null;
  private dbPath: string | null = null;
  private media: RecordingMediaFolder | null = null;
  private readonly seeded = new Map<string, ClipUpdate>();


  private ensureInitialized(): { tmpRoot: string; dbPath: string; recordingsDir: string } {
    if (this.tmpRoot === null || this.dbPath === null) {
      this.tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dronepath-acc-archive-')));
      this.dbPath = path.join(this.tmpRoot, 'archive.sqlite');
    }
    const recordingsDir = path.join(this.tmpRoot, 'recordings');
    fs.mkdirSync(recordingsDir, { recursive: true });
    return { tmpRoot: this.tmpRoot, dbPath: this.dbPath, recordingsDir };
  }

  seedRecordings(entries: readonly SeededRecordingSpec[]): void {
    const { dbPath, recordingsDir } = this.ensureInitialized();

    const updates: ClipUpdate[] = entries.map((entry, index) => {
      const cameraTimeMs = entry.cameraTime === undefined ? seededClipTimeMs(index) : Date.parse(entry.cameraTime);
      if (!Number.isFinite(cameraTimeMs)) throw new Error(`invalid camera time '${entry.cameraTime}'`);
      const mediaType = entry.mediaType ?? 'video';
      const routeRecords = routeToTrackRecords(resolveRoute(entry.route));
      const trackRecords = mediaType === 'photo' ? routeRecords.slice(0, 1) : routeRecords;
      return buildSeededClip(path.join(recordingsDir, entry.recording), trackRecords, {
        availability: entry.availability ?? 'online',
        cameraTimeMs,
        size: entry.fileSize ?? SEEDED_FILE_SIZE,
        mediaType,
        telemetry: mediaType === 'photo'
          ? { source: 'xmp', method: 'photo-xmp' }
          : { source: 'srt', method: 'srt-cues' },
        srtSize: mediaType === 'photo' ? null : SEEDED_SRT_SIZE,
        includeGaze: false,
      });
    });

    withArchiveStore(dbPath, (store) => {
      store.commit(store.snapshot().revision, updates, [], [], []);
      for (const [index, entry] of entries.entries()) {
        if (entry.tags && entry.tags.length > 0) {
          store.updateClipTags(updates[index].key, 'add', entry.tags);
        }
      }
    });
    for (const [index, entry] of entries.entries()) {
      this.seeded.set(entry.recording, updates[index]);
    }
  }

  seedCameraTrackRecording(
    recording: string,
    trackRecords: readonly TrackRecord[],
    availability: ArchiveAvailability = 'online',
    cameraTimeOffsetIndex = this.seeded.size,
  ): void {
    const { dbPath, recordingsDir } = this.ensureInitialized();
    const update = buildSeededClip(path.join(recordingsDir, recording), trackRecords, {
      availability,
      cameraTimeMs: seededClipTimeMs(cameraTimeOffsetIndex),
      size: SEEDED_FILE_SIZE,
      telemetry: { source: 'cammeta', method: 'dvtm-packets' },
      srtSize: null,
      includeGaze: true,
    });
    withArchiveStore(dbPath, (store) => {
      store.commit(store.snapshot().revision, [update], [], [], []);
    });
    this.seeded.set(recording, update);
  }

  setSeededAvailability(availability: ArchiveAvailability): void {
    const { dbPath } = this.ensureInitialized();
    const keys = [...this.seeded.values()].map((clip) => clip.key);
    withArchiveStore(dbPath, (store) => {
      store.commit(
        store.snapshot().revision,
        [],
        availability === 'online' ? keys : [],
        availability === 'offline' ? keys : [],
        [],
      );
    });
    for (const [name, clip] of this.seeded) {
      this.seeded.set(name, { ...clip, availability });
    }
  }

  seedShotSegments(recording: string, segments: readonly KinematicShot[]): void {
    const { dbPath } = this.ensureInitialized();
    const update: ClipUpdate = { ...this.seededClip(recording), segments: [...segments] };
    withArchiveStore(dbPath, (store) => {
      store.commit(store.snapshot().revision, [update], [], [], []);
    });
    this.seeded.set(recording, update);
  }

  seedSharpnessTimeline(recording: string, samples: readonly ClipSharpnessSample[]): void {
    const { dbPath } = this.ensureInitialized();
    const { key, fingerprint } = this.seededClip(recording);
    withArchiveStore(dbPath, (store) => {
      store.saveSharpnessRun({
        clipKey: key,
        fingerprintKey: sharpnessFingerprintKey(fingerprint.size, fingerprint.mtimeMs),
        method: SHARPNESS_ANALYZER_METHOD,
        version: SHARPNESS_ANALYZER_VERSION,
        settingsJson: serializeSharpnessSettings({
          mode: 'sampled',
          stride: 30,
          analysisWidth: SHARPNESS_ANALYSIS_WIDTH,
          minEdgeCoverage: DEFAULT_MIN_EDGE_COVERAGE,
        }),
        samples,
      });
    });
  }

  private seededClip(recording: string): ClipUpdate {
    const update = this.seeded.get(recording);
    if (!update) {
      throw new Error(`recording '${recording}' has not been seeded into the archive`);
    }
    return update;
  }

  indexedRecordingPath(clipKey: string): string {
    const key = this.outputPath(clipKey);
    for (const clip of this.seeded.values()) {
      if (clip.key === key) return clip.record.path;
    }
    throw new Error(`archive key '${clipKey}' does not refer to an indexed recording`);
  }

  mcpLaunch(): ArchiveCliLaunch {
    const { tmpRoot, dbPath, recordingsDir } = this.ensureInitialized();
    return { dbPath, recordingsDir, env: this.isolatedEnv(tmpRoot) };
  }

  seedSharpnessRun(recording: string, sampleCount: number): void {
    const stride = 30;
    this.seedSharpnessTimeline(
      recording,
      Array.from({ length: sampleCount }, (_, index) => ({
        frameIndex: index * stride,
        tSec: index,
        sharpnessScore: 40 + index,
        edgeCoverage: 0.01,
      })),
    );
  }

  createFile(fileName: string, content: string): void {
    fs.writeFileSync(this.outputPath(fileName), content);
  }

  outputPath(fileName: string): string {
    return path.resolve(this.ensureInitialized().recordingsDir, fileName);
  }

  searchNear(locationName: string, radiusM: number): ArchiveSearchOutcome {
    const { dbPath } = this.ensureInitialized();
    const { lat, lon } = resolveLocation(locationName);
    const outcome = this.runCli('archive near', [
      'archive',
      'near',
      `${lat},${lon}`,
      '--radius',
      String(radiusM),
      '--archive-db',
      dbPath,
      '--json',
    ]);
    const hits = outcome.exitCode === 0 ? (JSON.parse(outcome.stdout) as NearHit[]) : [];
    return { ...outcome, hits };
  }

  shotsAt(
    locationName: string,
    options: { minDurationSec?: number; sortBy?: ShotsAtPointSort } = {},
  ): ArchiveShotsAtOutcome {
    const { dbPath } = this.ensureInitialized();
    const { lat, lon } = resolveLocation(locationName);
    const args = ['archive', 'shots-at', `${lat},${lon}`];
    if (options.minDurationSec !== undefined) {
      args.push('--min-duration', String(options.minDurationSec));
    }
    if (options.sortBy !== undefined) {
      args.push('--sort', options.sortBy);
    }
    args.push('--archive-db', dbPath, '--json');
    const outcome = this.runCli('archive shots-at', args);
    const shots = outcome.exitCode === 0 ? (JSON.parse(outcome.stdout) as PointShotMatch[]) : [];
    return { ...outcome, shots };
  }

  exportTracks(outputFileName: string): ArchiveExportOutcome {
    const { tmpRoot, dbPath } = this.ensureInitialized();
    const outputPath = path.join(tmpRoot, 'exports', outputFileName);
    const outcome = this.runCli('archive export-tracks', [
      'archive',
      'export-tracks',
      outputPath,
      '--archive-db',
      dbPath,
    ]);
    return { ...outcome, outputPath };
  }

  async addRecordingMedia(recording: string, camMeta: CamMetaContent): Promise<void> {
    await this.mediaFolder().addRecording(recording, camMeta);
  }

  addSrtSidecar(recording: string, content: SrtContent): void {
    this.mediaFolder().addSrtSidecar(recording, content);
  }

  scanRecordingMedia(): ArchiveScanOutcome {
    const { dbPath } = this.ensureInitialized();
    const outcome = this.runCli('archive scan', [
      'archive',
      'scan',
      this.mediaFolder().dir,
      '--archive-db',
      dbPath,
      '--json',
      '--fields',
      'all',
    ]);
    const records = outcome.exitCode === 0
      ? outcome.stdout.split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line) as ScanRecord)
      : [];
    return { ...outcome, records };
  }

  renderRecording(recording: string): RenderOutcome {
    const { tmpRoot } = this.ensureInitialized();
    const videoPath = path.join(this.mediaFolder().dir, recording);
    const outcome = this.runCli('render', [videoPath, '--out-dir', path.join(tmpRoot, 'renders')], {
      timeoutMs: RENDER_TIMEOUT_MS,
    });
    return { ...outcome, videoPath };
  }

  private mediaFolder(): RecordingMediaFolder {
    if (this.media === null) {
      const { tmpRoot } = this.ensureInitialized();
      this.media = new RecordingMediaFolder(path.join(tmpRoot, 'media'), path.join(tmpRoot, 'media-templates'));
    }
    return this.media;
  }

  /**
   * Runs `drone-path extract-frame` like an agent harness that carried the archive query's
   * `--archive-db` option over into the extraction call.
   */
  runExtractFrameWithArchiveDb(command: string): CliOutcome {
    const { dbPath, recordingsDir } = this.ensureInitialized();
    const args = splitCommandLine(command);
    const video = path.join(this.mediaFolder().dir, args[0]);
    const outcome = this.runCli('extract-frame', [
      'extract-frame', video, ...args.slice(1), '--archive-db', dbPath,
    ]);
    const prefix = recordingsDir + path.sep;
    return {
      exitCode: outcome.exitCode,
      stdout: outcome.stdout.replaceAll(prefix, ''),
      stderr: outcome.stderr.replaceAll(prefix, ''),
    };
  }

  /**
   * Runs `drone-path archive <command>` against the seeded archive from the recordings folder, so
   * recording names and relative output files resolve there. Paths under that folder are reported
   * relative to it in stdout and stderr.
   */
  runArchiveCommand(command: string): CliOutcome {
    const { dbPath, recordingsDir } = this.ensureInitialized();
    const args = splitCommandLine(command);
    if (args.length === 0) throw new Error('expected an archive subcommand');
    const outcome = this.runCli(`archive ${args[0]}`, ['archive', ...args, '--archive-db', dbPath]);
    const prefix = recordingsDir + path.sep;
    return {
      exitCode: outcome.exitCode,
      stdout: outcome.stdout.replaceAll(prefix, ''),
      stderr: outcome.stderr.replaceAll(prefix, ''),
    };
  }

  private isolatedEnv(tmpRoot: string): NodeJS.ProcessEnv {
    const dataDir = path.join(tmpRoot, 'xdg-data');
    const cacheDir = path.join(tmpRoot, 'xdg-cache');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(cacheDir, { recursive: true });
    return {
      ...process.env,
      HOME: tmpRoot,
      USERPROFILE: tmpRoot,
      XDG_DATA_HOME: dataDir,
      XDG_CACHE_HOME: cacheDir,
      LOCALAPPDATA: cacheDir,
    };
  }

  /** Runs `drone-path <args>` from the recordings folder with an isolated per-user environment. */
  runCli(label: string, args: readonly string[], options: CliRunOptions = {}): CliOutcome {
    const { tmpRoot, recordingsDir } = this.ensureInitialized();
    const result = spawnSync(process.execPath, [CLI_ENTRY, ...args], {
      cwd: recordingsDir,
      encoding: 'utf8',
      timeout: options.timeoutMs,
      env: { ...this.isolatedEnv(tmpRoot), ...options.extraEnv },
    });

    if (result.error) {
      throw new Error(`failed to run CLI ${label}: ${result.error.message}`, {
        cause: result.error,
      });
    }

    return {
      exitCode: result.status ?? 1,
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
    };
  }

  dispose(): void {
    if (this.tmpRoot !== null) {
      fs.rmSync(this.tmpRoot, { recursive: true, force: true });
      this.tmpRoot = null;
      this.dbPath = null;
      this.media = null;
    }
    this.seeded.clear();
  }
}
