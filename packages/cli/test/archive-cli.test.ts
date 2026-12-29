import fs from 'node:fs';
import path from 'node:path';

import { afterEach, expect, it, vi } from 'vitest';

import { scanArchive } from 'drone-path-archive/indexed-scan';
import { listArchive } from 'drone-path-archive/query';
import type { PointShotMatch } from 'drone-path-archive/query';
import { analyzeArchiveSharpness } from 'drone-path-archive/sharpness';
import { archiveClipKey, CLIP_FINGERPRINT_VERSION, withArchiveStore } from 'drone-path-archive/store';
import { requireFfmpegTools } from 'drone-path-core/ffmpeg';
import { DEG_TO_RAD, METERS_PER_DEGREE, normalizeLongitude } from 'drone-path-core/geo';
import { DEFAULT_CAMERA_FOV, projectGroundFootprint } from 'drone-path-core/ground-footprint';
import type { GroundCamera } from 'drone-path-core/ground-footprint';
import { parseKeyframeSpecs } from 'drone-path-core/keyframes';

import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';
import { main } from '../src/cli.js';

vi.mock('drone-path-archive/indexed-scan');
vi.mock('drone-path-archive/sharpness');
vi.mock('drone-path-core/ffmpeg', { spy: true });

afterEach(() => vi.restoreAllMocks());
afterEach(cleanupTmpDirs);

it('adds and removes multiple tags on an indexed offline clip through the CLI', async () => {
  const dir = fs.realpathSync(tmpDir());
  const db = path.join(dir, 'archive.sqlite');
  const clip = path.join(dir, 'clip.mp4');
  withArchiveStore(db, (store) => store.commit(0, [{
    key: archiveClipKey(clip), availability: 'offline',
    fingerprint: { size: 1, mtimeMs: 1, srtSize: null, srtMtimeMs: null, schemaVersion: 1 },
    record: {
      path: clip, size: 1, mtimeMs: 1, status: 'no-telemetry', video: null,
      cameraCreationTime: null, telemetry: null, bbox: null, track: [], error: null,
    },
    overview: [], samples: [],
  }], [], [], []));
  await main(['node', 'drone-path', 'archive', 'tag', 'add', clip, ' Castle , Golden hour', '--archive-db', db]);
  expect(listArchive(db, { tags: ['castle,golden hour'] })).toMatchObject([
    { path: clip, tags: ['Castle', 'Golden hour'] },
  ]);
  await main(['node', 'drone-path', 'archive', 'tag', 'remove', clip, 'CASTLE', 'golden hour', '--archive-db', db]);
  expect(listArchive(db)).toMatchObject([{ path: clip, tags: [] }]);
});

it.each([
  ['🚁'.repeat(65), 'expected a tag of at most 64 characters'],
  ['Castle\t', 'expected a tag with only printable characters'],
  ['Castle,', 'expected a nonempty tag'],
])('rejects invalid tags in writes and filters', async (tag, message) => {
  const dir = fs.realpathSync(tmpDir());
  const db = path.join(dir, 'archive.sqlite');
  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const priorExit = process.exitCode;
  try {
    for (const args of [['tag', 'add', path.join(dir, 'clip.mp4'), tag], ['list', '--tag', tag]]) {
      stderr.mockClear();
      process.exitCode = 0;
      await main(['node', 'drone-path', 'archive', ...args, '--archive-db', db]);
      expect(process.exitCode).toBe(1);
      expect(stderr).toHaveBeenCalledWith(`[drone-path] ERROR: ${message}\n`);
    }
  } finally {
    process.exitCode = priorExit;
  }
});

