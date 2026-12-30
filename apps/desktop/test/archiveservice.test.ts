import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { probeVideo } from 'drone-path-core/ffmpeg';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';
import type { IndexedScanOptions } from 'drone-path-archive/indexed-scan';
import { ARCHIVE_AVAILABILITIES, updateArchiveClipTags } from 'drone-path-archive/query';
import type { ArchiveFlight, NearHit, PointFramingSample, PointShotMatch } from 'drone-path-archive/query';
import type { ScanRecord } from 'drone-path-archive/scanner';
import { serializeSharpnessSettings, sharpnessFingerprintKey } from 'drone-path-archive/sharpness';
import { ARCHIVE_SCHEMA_VERSION, ArchiveStore as RealArchiveStore, CLIP_FINGERPRINT_VERSION, archiveClipKey, withArchiveStore } from 'drone-path-archive/store';
import type { ArchiveStore, ClipUpdate } from 'drone-path-archive/store';
import { SHARPNESS_ANALYZER_METHOD, SHARPNESS_ANALYZER_VERSION } from 'drone-path-core/sharpness';
import type { ShotType } from 'drone-path-core/shot-segmentation';
import type { ArchiveQueryFilters, ArchiveScanProgress } from '../shared/ipc.js';
import { createArchiveService, readArchiveSharpness } from '../src/archiveservice.js';
import type { ArchiveService } from '../src/archiveservice.js';
import { posterIdFor } from '../src/archiveposters.js';
import type { PosterRegistration } from '../src/archiveposters.js';
import { addArchiveRoot, emptyAppState, removeArchiveRoot } from '../src/appstate.js';
import { cleanupTmpDirs, probeFixture, SRT_SAMPLE, tmpDir } from '../../../test/fixtures/core.js';

vi.mock('drone-path-core/ffmpeg', { spy: true });

const mockedProbe = vi.mocked(probeVideo);

const openServices: ArchiveService[] = [];

function createTrackedArchiveService(options: Parameters<typeof createArchiveService>[0]): ArchiveService {
  const service = createArchiveService(options);
  openServices.push(service);
  return service;
}

beforeEach(() => {
  mockedProbe.mockReset().mockResolvedValue(probeFixture({ camMeta: null }));
});

afterEach(() => {
  for (const service of openServices.splice(0)) {
    service.close?.();
  }
  cleanupTmpDirs();
});

const TOOLS: FfmpegToolPaths = { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' };

describe('archive tags', () => {
  it('reports changes from desktop edits and another archive client by revision', async () => {
    const root = fs.realpathSync(tmpDir());
    const dbPath = path.join(tmpDir(), 'archive.sqlite');
    const clip = path.join(root, 'flight.mp4');
    fs.writeFileSync(clip, 'video');
    const service = createTrackedArchiveService({
      getRoots: () => [root],
      addRootState: () => [root],
      removeRootState: () => [],
      deps: { dbPath, getTools: async () => TOOLS },
    });
    await service.scan();
    const initial = service.tagState();
    expect(initial.suggestions).toEqual([]);
    expect(service.tagState(initial.revision)).toEqual({ revision: initial.revision });

    service.editTag({ path: clip, operation: 'add', tag: '  Castle  ' });
    expect(service.tagState(initial.revision)).toEqual({ revision: initial.revision + 1, suggestions: ['Castle'] });
    expect(service.query().flights[0].clips[0].tags).toEqual(['Castle']);

    updateArchiveClipTags(dbPath, clip, 'add', ['Scout']);
    service.editTag({ path: clip, operation: 'remove', tag: 'CASTLE' });
    expect(service.tagState(initial.revision + 1)).toEqual({ revision: initial.revision + 3, suggestions: ['Scout'] });
    expect(service.query().flights[0].clips[0].tags).toEqual(['Scout']);
    expect(() => service.editTag({ path: clip, operation: 'add', tag: ' ' })).toThrow();
    expect(service.tagState(initial.revision + 3)).toEqual({ revision: initial.revision + 3 });

    const flightId = service.query().flights[0].flightId;
    expect(service.setFlightName({ flightId, name: '  Hochosterwitz Castle  ' })).toBe('Hochosterwitz Castle');
    expect(service.query().flights[0].name).toBe('Hochosterwitz Castle');
    expect(service.setFlightName({ flightId, name: '   ' })).toBeNull();
    expect(service.query().flights[0].name).toBeUndefined();
    expect(() => service.setFlightName({ flightId: 'missing', name: 'Castle' })).toThrow();
  });

  it('closes the cached tag reader handle so the database directory can be removed immediately', async () => {
    const root = fs.realpathSync(tmpDir());
    const dbDir = fs.mkdtempSync(path.join(tmpDir(), 'tag-db-'));
    const dbPath = path.join(dbDir, 'archive.sqlite');
    const clip = path.join(root, 'flight.mp4');
    fs.writeFileSync(clip, 'video');
    const service = createTrackedArchiveService({
      getRoots: () => [root],
      addRootState: () => [root],
      removeRootState: () => [],
      deps: { dbPath, getTools: async () => TOOLS },
    });
    await service.scan();
    expect(service.tagState().suggestions).toEqual([]);

    service.close?.();
    service.close?.();
    expect(() => fs.rmSync(dbDir, { recursive: true, force: true })).not.toThrow();
    expect(service.tagState().suggestions).toEqual([]);
  });
});

describe('readArchiveSharpness', () => {
  it('only loads samples for a saved run matching the current recording fingerprint', async () => {
    const root = fs.realpathSync(tmpDir());
    const dbPath = path.join(tmpDir(), 'archive.sqlite');
    const clip = path.join(root, 'flight.mp4');
    fs.writeFileSync(clip, 'video');
    fs.writeFileSync(path.join(root, 'flight.srt'), SRT_SAMPLE);
    const service = createTrackedArchiveService({
      getRoots: () => [root],
      addRootState: () => [root],
      removeRootState: () => [],
      deps: { dbPath, getTools: async () => TOOLS },
    });
    expect(readArchiveSharpness(clip, dbPath)).toBeUndefined();
    await service.scan();
    expect(readArchiveSharpness(clip, dbPath)).toBeUndefined();
    withArchiveStore(dbPath, (store) => {
      const clipKey = archiveClipKey(clip);
      const { size, mtimeMs } = fs.statSync(clip);
      store.saveSharpnessRun({
        clipKey,
        fingerprintKey: sharpnessFingerprintKey(size, mtimeMs),
        method: SHARPNESS_ANALYZER_METHOD,
        version: SHARPNESS_ANALYZER_VERSION,
        settingsJson: serializeSharpnessSettings({ mode: 'sampled', stride: 30, analysisWidth: 640, minEdgeCoverage: 0.01 }),
        samples: [{ frameIndex: 0, tSec: 0, sharpnessScore: 72, edgeCoverage: 0.15 }],
      });
    });
    expect(readArchiveSharpness(clip, dbPath)).toEqual([{ tSec: 0, sharpnessScore: 72 }]);
    fs.appendFileSync(clip, 'changed');
    expect(readArchiveSharpness(clip, dbPath)).toBeUndefined();
  });
});

function makeScanRecord(filePath: string): ScanRecord {
  return {
    path: filePath,
    size: 120,
    mtimeMs: 1000,
    status: 'ok',
    video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 90, width: 1920, height: 1080, durationSec: 3 },
    cameraCreationTime: '2026-01-01T10:00:00Z',
    telemetry: { source: 'srt', method: 'srt-cues', fixCount: 2, noLock: 0, trackDistanceM: 42 },
    bbox: { minLat: 46.6, maxLat: 46.61, minLon: 14.2, maxLon: 14.21 },
    track: [[{ lat: 46.6, lon: 14.2, tSec: 0 }]],
    error: null,
  };
}

