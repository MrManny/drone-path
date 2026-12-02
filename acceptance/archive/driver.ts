import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { NearHit } from 'drone-path-archive/query';
import { decimateSegments, sampleSegments, summarizeTrack } from 'drone-path-archive/scan-track';
import type { ScanPoint } from 'drone-path-archive/scan-track';
import { CLIP_FINGERPRINT_VERSION, withArchiveStore } from 'drone-path-archive/store';
import type { ClipUpdate } from 'drone-path-archive/store';

import { resolveLocation, resolveRoute, routeToTrackRecords } from '../shared/locations.js';
import { REPO_ROOT } from '../shared/paths.js';

const CLI_ENTRY = path.join(REPO_ROOT, 'packages', 'cli', 'bin', 'drone-path.mjs');

export interface SeededRecordingSpec {
  recording: string;
  route: string;
  availability?: 'online' | 'offline';
}

export interface ArchiveSearchOutcome {
  exitCode: number;
  stdout: string;
  stderr: string;
  hits: NearHit[];
}

export interface ArchiveExportOutcome {
  exitCode: number;
  stdout: string;
  stderr: string;
  outputPath: string;
}

export class ArchiveCliDriver {
  private tmpRoot: string | null = null;
  private dbPath: string | null = null;

  private ensureInitialized(): { tmpRoot: string; dbPath: string } {
    if (this.tmpRoot === null || this.dbPath === null) {
      this.tmpRoot = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'dronepath-acc-archive-')));
      this.dbPath = path.join(this.tmpRoot, 'archive.sqlite');
    }
    return { tmpRoot: this.tmpRoot, dbPath: this.dbPath };
  }

  seedRecordings(entries: readonly SeededRecordingSpec[]): void {
    const { tmpRoot, dbPath } = this.ensureInitialized();
    const recordingsDir = path.join(tmpRoot, 'recordings');
    fs.mkdirSync(recordingsDir, { recursive: true });

    const baseTimeMs = Date.parse('2026-06-15T10:00:00Z');
    const updates: ClipUpdate[] = entries.map((entry, index) => {
      const filePath = path.join(recordingsDir, entry.recording);
      const route = resolveRoute(entry.route);
      const trackRecords = routeToTrackRecords(route);
      const segments: ScanPoint[][] = [];
      const summary = summarizeTrack(trackRecords, (rawSegments) => {
        segments.push(...rawSegments);
      });
      const durationSec = route.at(-1)?.tSec ?? 0;
      const mtimeMs = baseTimeMs + index * 60_000;
      const cameraCreationTime = new Date(mtimeMs).toISOString();

      return {
        key: process.platform === 'win32' ? filePath.toLowerCase() : filePath,
        availability: entry.availability ?? 'online',
        samples: sampleSegments(segments),
        overview: decimateSegments(segments, 60, 9),
        fingerprint: {
          size: 1024,
          mtimeMs,
          srtSize: 256,
          srtMtimeMs: mtimeMs,
          schemaVersion: CLIP_FINGERPRINT_VERSION,
        },
        record: {
          path: filePath,
          size: 1024,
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

  searchNear(locationName: string, radiusM: number): ArchiveSearchOutcome {
    const { tmpRoot, dbPath } = this.ensureInitialized();
    const { lat, lon } = resolveLocation(locationName);
    const dataDir = path.join(tmpRoot, 'xdg-data');
    const cacheDir = path.join(tmpRoot, 'xdg-cache');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(cacheDir, { recursive: true });

    const result = spawnSync(
      process.execPath,
      [
        CLI_ENTRY,
        'archive',
        'near',
        `${lat},${lon}`,
        '--radius',
        String(radiusM),
        '--archive-db',
        dbPath,
        '--json',
      ],
      {
        cwd: tmpRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          HOME: tmpRoot,
          USERPROFILE: tmpRoot,
          XDG_DATA_HOME: dataDir,
          XDG_CACHE_HOME: cacheDir,
          LOCALAPPDATA: cacheDir,
        },
      },
    );

    if (result.error) {
      throw new Error(`failed to run CLI archive near: ${result.error.message}`, {
        cause: result.error,
      });
    }

    const exitCode = result.status ?? 1;
    const stdout = result.stdout ?? '';
    const stderr = result.stderr ?? '';
    const hits = exitCode === 0 ? (JSON.parse(stdout) as NearHit[]) : [];
    return { exitCode, stdout, stderr, hits };
  }

  exportTracks(outputFileName: string): ArchiveExportOutcome {
    const { tmpRoot, dbPath } = this.ensureInitialized();
    const dataDir = path.join(tmpRoot, 'xdg-data');
    const cacheDir = path.join(tmpRoot, 'xdg-cache');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.mkdirSync(cacheDir, { recursive: true });
    const outputPath = path.join(tmpRoot, 'exports', outputFileName);

    const result = spawnSync(
      process.execPath,
      [CLI_ENTRY, 'archive', 'export-tracks', outputPath, '--archive-db', dbPath],
      {
        cwd: tmpRoot,
        encoding: 'utf8',
        env: {
          ...process.env,
          HOME: tmpRoot,
          USERPROFILE: tmpRoot,
          XDG_DATA_HOME: dataDir,
          XDG_CACHE_HOME: cacheDir,
          LOCALAPPDATA: cacheDir,
        },
      },
    );

    if (result.error) {
      throw new Error(`failed to run CLI archive export-tracks: ${result.error.message}`, {
        cause: result.error,
      });
    }

    return {
      exitCode: result.status ?? 1,
      stdout: result.stdout ?? '',
      stderr: result.stderr ?? '',
      outputPath,
    };
  }

  dispose(): void {
    if (this.tmpRoot !== null) {
      fs.rmSync(this.tmpRoot, { recursive: true, force: true });
      this.tmpRoot = null;
      this.dbPath = null;
    }
  }
}