it('queries continuous shots-at matches offline from SQLite with filtering, sorting, and extract-frame compatibility', async () => {
  const dir = fs.realpathSync(tmpDir());
  const db = path.join(dir, 'archive.sqlite');
  const pier = { lat: 46.7554, lon: 14.4532 };
  const halfW = Math.tan((DEFAULT_CAMERA_FOV.horizontalDeg * DEG_TO_RAD) / 2);
  const halfH = Math.tan((DEFAULT_CAMERA_FOV.verticalDeg * DEG_TO_RAD) / 2);
  const gazeAt = (tSec: number, x: number) => {
    const camera: GroundCamera = {
      lat: pier.lat,
      lon: normalizeLongitude(pier.lon + (-x * halfW * 100) / (METERS_PER_DEGREE * Math.cos(pier.lat * DEG_TO_RAD))),
      altitudeM: 100,
      pitchDeg: -90,
      yawDeg: 0,
      rollDeg: 0,
    };
    expect(halfH).toBeGreaterThan(0);
    return { tSec, polygon: projectGroundFootprint(camera)!, camera };
  };

  const clipPath = path.join(dir, 'pier.mp4');
  withArchiveStore(db, (store) => store.commit(0, [{
    key: archiveClipKey(clipPath),
    availability: 'offline',
    fingerprint: { size: 1, mtimeMs: 1, srtSize: null, srtMtimeMs: null, schemaVersion: CLIP_FINGERPRINT_VERSION },
    record: {
      path: clipPath,
      size: 1,
      mtimeMs: 1,
      status: 'ok',
      video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 1200, width: 3840, height: 2160, durationSec: 40 },
      cameraCreationTime: null,
      telemetry: { source: 'cammeta', method: 'dvtm-packets', fixCount: 2, noLock: 0, trackDistanceM: 50 },
      bbox: { minLat: pier.lat - 0.001, minLon: pier.lon - 0.001, maxLat: pier.lat + 0.001, maxLon: pier.lon + 0.001 },
      track: [[{ lat: pier.lat, lon: pier.lon, tSec: 0 }, { lat: pier.lat, lon: pier.lon, tSec: 40 }]],
      error: null,
    },
    overview: [[{ lat: pier.lat, lon: pier.lon, tSec: 0 }]],
    samples: [{ lat: pier.lat, lon: pier.lon, tSec: 0, segment: 0 }, { lat: pier.lat, lon: pier.lon, tSec: 40, segment: 0 }],
    segments: [{
      type: 'smooth-glide', startSec: 0, endSec: 40, durationSec: 40,
      smoothness: 0.92, exposureStable: true, meanSpeedMps: 4, meanYawRateDegPerSec: 0.2,
    }],
    gaze: [
      ...[10, 11, 12, 13].map((t) => gazeAt(t, 0.4)),
      ...[30, 31, 32, 33, 34, 35, 36].map((t) => gazeAt(t, t === 32 ? -0.05 : -0.1)),
    ],
  }], [], [], []));

  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  await main([
    'node', 'drone-path', 'archive', 'shots-at', '46.7554,14.4532',
    '--min-duration', '4', '--min-smoothness', '0.8', '--sort', 'closest-to-center',
    '--archive-db', db, '--json',
  ]);

  const parsed = JSON.parse(String(output.mock.calls[0]?.[0])) as PointShotMatch[];
  expect(parsed).toHaveLength(1);
  expect(parsed[0]).toMatchObject({
    availability: 'offline',
    startSec: 30,
    endSec: 36,
    durationSec: 6,
    motionType: 'smooth-glide',
    closestSampleTimeSec: 32,
  });
  expect(parseKeyframeSpecs(String(parsed[0]?.closestSampleTimeSec))).toEqual([{ kind: 'time', tSec: 32 }]);

  output.mockClear();
  await main(['node', 'drone-path', 'archive', 'shots-at', '0,0', '--archive-db', db, '--json']);
  expect(output.mock.calls).toEqual([['[]\n']]);
});

it('routes archive scan to the scanner and sends lean NDJSON to stdout by default', async () => {
  const record = {
    path: 'test.mp4', mediaType: 'video' as const, status: 'no-telemetry' as const, size: 10, mtimeMs: 1,
    video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 300, width: 1920, height: 1080, durationSec: 10 },
    cameraCreationTime: null, telemetry: null, bbox: null, track: [], error: null,
  };
  vi.mocked(requireFfmpegTools).mockResolvedValue();
  vi.mocked(scanArchive).mockImplementation(async (_dirs, options) => {
    options.onRecord?.(record);
    return [record];
  });
  const output = vi.spyOn(fs, 'writeSync').mockReturnValue(0);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const before = process.listenerCount('SIGINT');

  await main([
    'node', 'drone-path', 'archive', 'scan', 'dir1', 'dir2',
    '--recurse', '--prune', '--archive-db', 'test.sqlite', '--json',
  ]);

  expect(scanArchive).toHaveBeenCalledWith(['dir1', 'dir2'], expect.objectContaining({
    db: path.resolve('test.sqlite'), recurse: true, prune: true, omitTracks: true,
  }));
  expect(requireFfmpegTools).not.toHaveBeenCalled();
  expect(output.mock.calls).toEqual([[1, JSON.stringify({
    path: 'test.mp4',
    mediaType: 'video',
    status: 'no-telemetry',
    cameraCreationTime: null,
    video: { durationSec: 10 },
  }) + '\n']]);
  expect(error.mock.calls).toEqual([
    ['[drone-path] no-telemetry: test.mp4\n'],
    ['[drone-path] scanned 1 recording(s)\n'],
  ]);
  expect(process.listenerCount('SIGINT')).toBe(before);
});