function makeHarness(overrides: {
  initialRoots?: string[];
  scanArchive?: (dirs: readonly string[], options: IndexedScanOptions) => Promise<ScanRecord[]>;
  listArchiveFlights?: () => ArchiveFlight[];
  listArchiveFlightOverviews?: () => ArchiveFlight[];
  nearArchive?: () => NearHit[];
  findShotsAtPoint?: () => PointShotMatch[];
  readArchivePointFraming?: () => PointFramingSample[];
  exportArchiveTracks?: () => void;
  exportArchiveMap?: () => void;
  registerPoster?: (clip: PosterRegistration) => string;
  removeClipsUnder?: (root: string) => number;
  pruneOffline?: () => number;
  snapshotClips?: ReturnType<ArchiveStore['snapshot']>['clips'];
  isDir?: (dir: string) => boolean;
  isFile?: (file: string) => boolean;
} = {}) {
  let state = { ...emptyAppState(), archiveRoots: overrides.initialRoots ?? [] };
  const progressEvents: ArchiveScanProgress[] = [];
  const removeClipsUnder = vi.fn(overrides.removeClipsUnder ?? (() => 0));
  const pruneOffline = vi.fn(overrides.pruneOffline ?? (() => 0));
  const indexedPaths = vi.fn(() => (overrides.snapshotClips ?? []).map((clip) => clip.record.path));
  const availabilityOf = vi.fn(
    (key: string) => overrides.snapshotClips?.find((clip) => clip.key === key)?.availability ?? null,
  );
  const scanArchive = vi.fn(
    overrides.scanArchive ??
      (async (_dirs: readonly string[], opts: IndexedScanOptions) => {
        const rec = makeScanRecord(path.join(tmpDir(), 'DJI_0001.MP4'));
        opts.onRecord?.(rec);
        return [rec];
      }),
  );
  const listArchiveFlights = vi.fn(overrides.listArchiveFlights ?? (() => []));
  const listArchiveFlightOverviews = overrides.listArchiveFlightOverviews
    ? vi.fn(overrides.listArchiveFlightOverviews)
    : undefined;
  const nearArchive = vi.fn(overrides.nearArchive ?? (() => []));
  const findShotsAtPoint = vi.fn(overrides.findShotsAtPoint ?? (() => []));
  const readArchivePointFraming = vi.fn(overrides.readArchivePointFraming ?? (() => []));
  const exportArchiveTracks = vi.fn(overrides.exportArchiveTracks ?? (() => {}));
  const exportArchiveMap = vi.fn(overrides.exportArchiveMap ?? (() => {}));
  const registerPoster = overrides.registerPoster ? vi.fn(overrides.registerPoster) : undefined;

  const service = createArchiveService({
    getRoots: () => state.archiveRoots,
    addRootState: (dir) => {
      state = addArchiveRoot(state, dir);
      return state.archiveRoots;
    },
    removeRootState: (dir) => {
      state = removeArchiveRoot(state, dir);
      return state.archiveRoots;
    },
    onScanProgress: (progress) => progressEvents.push(progress),
    deps: {
      dbPath: path.join(tmpDir(), 'archive.sqlite'),
      isDir: overrides.isDir ?? ((dir) => fs.existsSync(dir) && fs.statSync(dir).isDirectory()),
      isFile: overrides.isFile ?? ((file) => fs.existsSync(file) && fs.statSync(file).isFile()),
      getTools: async () => TOOLS,
      scanArchive,
      listArchiveFlights,
      ...(listArchiveFlightOverviews ? { listArchiveFlightOverviews } : {}),
      nearArchive,
      findShotsAtPoint,
      readArchivePointFraming,
      exportArchiveTracks,
      exportArchiveMap,
      ...(registerPoster ? { registerPoster } : {}),
      withArchiveStore: (_db, run) =>
        run({ removeClipsUnder, pruneOffline, indexedPaths, availabilityOf } as unknown as ArchiveStore),
    },
  });

  return {
    service,
    progressEvents,
    removeClipsUnder,
    pruneOffline,
    scanArchive,
    listArchiveFlights,
    listArchiveFlightOverviews,
    nearArchive,
    findShotsAtPoint,
    readArchivePointFraming,
    exportArchiveTracks,
    exportArchiveMap,
    registerPoster,
  };
}

