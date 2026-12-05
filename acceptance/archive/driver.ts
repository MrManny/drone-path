import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { NearHit } from 'drone-path-archive/query';
import { decimateSegments, sampleSegments, summarizeTrack } from 'drone-path-archive/scan-track';
import type { ScanPoint } from 'drone-path-archive/scan-track';
import { serializeSharpnessSettings, sharpnessFingerprintKey } from 'drone-path-archive/sharpness';
import { CLIP_FINGERPRINT_VERSION, withArchiveStore } from 'drone-path-archive/store';
import type { ClipUpdate } from 'drone-path-archive/store';
import { SHARPNESS_ANALYZER_METHOD, SHARPNESS_ANALYZER_VERSION } from 'drone-path-core/sharpness';
import { segmentFlightShots } from 'drone-path-core/shot-segmentation';

import { resolveLocation, resolveRoute, routeToTrackRecords } from '../shared/locations.js';
import { REPO_ROOT } from '../shared/paths.js';

const CLI_ENTRY = path.join(REPO_ROOT, 'packages', 'cli', 'bin', 'drone-path.mjs');
const SEEDED_FILE_SIZE = 1024;

export interface SeededRecordingSpec {
  recording: string;
  route: string;
  availability?: 'online' | 'offline';
  cameraTime?: string;
  fileSize?: number;
}

export interface CliOutcome {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface ArchiveSearchOutcome extends CliOutcome {
  hits: NearHit[];
}

export interface ArchiveExportOutcome extends CliOutcome {
  outputPath: string;
}

interface Workspace {
  tmpRoot: string;
  dbPath: string;
  workDir: string;
}

interface SeededClip {
  key: string;
  size: number;
  mtimeMs: number;
}

// Splits a command line on whitespace, keeping double-quoted arguments together.
export function splitCommandLine(command: string): string[] {
  const args: string[] = [];
  for (const match of command.matchAll(/"([^"]*)"|(\S+)/gu)) args.push(match[1] ?? match[2]);
  return args;
}

export class ArchiveCliDriver {
  private workspace: Workspace | null = null;
  private readonly seededClips = new Map<string, SeededClip>();

  private ensureInitialized(): Workspace {
    if (this.workspace === null) {
      const tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dronepath-acc-archive-')));
      const workDir = path.join(tmpRoot, 'recordings');
      fs.mkdirSync(workDir, { recursive: true });
      this.workspace = { tmpRoot, dbPath: path.join(tmpRoot, 'archive.sqlite'), workDir };
    }
    return this.workspace;
  }

  seedRecordings(entries: readonly SeededRecordingSpec[]): void {
    const { dbPath, workDir } = this.ensureInitialized();

    const baseTimeMs = Date.parse('2026-06-15T10:00:00Z');
    const updates: ClipUpdate[] = entries.map((entry, index) => {
      const filePath = path.join(workDir, entry.recording);
      const route = resolveRoute(entry.route);
      const trackRecords = routeToTrackRecords(route);
      const segments: ScanPoint[][] = [];
      const summary = summarizeTrack(trackRecords, (rawSegments) => {
        segments.push(...rawSegments);
      });
      const durationSec = route.at(-1)?.tSec ?? 0;
      const cameraTimeMs = entry.cameraTime === undefined ? baseTimeMs + index * 60_000 : Date.parse(entry.cameraTime);
      if (!Number.isFinite(cameraTimeMs)) throw new Error(`invalid camera time '${entry.cameraTime}'`);
      const mtimeMs = cameraTimeMs;
      const cameraCreationTime = new Date(cameraTimeMs).toISOString();
      const size = entry.fileSize ?? SEEDED_FILE_SIZE;
      const key = process.platform === 'win32' ? filePath.toLowerCase() : filePath;
      this.seededClips.set(entry.recording, { key, size, mtimeMs });

      return {
        key,
        availability: entry.availability ?? 'online',
        samples: sampleSegments(segments),
        overview: decimateSegments(segments, 60, 9),
        segments: segmentFlightShots(trackRecords),
        fingerprint: {
          size,
          mtimeMs,
          srtSize: 256,
          srtMtimeMs: mtimeMs,
          schemaVersion: CLIP_FINGERPRINT_VERSION,
        },
        record: {
          path: filePath,
          size,
          mtimeMs,
          status: summary.fixCount > 0 ? 'ok' : 'no-gps',
          video: {
            fps: { num: 30, den: 1, value: 30, str: '30' },
            frames: Math.max(1, Math.round(durationSec * 30)),
            width: 1920,
            height: 1080,
            durationSec,
          },
          cameraCreationTime,
          telemetry: {
            source: 'srt',
            method: 'srt-cues',
            fixCount: summary.fixCount,
            noLock: 0,
            trackDistanceM: summary.trackDistanceM,
          },
          bbox: summary.bbox,
          track: summary.track,
          error: null,
        },
      };
    });

    withArchiveStore(dbPath, (store) => {
      store.commit(0, updates, [], [], []);
    });
  }