it('supports --fields, --fields track, and --fields all on archive scan and rejects --fields without --json', async () => {
  const record = {
    path: 'test.mp4', mediaType: 'video' as const, status: 'ok' as const, size: 10, mtimeMs: 1,
    video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 300, width: 1920, height: 1080, durationSec: 10 },
    cameraCreationTime: '2026-06-15T10:00:00Z',
    telemetry: { source: 'srt' as const, method: 'srt-cues' as const, fixCount: 2, noLock: 0, trackDistanceM: 42 },
    bbox: { minLat: 46, minLon: 14, maxLat: 46.01, maxLon: 14.01 },
    track: [[{ lat: 46, lon: 14, tSec: 0 }, { lat: 46.01, lon: 14.01, tSec: 10 }]],
    error: null,
  };
  vi.mocked(scanArchive).mockResolvedValue([record]);
  const output = vi.spyOn(fs, 'writeSync').mockReturnValue(0);
  vi.spyOn(process.stderr, 'write').mockReturnValue(true);

  await main(['node', 'drone-path', 'archive', 'scan', 'dir1', '--json', '--fields', 'path,status,video.fps']);
  expect(scanArchive).toHaveBeenLastCalledWith(['dir1'], expect.objectContaining({ omitTracks: true }));
  expect(output.mock.calls).toEqual([[1, JSON.stringify({
    path: 'test.mp4',
    status: 'ok',
    video: { fps: record.video.fps },
  }) + '\n']]);

  output.mockClear();
  await main(['node', 'drone-path', 'archive', 'scan', 'dir1', '--json', '--fields', 'path,track']);
  expect(scanArchive).toHaveBeenLastCalledWith(['dir1'], expect.objectContaining({ omitTracks: false }));
  expect(output.mock.calls).toEqual([[1, JSON.stringify({ path: 'test.mp4', track: record.track }) + '\n']]);

  output.mockClear();
  await main(['node', 'drone-path', 'archive', 'scan', 'dir1', '--json', '--fields', 'all']);
  expect(scanArchive).toHaveBeenLastCalledWith(['dir1'], expect.objectContaining({ omitTracks: false }));
  expect(output.mock.calls).toEqual([[1, JSON.stringify(record) + '\n']]);

  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const priorExit = process.exitCode;
  try {
    vi.mocked(scanArchive).mockClear();
    process.exitCode = 0;
    await main(['node', 'drone-path', 'archive', 'scan', 'dir1', '--fields', 'path']);
    expect(process.exitCode).toBe(1);
    expect(stderr).toHaveBeenCalledWith('[drone-path] ERROR: --fields requires --json\n');
    expect(scanArchive).not.toHaveBeenCalled();

    stderr.mockClear();
    process.exitCode = 0;
    await main(['node', 'drone-path', 'archive', 'scan', 'dir1', '--json', '--fields', 'availability']);
    expect(process.exitCode).toBe(1);
    expect(stderr).toHaveBeenCalledWith('[drone-path] ERROR: unknown --fields field: availability\n');
    expect(scanArchive).not.toHaveBeenCalled();
  } finally {
    process.exitCode = priorExit;
  }
});

it('routes archive analyze-sharpness with options and writes JSON summary to stdout', async () => {
  const analysisResult = {
    clip: {
      path: 'clip.mp4', status: 'ok' as const, availability: 'online' as const, size: 100, mtimeMs: 1, tags: [],
      video: null, cameraCreationTime: null, telemetry: null, bbox: null, track: [], error: null,
    },
    clipKey: 'clip.mp4',
    cached: false,
    run: {
      runId: 1,
      clipKey: 'clip.mp4',
      fingerprintKey: '{"size":100,"mtimeMs":1}',
      method: 'ffmpeg-blurdetect',
      version: '1',
      settings: { mode: 'every-frame' as const, stride: 1, analysisWidth: 480, minEdgeCoverage: 0.01 },
      sampleCount: 10,
      analyzedAtMs: 1234,
    },
  };
  vi.mocked(analyzeArchiveSharpness).mockResolvedValue(analysisResult);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const before = process.listenerCount('SIGINT');

  await main([
    'node', 'drone-path', 'archive', 'analyze-sharpness', 'clip.mp4',
    '--mode', 'every-frame', '--analysis-width', '480', '--min-edge-coverage', '0.01',
    '--force', '--archive-db', 'test.sqlite', '--json',
  ]);

  expect(analyzeArchiveSharpness).toHaveBeenCalledWith(
    path.resolve('test.sqlite'),
    'clip.mp4',
    expect.objectContaining({
      mode: 'every-frame',
      analysisWidth: 480,
      minEdgeCoverage: 0.01,
      force: true,
    }),
  );
  expect(output.mock.calls).toEqual([[JSON.stringify(analysisResult) + '\n']]);
  expect(error.mock.calls).toEqual([
    ['[drone-path] stored 10 sharpness sample(s) for clip.mp4\n'],
  ]);
  expect(process.listenerCount('SIGINT')).toBe(before);
});