function segmentedClip(file: string, start: string, segmentTypes: readonly ShotType[]): ClipUpdate {
  const track = [{ lat: 46.6, lon: 14.2, tSec: 0 }, { lat: 46.61, lon: 14.21, tSec: 20 }];
  return {
    key: archiveClipKey(file), availability: 'online', overview: [track],
    samples: track.map((point) => ({ ...point, segment: 0 })), gaze: [],
    fingerprint: { size: 1, mtimeMs: 0, srtSize: null, srtMtimeMs: null, schemaVersion: CLIP_FINGERPRINT_VERSION },
    record: {
      ...makeScanRecord(file), cameraCreationTime: start, track: [track],
    },
    segments: segmentTypes.map((type, index) => ({
      type, startSec: index * 5, endSec: index * 5 + 4, durationSec: 4, smoothness: index === 0 ? 0.95 : 0.7,
      exposureStable: true, meanSpeedMps: 3, meanYawRateDegPerSec: 1,
    })),
  };
}

describe('queryClipPaths', () => {
  it.for([
    { segmentType: 'orbit' },
    { segmentType: 'smooth-glide' },
    { segmentType: 'orbit', folderRoot: 'a' },
    { segmentType: 'smooth-glide', minSmoothness: 0.9 },
  ] satisfies ArchiveQueryFilters[])('returns exactly the clip paths query returns for %o', (filters) => {
    const root = tmpDir();
    const dbPath = path.join(root, 'archive.sqlite');
    const store = new RealArchiveStore(dbPath);
    try {
      store.commit(0, [
        segmentedClip(path.join(root, 'a', 'DJI_0001.MP4'), '2026-01-01T10:00:00Z', ['orbit', 'smooth-glide']),
        segmentedClip(path.join(root, 'a', 'DJI_0002.MP4'), '2026-01-01T10:00:30Z', ['smooth-glide']),
        segmentedClip(path.join(root, 'b', 'DJI_0003.MP4'), '2026-01-02T10:00:00Z', ['orbit']),
        segmentedClip(path.join(root, 'b', 'DJI_0004.MP4'), '2026-01-03T10:00:00Z', []),
      ], [], [], []);
    } finally {
      store.close();
    }
    const service = createTrackedArchiveService({
      getRoots: () => [],
      addRootState: () => [],
      removeRootState: () => [],
      deps: { dbPath },
    });
    const scoped = filters.folderRoot === undefined ? filters : { ...filters, folderRoot: path.join(root, filters.folderRoot) };

    const expected = service.query(scoped).flights.flatMap((flight) => flight.clips.map((clip) => clip.path));
    expect(expected.length).toBeGreaterThan(0);
    expect(new Set(service.queryClipPaths(scoped))).toEqual(new Set(expected));
  });

  it('lists trackless flights scoped by folderRoot and flightId without registering posters', () => {
    const rootA = path.join(tmpDir(), 'rootA');
    const clipA = { ...makeScanRecord(path.join(rootA, 'DJI_0001.MP4')), availability: 'online' as const, splitFromKey: null, tags: [] };
    const clipB = { ...makeScanRecord(path.join(tmpDir(), 'DJI_0002.MP4')), availability: 'offline' as const, splitFromKey: null, tags: [] };
    const registerPoster = vi.fn(() => 'poster');
    const { service, listArchiveFlights, listArchiveFlightOverviews } = makeHarness({
      listArchiveFlights: () => [
        { flightId: 'flight-a', clips: [clipA] },
        { flightId: 'flight-b', clips: [clipB] },
      ],
      listArchiveFlightOverviews: () => [],
      registerPoster,
    });

    expect(service.queryClipPaths({ segmentType: 'orbit' })).toEqual([clipA.path, clipB.path]);
    expect(listArchiveFlights).toHaveBeenLastCalledWith(expect.any(String), { segmentType: 'orbit' }, { includeTrack: false });
    expect(service.queryClipPaths({ tags: ['Castle'] })).toEqual([clipA.path, clipB.path]);
    expect(listArchiveFlights).toHaveBeenLastCalledWith(expect.any(String), { tags: ['Castle'] }, { includeTrack: false });
    expect(service.queryClipPaths({ folderRoot: rootA })).toEqual([clipA.path]);
    expect(service.queryClipPaths({ flightId: 'flight-b' })).toEqual([clipB.path]);
    expect(() => service.queryClipPaths({ segmentType: 'loop' as ShotType })).toThrow();
    expect(listArchiveFlightOverviews).not.toHaveBeenCalled();
    expect(registerPoster).not.toHaveBeenCalled();
  });
});