  seedSharpnessRun(recording: string, sampleCount: number): void {
    const { dbPath } = this.ensureInitialized();
    const clip = this.seededClips.get(recording);
    if (!clip) throw new Error(`recording '${recording}' is not seeded in the archive`);
    const stride = 30;
    withArchiveStore(dbPath, (store) => {
      store.saveSharpnessRun({
        clipKey: clip.key,
        fingerprintKey: sharpnessFingerprintKey(clip.size, clip.mtimeMs),
        method: SHARPNESS_ANALYZER_METHOD,
        version: SHARPNESS_ANALYZER_VERSION,
        settingsJson: serializeSharpnessSettings({ mode: 'sampled', stride, analysisWidth: 640, minEdgeCoverage: 0.002 }),
        samples: Array.from({ length: sampleCount }, (_, index) => ({
          frameIndex: index * stride,
          tSec: index,
          sharpnessScore: 40 + index,
          edgeCoverage: 0.01,
        })),
      });
    });
  }

  createFile(fileName: string, content: string): void {
    fs.writeFileSync(this.outputPath(fileName), content);
  }

  outputPath(fileName: string): string {
    return path.resolve(this.ensureInitialized().workDir, fileName);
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

  /**
   * Runs `drone-path archive <command>` against the seeded archive from the recordings folder, so
   * recording names and relative output files resolve there. Paths under that folder are reported
   * relative to it in stdout and stderr.
   */
  runArchiveCommand(command: string): CliOutcome {
    const { dbPath, workDir } = this.ensureInitialized();
    const args = splitCommandLine(command);
    if (args.length === 0) throw new Error('expected an archive subcommand');
    const outcome = this.runCli(`archive ${args[0]}`, ['archive', ...args, '--archive-db', dbPath]);
    const prefix = workDir + path.sep;
    return {
      exitCode: outcome.exitCode,
      stdout: outcome.stdout.replaceAll(prefix, ''),
      stderr: outcome.stderr.replaceAll(prefix, ''),
    };
  }

  private runCli(label: string, args: readonly string[]): CliOutcome {
    const { tmpRoot, workDir } = this.ensureInitialized();
    const dataDir = path.join(tmpRoot, 'xdg-data');
    const cacheDir = path.join(tmpRoot, 'xdg-cache');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(cacheDir, { recursive: true });

    const result = spawnSync(process.execPath, [CLI_ENTRY, ...args], {
      cwd: workDir,
      encoding: 'utf8',
      env: {
        ...process.env,
        HOME: tmpRoot,
        USERPROFILE: tmpRoot,
        XDG_DATA_HOME: dataDir,
        XDG_CACHE_HOME: cacheDir,
        LOCALAPPDATA: cacheDir,
      },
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
    if (this.workspace !== null) {
      fs.rmSync(this.workspace.tmpRoot, { recursive: true, force: true });
      this.workspace = null;
    }
    this.seededClips.clear();
  }
}