it.each(['', '0x1', '1.5'])('rejects --min-edge-coverage %j before analyzing', async (ratio) => {
  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const priorExit = process.exitCode;
  try {
    process.exitCode = 0;
    await main(['node', 'drone-path', 'archive', 'analyze-sharpness', 'clip.mp4', '--min-edge-coverage', ratio]);
    expect(process.exitCode).toBe(1);
    expect(stderr).toHaveBeenCalledWith('[drone-path] ERROR: expected a number between 0 and 1\n');
    expect(analyzeArchiveSharpness).not.toHaveBeenCalled();
  } finally {
    process.exitCode = priorExit;
  }
});

it('queries continuous shots-at matches offline from SQLite with filtering, sorting, and extract-frame compatibility', async () => {
  const dir = fs.realpathSync(tmpDir());
  const db = path.join(dir, 'archive.sqlite');
  const pier = { lat: 46.7554, lon: 14.4532 };
  const halfW = Math.tan((DEFAULT_CAMERA_FOV.horizontalDeg * DEG_TO_RAD) / 2);
  const halfH = Math.tan((DEFAULT_CAMERA_FOV.verticalDeg * DEG_TO_RAD) / 2);
  const gazeAt = (tSec: number, x: number) => {
    const camera: GroundCamera = {
      lat: pier.lat,
      lon: normalizeLongitude(pier.lon + (-x * halfW * 100) / (METERS_PER_DEGREE * Math.cos(pier.lat * DEG_TO_RAD))),
      altitudeM: 100,
      pitchDeg: -90,
      yawDeg: 0,
      rollDeg: 0,
    };
    expect(halfH).toBeGreaterThan(0);
    return { tSec, polygon: projectGroundFootprint(camera)!, camera };
  };

  const clipPath = path.join(dir, 'pier.mp4');
  withArchiveStore(db, (store) => store.commit(0, [{
    key: archiveClipKey(clipPath),
    availability: 'offline',
    fingerprint: { size: 1, mtimeMs: 1, srtSize: null, srtMtimeMs: null, schemaVersion: CLIP_FINGERPRINT_VERSION },
    record: {
      path: clipPath,
      size: 1,
      mtimeMs: 1,
      status: 'ok',
      video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 1200, width: 3840, height: 2160, durationSec: 40 },
      cameraCreationTime: null,
      telemetry: { source: 'cammeta', method: 'dvtm-packets', fixCount: 2, noLock: 0, trackDistanceM: 50 },
      bbox: { minLat: pier.lat - 0.001, minLon: pier.lon - 0.001, maxLat: pier.lat + 0.001, maxLon: pier.lon + 0.001 },
      track: [[{ lat: pier.lat, lon: pier.lon, tSec: 0 }, { lat: pier.lat, lon: pier.lon, tSec: 40 }]],
      error: null,
    },
    overview: [[{ lat: pier.lat, lon: pier.lon, tSec: 0 }]],
    samples: [{ lat: pier.lat, lon: pier.lon, tSec: 0, segment: 0 }, { lat: pier.lat, lon: pier.lon, tSec: 40, segment: 0 }],
    segments: [{
      type: 'smooth-glide', startSec: 0, endSec: 40, durationSec: 40,
      smoothness: 0.92, exposureStable: true, meanSpeedMps: 4, meanYawRateDegPerSec: 0.2,
    }],
    gaze: [
      ...[10, 11, 12, 13].map((t) => gazeAt(t, 0.4)),
      ...[30, 31, 32, 33, 34, 35, 36].map((t) => gazeAt(t, t === 32 ? -0.05 : -0.1)),
    ],
  }], [], [], []));

  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  await main([
    'node', 'drone-path', 'archive', 'shots-at', '46.7554,14.4532',
    '--min-duration', '4', '--min-smoothness', '0.8', '--sort', 'closest-to-center',
    '--archive-db', db, '--json',
  ]);

  const parsed = JSON.parse(String(output.mock.calls[0]?.[0])) as PointShotMatch[];
  expect(parsed).toHaveLength(1);
  expect(parsed[0]).toMatchObject({
    availability: 'offline',
    startSec: 30,
    endSec: 36,
    durationSec: 6,
    motionType: 'smooth-glide',
    closestSampleTimeSec: 32,
  });
  expect(parseKeyframeSpecs(String(parsed[0]?.closestSampleTimeSec))).toEqual([{ kind: 'time', tSec: 32 }]);

  output.mockClear();
  await main(['node', 'drone-path', 'archive', 'shots-at', '0,0', '--archive-db', db, '--json']);
  expect(output.mock.calls).toEqual([['[]\n']]);
});