describe('createArchiveService', () => {
  it('validates watched folders and persists addRoot / removeRoot with clip pruning', () => {
    const dir = tmpDir();
    const missing = path.join(dir, 'missing');
    const filePath = path.join(dir, 'clip.mp4');
    fs.writeFileSync(filePath, 'video');

    const { service, removeClipsUnder } = makeHarness();
    expect(service.listRoots()).toEqual([]);

    expect(() => service.addRoot('')).toThrow(expect.objectContaining({ code: 'ARCHIVE_ROOT_INVALID' }));
    expect(() => service.addRoot(missing)).toThrow(expect.objectContaining({ code: 'ARCHIVE_ROOT_INVALID' }));
    expect(() => service.addRoot(filePath)).toThrow(expect.objectContaining({ code: 'ARCHIVE_ROOT_INVALID' }));

    expect(service.addRoot(dir)).toEqual([path.resolve(dir)]);
    expect(service.addRoot(dir)).toEqual([path.resolve(dir)]);
    expect(service.listRoots()).toEqual([path.resolve(dir)]);

    expect(service.removeRoot(dir)).toEqual([]);
    expect(removeClipsUnder).toHaveBeenCalledWith(path.resolve(dir));
  });

  it.for<[string, (service: ArchiveService) => unknown]>([
    ['addRoot', (service) => service.addRoot('   ')],
    ['removeRoot', (service) => service.removeRoot('   ')],
    ['scan', (service) => service.scan(['   '])],
  ])('rejects a blank archive folder path in %s with ARCHIVE_ROOT_INVALID', async ([, call]) => {
    const { service, removeClipsUnder, scanArchive } = makeHarness();
    await expect(Promise.resolve().then(() => call(service))).rejects.toThrow(
      expect.objectContaining({ code: 'ARCHIVE_ROOT_INVALID', message: 'archive folder path must not be empty' }),
    );
    expect(removeClipsUnder).not.toHaveBeenCalled();
    expect(scanArchive).not.toHaveBeenCalled();
  });

  it('emits scan progress events and completes cleanly', async () => {
    const dir = tmpDir();
    const clip = path.join(dir, 'sub', 'DJI_0001.MP4');
    const { service, progressEvents, scanArchive } = makeHarness({
      initialRoots: [dir],
      scanArchive: async (_dirs, opts) => {
        expect(opts.recurse).toBe(true);
        const r = makeScanRecord(clip);
        opts.onRecord?.(r);
        return [r];
      },
    });

    const result = await service.scan();
    expect(result).toEqual({ scanned: 1 });
    expect(scanArchive).toHaveBeenCalledWith([dir], expect.objectContaining({ recurse: true }));
    expect(progressEvents).toEqual([
      { phase: 'scanning', scanned: 0, rootPath: dir, okCount: 0, noGpsCount: 0, errorCount: 0, status: 'running' },
      { phase: 'scanning', scanned: 1, currentPath: clip, rootPath: dir, okCount: 1, noGpsCount: 0, errorCount: 0, status: 'running' },
      { phase: 'done', scanned: 1, total: 1, rootPath: dir, okCount: 1, noGpsCount: 0, errorCount: 0, status: 'done' },
    ]);
  });

  it('throttles a burst of per-file progress and flushes the latest count before done', async () => {
    const dir = tmpDir();
    const clips = Array.from({ length: 500 }, (_, i) => path.join(dir, `DJI_${String(i).padStart(4, '0')}.MP4`));
    const { service, progressEvents } = makeHarness({
      initialRoots: [dir],
      scanArchive: async (_dirs, opts) => {
        const records = clips.map((clip) => makeScanRecord(clip));
        for (const r of records) opts.onRecord?.(r);
        return records;
      },
    });

    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      await service.scan();
    } finally {
      vi.useRealTimers();
    }
    expect(progressEvents).toEqual([
      { phase: 'scanning', scanned: 0, rootPath: dir, okCount: 0, noGpsCount: 0, errorCount: 0, status: 'running' },
      { phase: 'scanning', scanned: 1, currentPath: clips[0], rootPath: dir, okCount: 1, noGpsCount: 0, errorCount: 0, status: 'running' },
      { phase: 'scanning', scanned: 500, currentPath: clips[499], rootPath: dir, okCount: 500, noGpsCount: 0, errorCount: 0, status: 'running' },
      { phase: 'done', scanned: 500, total: 500, rootPath: dir, okCount: 500, noGpsCount: 0, errorCount: 0, status: 'done' },
    ]);
  });

  it('flushes the latest throttled count before a canceled event', async () => {
    const dir = tmpDir();
    const { service, progressEvents } = makeHarness({
      initialRoots: [dir],
      scanArchive: (_dirs, opts) =>
        new Promise((_resolve, reject) => {
          opts.onRecord?.(makeScanRecord(path.join(dir, 'a.mp4')));
          opts.onRecord?.(makeScanRecord(path.join(dir, 'b.mp4')));
          opts.signal?.addEventListener('abort', () => {
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
          });
        }),
    });

    const pending = service.scan();
    service.cancelScan();
    await expect(pending).rejects.toMatchObject({ code: 'ARCHIVE_SCAN_CANCELED' });
    expect(progressEvents.slice(-2)).toEqual([
      { phase: 'scanning', scanned: 2, currentPath: path.join(dir, 'b.mp4'), rootPath: dir, okCount: 2, noGpsCount: 0, errorCount: 0, status: 'running' },
      { phase: 'canceled', scanned: 2, rootPath: dir, okCount: 2, noGpsCount: 0, errorCount: 0, status: 'canceled' },
    ]);
  });

  it('rejects concurrent scans with ARCHIVE_SCAN_RUNNING', async () => {
    const dir = tmpDir();
    let release!: () => void;
    const { service } = makeHarness({
      initialRoots: [dir],
      scanArchive: () =>
        new Promise((resolve) => {
          release = () => resolve([]);
        }),
    });

    const first = service.scan();
    await expect(service.scan()).rejects.toMatchObject({ code: 'ARCHIVE_SCAN_RUNNING' });
    release();
    await expect(first).resolves.toEqual({ scanned: 0 });
  });

  it('aborts an active scan via cancelScan and emits canceled progress', async () => {
    const dir = tmpDir();
    const { service, progressEvents } = makeHarness({
      initialRoots: [dir],
      scanArchive: (_dirs, opts) =>
        new Promise((_resolve, reject) => {
          opts.signal?.addEventListener('abort', () => {
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
          });
        }),
    });

    const pending = service.scan();
    service.cancelScan();
    await expect(pending).rejects.toMatchObject({ code: 'ARCHIVE_SCAN_CANCELED' });
    expect(progressEvents.at(-1)).toEqual({ phase: 'canceled', scanned: 0, rootPath: dir, okCount: 0, noGpsCount: 0, errorCount: 0, status: 'canceled' });
  });

  it('returns query counts including offline clips and delegates findAtPoint with includeGaze defaulting to true', () => {
    const dir = tmpDir();
    const onlineClip = { ...makeScanRecord(path.join(dir, 'a.mp4')), availability: 'online' as const, splitFromKey: null, tags: [] };
    const offlineClip = { ...makeScanRecord(path.join(dir, 'b.mp4')), availability: 'offline' as const, splitFromKey: null, tags: [] };
    const flights: ArchiveFlight[] = [
      { flightId: 'f1', clips: [onlineClip, offlineClip] },
    ];
    const hit: NearHit = {
      clip: { ...makeScanRecord(path.join(dir, 'a.mp4')), availability: 'online', tags: [] },
      tSec: 12.5,
      distanceM: 0,
      matchType: 'gaze',
    };

    const { service, listArchiveFlights, nearArchive } = makeHarness({
      listArchiveFlights: () => flights,
      nearArchive: () => [hit],
    });

    expect(service.query({ minDistanceM: 10 })).toEqual({
      flights: [
        {
          flightId: 'f1',
          clips: [
            { ...onlineClip, mediaType: 'video', posterId: posterIdFor(onlineClip.path, onlineClip.mtimeMs, onlineClip.size) },
            { ...offlineClip, mediaType: 'video', posterId: posterIdFor(offlineClip.path, offlineClip.mtimeMs, offlineClip.size) },
          ],
        },
      ],
      totalCount: 2,
      offlineCount: 1,
    });
    expect(listArchiveFlights).toHaveBeenCalledWith(expect.any(String), { minDistanceM: 10 });

    service.query({
      afterMs: 1000,
      beforeMs: 2000,
      minDurationSec: 5,
      maxDurationSec: 60,
      hasGps: true,
      query: 'harbor',
    });
    expect(listArchiveFlights).toHaveBeenLastCalledWith(expect.any(String), {
      afterMs: 1000,
      beforeMs: 2000,
      minDurationSec: 5,
      maxDurationSec: 60,
      hasGps: true,
      query: 'harbor',
    });

    expect(service.findAtPoint({ lat: 46.6, lon: 14.2 }, 150)).toEqual([{ ...hit, clip: { ...hit.clip, mediaType: 'video' } }]);
    expect(nearArchive).toHaveBeenCalledWith(expect.any(String), { lat: 46.6, lon: 14.2 }, { radiusM: 150, includeGaze: true });

    expect(() => service.query({ minSmoothness: 2 })).toThrow();
    expect(() => service.query({ minDurationSec: -1 })).toThrow();
    expect(() => service.findAtPoint({ lat: 95, lon: 14.2 })).toThrow();
  });

  it.for(ARCHIVE_AVAILABILITIES)('parses availability %s through the query and shots-at-point schemas', (availability) => {
    const { service, listArchiveFlights, findShotsAtPoint } = makeHarness();
    service.query({ availability });
    expect(listArchiveFlights).toHaveBeenLastCalledWith(expect.any(String), { availability });
    service.findShotsAtPoint({ lat: 46.6, lon: 14.2 }, { availability });
    expect(findShotsAtPoint).toHaveBeenLastCalledWith(
      expect.any(String),
      { lat: 46.6, lon: 14.2 },
      { availability },
    );
  });

  it('propagates scan errors on reachable roots and emits error progress', async () => {
    const dir = tmpDir();
    const { service, progressEvents } = makeHarness({
      scanArchive: async () => {
        throw Object.assign(new Error(`EIO: i/o error, scandir '${dir}'`), {
          code: 'EIO',
          path: dir,
        });
      },
    });

    await expect(service.scan([dir])).rejects.toThrow(/EIO/);
    expect(progressEvents.at(-1)).toEqual({ phase: 'error', scanned: 0, rootPath: dir, okCount: 0, noGpsCount: 0, errorCount: 0, status: 'error' });
  });

  it('uses listArchiveFlightOverviews for viewport queries when provided', () => {
    const flights: ArchiveFlight[] = [
      { flightId: 'f1', clips: [{ ...makeScanRecord('a.mp4'), availability: 'online', splitFromKey: null, tags: [] }] },
    ];
    const { service, listArchiveFlightOverviews, listArchiveFlights } = makeHarness({
      listArchiveFlightOverviews: () => flights,
    });
    const bbox = { minLat: 46, maxLat: 47, minLon: 14, maxLon: 15 };
    expect(service.query({ bbox })).toEqual({
      flights: [
        {
          flightId: 'f1',
          clips: [
            {
              ...flights[0].clips[0],
              mediaType: 'video',
              posterId: posterIdFor('a.mp4', flights[0].clips[0].mtimeMs, flights[0].clips[0].size),
            },
          ],
        },
      ],
      totalCount: 1,
      offlineCount: 0,
    });
    expect(listArchiveFlightOverviews).toHaveBeenCalledWith(expect.any(String), { bbox });
    expect(listArchiveFlights).not.toHaveBeenCalled();
  });

  it('uses listArchiveFlights for detail: full viewport queries', () => {
    const flights: ArchiveFlight[] = [
      { flightId: 'f1', clips: [{ ...makeScanRecord('a.mp4'), availability: 'online', splitFromKey: null, tags: [] }] },
    ];
    const { service, listArchiveFlightOverviews, listArchiveFlights } = makeHarness({
      listArchiveFlightOverviews: () => [],
      listArchiveFlights: () => flights,
    });
    const bbox = { minLat: 46, maxLat: 47, minLon: 14, maxLon: 15 };
    const result = service.query({ bbox, detail: 'full' });
    expect(result.flights).toHaveLength(1);
    expect(listArchiveFlights).toHaveBeenCalledWith(expect.any(String), { bbox });
    expect(listArchiveFlightOverviews).not.toHaveBeenCalled();
  });

  it('filters query results by folderRoot and flightId and registers poster entries', () => {
    const rootA = path.join(tmpDir(), 'rootA');
    const rootB = path.join(tmpDir(), 'rootB');
    const clipA = { ...makeScanRecord(path.join(rootA, 'DJI_0001.MP4')), availability: 'online' as const, splitFromKey: null, tags: [] };
    const clipB = { ...makeScanRecord(path.join(rootB, 'DJI_0002.MP4')), availability: 'offline' as const, splitFromKey: null, tags: [] };
    const registerPoster = vi.fn((clip: PosterRegistration) => posterIdFor(clip.path, clip.mtimeMs, clip.size));
    const { service, listArchiveFlights } = makeHarness({
      listArchiveFlights: () => [
        { flightId: 'flight-a', clips: [clipA] },
        { flightId: 'flight-b', clips: [clipB] },
      ],
      registerPoster,
    });

    const byFolder = service.query({ folderRoot: rootA });
    expect(listArchiveFlights).toHaveBeenLastCalledWith(expect.any(String), {});
    expect(byFolder.totalCount).toBe(1);
    expect(byFolder.offlineCount).toBe(0);
    expect(byFolder.flights.map((f) => f.flightId)).toEqual(['flight-a']);
    expect(registerPoster).toHaveBeenCalledWith(
      expect.objectContaining({ path: clipA.path, availability: 'online', durationSec: 3 }),
    );

    const byFlight = service.query({ flightId: 'flight-b' });
    expect(byFlight.totalCount).toBe(1);
    expect(byFlight.offlineCount).toBe(1);
    expect(byFlight.flights[0].clips[0].path).toBe(clipB.path);
  });

  it('exports archive tracks and HTML maps and wraps export failures as ARCHIVE_EXPORT_FAILED', () => {
    const outGpx = path.join(tmpDir(), 'out', 'archive.gpx');
    const outHtml = path.join(tmpDir(), 'out', 'archive.html');
    const { service, exportArchiveTracks, exportArchiveMap } = makeHarness();

    service.exportArchive({
      outPath: outGpx,
      format: 'gpx',
      filters: { minDistanceM: 25, folderRoot: tmpDir(), flightId: 'flight-1' },
      flightIds: ['flight-1'],
    });
    expect(exportArchiveTracks).toHaveBeenCalledWith(expect.any(String), outGpx, {
      filters: { minDistanceM: 25 },
      flightIds: ['flight-1'],
    });

    service.exportArchive({
      outPath: outHtml,
      format: 'html',
      flightIds: [],
      includeGaze: true,
      offline: true,
    });
    expect(exportArchiveMap).toHaveBeenCalledWith(expect.any(String), outHtml, {
      flightIds: [],
      includeGaze: true,
      offline: true,
    });

    expect(() => service.exportArchive({ outPath: 'relative.gpx', format: 'gpx' })).toThrow(
      expect.objectContaining({ code: 'OUTPUT_PATH_ABSOLUTE' }),
    );
    expect(() => service.exportArchive({ outPath: outGpx, format: 'html' })).toThrow(
      expect.objectContaining({ code: 'INVALID_REQUEST' }),
    );

    exportArchiveTracks.mockImplementationOnce(() => {
      throw new Error('sqlite read failed');
    });
    expect(() => service.exportArchive({ outPath: outGpx, format: 'gpx' })).toThrow(
      expect.objectContaining({ code: 'ARCHIVE_EXPORT_FAILED' }),
    );
  });

  it('passes an explicit recording selection through to the exporter', () => {
    const { service, exportArchiveTracks } = makeHarness();
    const outPath = path.join(tmpDir(), 'archive.gpx');
    const clipPath = path.join(tmpDir(), 'DJI_0001.MP4');
    service.exportArchive({ outPath, format: 'gpx', clipPaths: [clipPath] });
    expect(exportArchiveTracks).toHaveBeenCalledWith(expect.any(String), outPath, {
      clipKeys: [process.platform === 'win32' ? clipPath.toLowerCase() : clipPath],
    });
  });

  it('handles unreachable empty roots gracefully without failing scan', async () => {
    const missing = path.join(tmpDir(), 'unplugged-empty');
    const { service, progressEvents, scanArchive } = makeHarness({
      initialRoots: [missing],
    });

    await expect(service.scan()).resolves.toEqual({ scanned: 0 });
    expect(scanArchive).not.toHaveBeenCalled();
    expect(progressEvents.at(-1)).toEqual({ phase: 'done', scanned: 0, total: 0, rootPath: missing, okCount: 0, noGpsCount: 0, errorCount: 0, status: 'done' });
    expect(service.query().offlineRoots).toEqual([missing]);
  });

  it('prunes deleted files on online roots, preserves unplugged drives offline, restores on reconnect without reprobing, and prunes offline on demand', async () => {
    const base = fs.realpathSync(tmpDir());
    const dbPath = path.join(base, 'archive.sqlite');
    const onlineRoot = path.join(base, 'local-drive');
    const driveRoot = path.join(base, 'external-drive');
    const displacedDrive = path.join(base, 'external-drive-unplugged');
    fs.mkdirSync(onlineRoot);
    fs.mkdirSync(driveRoot);

    const localKept = path.join(onlineRoot, 'DJI_0001.MP4');
    const localDeleted = path.join(onlineRoot, 'DJI_0002.MP4');
    const driveClip = path.join(driveRoot, 'DJI_0003.MP4');
    fs.writeFileSync(localKept, 'video-1');
    fs.writeFileSync(localDeleted, 'video-2');
    fs.writeFileSync(driveClip, 'video-3');
    fs.writeFileSync(path.join(driveRoot, 'DJI_0003.SRT'), SRT_SAMPLE);

    let roots = [onlineRoot, driveRoot];
    const service = createArchiveService({
      getRoots: () => roots,
      addRootState: (dir) => {
        roots = [...roots, dir];
        return roots;
      },
      removeRootState: (dir) => {
        roots = roots.filter((r) => r !== dir);
        return roots;
      },
      deps: {
        dbPath,
        getTools: async () => TOOLS,
      },
    });

    await expect(service.scan()).resolves.toEqual({ scanned: 3 });
    expect(mockedProbe).toHaveBeenCalledTimes(3);
    expect(service.clipAvailability(localKept)).toBe('online');
    expect(service.clipAvailability(driveClip)).toBe('online');
    expect(service.clipAvailability(path.join(base, 'unknown.mp4'))).toBeNull();

    // Delete one file from the connected local drive and unplug the external drive.
    fs.rmSync(localDeleted);
    fs.renameSync(driveRoot, displacedDrive);

    await expect(service.scan()).resolves.toEqual({ scanned: 1 });
    const afterUnplug = service.query();
    expect(afterUnplug.totalCount).toBe(2);
    expect(afterUnplug.offlineCount).toBe(1);
    expect(afterUnplug.offlineRoots).toEqual([driveRoot]);
    const clipsAfterUnplug = afterUnplug.flights.flatMap((f) => f.clips);
    expect(clipsAfterUnplug.find((c) => c.path === localDeleted)).toBeUndefined();
    const offlineRecord = clipsAfterUnplug.find((c) => c.path === driveClip);
    expect(offlineRecord?.availability).toBe('offline');
    expect(offlineRecord?.status).toBe('ok');
    expect(offlineRecord?.telemetry?.fixCount).toBe(2);
    expect(offlineRecord?.track.length).toBeGreaterThan(0);
    expect(service.clipAvailability(driveClip)).toBe('offline');

    // Reconnect the external drive: clip becomes online again without re-probing.
    fs.renameSync(displacedDrive, driveRoot);
    await expect(service.scan()).resolves.toEqual({ scanned: 2 });
    expect(mockedProbe).toHaveBeenCalledTimes(3);
    const afterReconnect = service.query();
    expect(afterReconnect.offlineCount).toBe(0);
    expect(afterReconnect.offlineRoots).toBeUndefined();
    expect(service.clipAvailability(driveClip)).toBe('online');

    // Unplug again, scan to mark offline, then explicitly prune offline clips.
    fs.renameSync(driveRoot, displacedDrive);
    await service.scan();
    expect(service.pruneOffline()).toBe(1);
    expect(service.pruneOffline()).toBe(0);
    const afterPrune = service.query();
    expect(afterPrune.totalCount).toBe(1);
    expect(afterPrune.offlineCount).toBe(0);
    expect(afterPrune.flights.flatMap((f) => f.clips).map((c) => c.path)).toEqual([localKept]);
  });

  it('resetIndex removes an incompatible schema database and sidecars while keeping configured roots', async () => {
    const base = tmpDir();
    const root = path.join(base, 'Coast');
    fs.mkdirSync(root, { recursive: true });
    const clipPath = path.join(root, 'harbor-pass.mp4');
    fs.writeFileSync(clipPath, 'mp4');
    fs.writeFileSync(path.join(root, 'harbor-pass.srt'), SRT_SAMPLE);

    const dbPath = path.join(base, 'archive.sqlite');
    const incompatible = new DatabaseSync(dbPath);
    incompatible.exec(`PRAGMA user_version = ${ARCHIVE_SCHEMA_VERSION + 2}`);
    incompatible.close();
    fs.writeFileSync(`${dbPath}-wal`, 'stale-wal');
    fs.writeFileSync(`${dbPath}-shm`, 'stale-shm');

    let state = addArchiveRoot(emptyAppState(), root);
    const service = createArchiveService({
      getRoots: () => state.archiveRoots,
      addRootState: (dir) => (state = addArchiveRoot(state, dir)).archiveRoots,
      removeRootState: (dir) => (state = removeArchiveRoot(state, dir)).archiveRoots,
      deps: {
        dbPath,
        getTools: async () => TOOLS,
      },
    });

    expect(() => service.query()).toThrow('unsupported archive database schema version');

    service.resetIndex();

    const backups = fs.readdirSync(base).filter((name) => name.startsWith('archive.sqlite.bak-'));
    expect(backups).toContainEqual(expect.stringMatching(/^archive\.sqlite\.bak-\d{4}-\d{2}-\d{2}T/));
    expect(fs.existsSync(`${dbPath}-wal`)).toBe(false);
    expect(fs.existsSync(`${dbPath}-shm`)).toBe(false);
    expect(service.listRoots()).toEqual([root]);
    expect(service.query().totalCount).toBe(0);

    await expect(service.scan()).resolves.toEqual({ scanned: 1 });
    expect(service.query().flights.flatMap((f) => f.clips).map((c) => c.path)).toEqual([clipPath]);

    // A second incompatible reset preserves the first backup rather than overwriting it.
    const secondIncompatible = new DatabaseSync(dbPath);
    secondIncompatible.exec(`PRAGMA user_version = ${ARCHIVE_SCHEMA_VERSION + 3}`);
    secondIncompatible.close();
    service.resetIndex();
    const allBackups = fs.readdirSync(base).filter((name) => name.startsWith('archive.sqlite.bak-'));
    expect(allBackups).toHaveLength(2);
  });

  it('resetIndex preserves uncheckpointed -wal, -shm, and -journal sidecars alongside the backup', () => {
    const base = tmpDir();
    const dbPath = path.join(base, 'archive.sqlite');
    fs.writeFileSync(dbPath, 'main-db');
    fs.writeFileSync(`${dbPath}-wal`, 'wal-frames');
    fs.writeFileSync(`${dbPath}-shm`, 'shm-index');
    fs.writeFileSync(`${dbPath}-journal`, 'rollback-journal');

    let calls = 0;
    const service = createArchiveService({
      getRoots: () => [],
      addRootState: () => [],
      removeRootState: () => [],
      deps: {
        dbPath,
        withArchiveStore: ((() => {
          calls += 1;
          if (calls === 1) throw new Error('unsupported archive database schema version: 99');
          return undefined;
        }) as unknown) as typeof withArchiveStore,
      },
    });

    service.resetIndex();

    const backupMain = fs
      .readdirSync(base)
      .find((name) => /^archive\.sqlite\.bak-\d{4}-\d{2}-\d{2}T/.test(name) && !name.endsWith('-wal') && !name.endsWith('-shm') && !name.endsWith('-journal'));
    expect(backupMain).toBeDefined();
    expect(fs.readFileSync(path.join(base, backupMain!), 'utf8')).toBe('main-db');
    expect(fs.readFileSync(path.join(base, `${backupMain!}-wal`), 'utf8')).toBe('wal-frames');
    expect(fs.readFileSync(path.join(base, `${backupMain!}-shm`), 'utf8')).toBe('shm-index');
    expect(fs.readFileSync(path.join(base, `${backupMain!}-journal`), 'utf8')).toBe('rollback-journal');
    expect(fs.existsSync(`${dbPath}-wal`)).toBe(false);
    expect(fs.existsSync(`${dbPath}-shm`)).toBe(false);
    expect(fs.existsSync(`${dbPath}-journal`)).toBe(false);
  });

  it('resetIndex refuses to wipe a supported-schema archive database', async () => {
    const base = tmpDir();
    const root = path.join(base, 'Coast');
    fs.mkdirSync(root, { recursive: true });
    const clipPath = path.join(root, 'harbor-pass.mp4');
    fs.writeFileSync(clipPath, 'mp4');
    fs.writeFileSync(path.join(root, 'harbor-pass.srt'), SRT_SAMPLE);

    const dbPath = path.join(base, 'archive.sqlite');
    let state = addArchiveRoot(emptyAppState(), root);
    const service = createArchiveService({
      getRoots: () => state.archiveRoots,
      addRootState: (dir) => (state = addArchiveRoot(state, dir)).archiveRoots,
      removeRootState: (dir) => (state = removeArchiveRoot(state, dir)).archiveRoots,
      deps: { dbPath, getTools: async () => TOOLS },
    });

    await expect(service.scan()).resolves.toEqual({ scanned: 1 });
    service.editTag({ path: clipPath, operation: 'add', tag: 'Harbor' });

    expect(() => service.resetIndex()).toThrow(
      'archive database schema is supported; reset is not needed',
    );
    expect(service.query().flights[0].clips[0].tags).toEqual(['Harbor']);
  });

  it('resetIndex rejects when an archive scan is already running', async () => {
    const base = tmpDir();
    const root = path.join(base, 'Coast');
    fs.mkdirSync(root, { recursive: true });
    const dbPath = path.join(base, 'archive.sqlite');
    let state = addArchiveRoot(emptyAppState(), root);

    let releaseScan = () => {};
    const service = createArchiveService({
      getRoots: () => state.archiveRoots,
      addRootState: (dir) => (state = addArchiveRoot(state, dir)).archiveRoots,
      removeRootState: (dir) => (state = removeArchiveRoot(state, dir)).archiveRoots,
      deps: {
        dbPath,
        scanArchive: async () => {
          await new Promise<void>((resolve) => {
            releaseScan = resolve;
          });
          return [];
        },
      },
    });

    const pending = service.scan();
    await Promise.resolve();
    expect(() => service.resetIndex()).toThrow('an archive scan is already running');
    releaseScan();
    await pending;
  });

  it('registers closest-sample posters for findShotsAtPoint and delegates readPointFraming', () => {
    const clip = {
      ...makeScanRecord('/flights/pier.mp4'),
      availability: 'online' as const,
      tags: [],
    };
    const legacyClip = {
      ...makeScanRecord('/flights/legacy.mp4'),
      availability: 'offline' as const,
      tags: [],
    };
    const sampleFootprint = [
      { lat: 46.75, lon: 14.45 },
      { lat: 46.751, lon: 14.45 },
      { lat: 46.751, lon: 14.451 },
    ];
    const shots: PointShotMatch[] = [
      {
        clip,
        clipKey: 'k1',
        availability: 'online',
        startSec: 10,
        endSec: 16,
        durationSec: 6,
        motionType: 'smooth-glide',
        smoothness: 0.9,
        meanCenterDistancePct: 12,
        framingStability: 0.95,
        closestSampleTimeSec: 13.5,
        footprint: sampleFootprint,
      },
      {
        clip: legacyClip,
        clipKey: 'k2',
        availability: 'offline',
        startSec: 2,
        endSec: 5,
        durationSec: 3,
        motionType: 'orbit',
        smoothness: 0.8,
        meanCenterDistancePct: null,
        framingStability: null,
        closestSampleTimeSec: null,
        footprint: sampleFootprint,
      },
    ];
    const framing: PointFramingSample[] = [
      { tSec: 10, inFrame: true, x: 0.1, y: -0.2, centerDistancePct: 20 },
    ];
    const registerPoster = vi.fn(
      (reg: PosterRegistration) => `poster:${path.basename(reg.path)}:${reg.seekSec ?? 'mid'}`,
    );
    const { service, findShotsAtPoint, readArchivePointFraming } = makeHarness({
      findShotsAtPoint: () => shots,
      readArchivePointFraming: () => framing,
      registerPoster,
    });

    const matches = service.findShotsAtPoint(
      { lat: 46.6, lon: 14.2 },
      { minDurationSec: 3, sortBy: 'closest-to-center' },
    );
    expect(findShotsAtPoint).toHaveBeenCalledWith(
      expect.any(String),
      { lat: 46.6, lon: 14.2 },
      { minDurationSec: 3, sortBy: 'closest-to-center' },
    );
    expect(matches[0].posterId).toBe('poster:pier.mp4:13.5');
    expect(matches[0].clip.posterId).toBe('poster:pier.mp4:mid');
    expect(matches[1].posterId).toBe('poster:legacy.mp4:mid');

    expect(
      service.readPointFraming('/flights/pier.mp4', { lat: 46.6, lon: 14.2 }, { startSec: 10, endSec: 16 }),
    ).toEqual(framing);
    expect(readArchivePointFraming).toHaveBeenCalledWith(
      expect.any(String),
      '/flights/pier.mp4',
      { lat: 46.6, lon: 14.2 },
      { startSec: 10, endSec: 16 },
    );
    expect(() => service.readPointFraming('   ', { lat: 46.6, lon: 14.2 })).toThrow('clip path must not be empty');
  });
});
