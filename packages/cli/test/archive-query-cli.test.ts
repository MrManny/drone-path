import path from 'node:path';

import { afterEach, expect, it, vi } from 'vitest';

import { exportArchiveMap, exportArchiveMarkers, exportArchiveTracks } from 'drone-path-archive/export';
import {
  findShotsAtPoint,
  listArchive,
  listArchiveFlights,
  listArchiveSegments,
  nearArchive,
  parseDateBound,
} from 'drone-path-archive/query';
import type { ArchiveClip, ArchiveSegment, PointShotMatch } from 'drone-path-archive/query';
import { exportArchiveSharpnessNdjson, getArchiveSharpness } from 'drone-path-archive/sharpness';
import { parseKeyframeSpecs } from 'drone-path-core/keyframes';

import { main } from '../src/cli.js';

vi.mock('drone-path-archive/query', { spy: true });
vi.mock('drone-path-archive/export');
vi.mock('drone-path-archive/sharpness');

afterEach(() => vi.restoreAllMocks());

const clip: ArchiveClip = {
  path: 'flight.mp4', mediaType: 'video', status: 'ok', availability: 'online', size: 1, mtimeMs: 1,
  video: null, cameraCreationTime: null, telemetry: null, bbox: null, track: [], error: null, tags: [],
};

const leanClip = {
  path: 'flight.mp4',
  mediaType: 'video',
  availability: 'online',
  cameraCreationTime: null,
  tags: [],
  video: null,
};

it('routes list filters and writes a lean JSON array by default', async () => {
  vi.mocked(listArchive).mockReturnValue([clip]);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  await main([
    'node', 'drone-path', 'archive', 'list', '--in-bbox', '1,175,3,-175', '--after', '2025-01-01',
    '--before', '2025-02-01T15:00:00+02:00', '--min-dist', '250', '--status', 'online',
    '--archive-db', 'query.sqlite', '--json',
  ]);
  expect(listArchive).toHaveBeenCalledWith(path.resolve('query.sqlite'), {
    bbox: { minLat: 1, minLon: 175, maxLat: 3, maxLon: -175 },
    afterMs: parseDateBound('2025-01-01'), beforeMs: parseDateBound('2025-02-01T15:00:00+02:00'),
    minDistanceM: 250, availability: 'online',
  }, { includeTrack: false });
  expect(output.mock.calls).toEqual([[JSON.stringify([leanClip]) + '\n']]);
  expect(error).not.toHaveBeenCalled();
});

it('routes negative near coordinates followed by flags', async () => {
  const hits = [{ clip, tSec: 3.5, distanceM: 20, matchType: 'track' as const }];
  vi.mocked(nearArchive).mockReturnValue(hits);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  await main(['node', 'drone-path', 'archive', 'near', '-20,179.5', '--json', '--radius', '50']);
  expect(nearArchive).toHaveBeenCalledWith(expect.any(String), { lat: -20, lon: 179.5 }, {
    radiusM: 50, includeGaze: undefined, tags: undefined, includeTrack: false, mediaType: undefined,
  });
  expect(output.mock.calls).toEqual([[JSON.stringify([{ ...hits[0], clip: leanClip }]) + '\n']]);
  expect(error).not.toHaveBeenCalled();
});

it('opts into camera coverage and prints the gaze result as lean JSON', async () => {
  const hits = [{ clip, tSec: 2.75, distanceM: 0, matchType: 'gaze' as const }];
  vi.mocked(nearArchive).mockReturnValue(hits);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  await main(['node', 'drone-path', 'archive', 'near', '45,14', '--include-gaze', '--json']);
  expect(nearArchive).toHaveBeenCalledWith(expect.any(String), { lat: 45, lon: 14 }, {
    radiusM: 100, includeGaze: true, tags: undefined, includeTrack: false, mediaType: undefined,
  });
  expect(output.mock.calls).toEqual([[JSON.stringify([{ ...hits[0], clip: leanClip }]) + '\n']]);
});

it('lists flight groups as lean JSON while honoring clip filters', async () => {
  const grouped = [{ flightId: 'first', clips: [{ ...clip, splitFromKey: null }] }];
  vi.mocked(listArchiveFlights).mockReturnValue(grouped);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  await main(['node', 'drone-path', 'archive', 'list', '--group-by', 'flight', '--status', 'online', '--json']);
  expect(listArchiveFlights).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({ availability: 'online' }),
    { includeTrack: false },
  );
  expect(output.mock.calls).toEqual([[JSON.stringify([{ flightId: 'first', clips: [{ ...leanClip, splitFromKey: null }] }]) + '\n']]);
  expect(error).not.toHaveBeenCalled();
});

it('collects each repeatable --tag for list and near', async () => {
  vi.mocked(listArchive).mockReturnValue([]);
  vi.mocked(nearArchive).mockReturnValue([]);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const flags = ['--tag', 'Castle', '--tag', 'Golden hour', '--json'];
  await main(['node', 'drone-path', 'archive', 'list', ...flags]);
  await main(['node', 'drone-path', 'archive', 'near', '45,14', ...flags]);
  expect(listArchive).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({ tags: ['Castle', 'Golden hour'] }),
    { includeTrack: false },
  );
  expect(nearArchive).toHaveBeenCalledWith(expect.any(String), { lat: 45, lon: 14 }, expect.objectContaining({
    radiusM: 100, tags: ['Castle', 'Golden hour'],
  }));
  expect(output.mock.calls).toEqual([['[]\n'], ['[]\n']]);
});

it('routes shots-at filters, sort order, and repeatable tags as JSON', async () => {
  const sampleFootprint = [
    { lat: 46.755, lon: 14.453 },
    { lat: 46.756, lon: 14.453 },
    { lat: 46.756, lon: 14.454 },
  ];
  const match: PointShotMatch = {
    clip: { ...clip, path: 'pier.mp4', availability: 'offline' },
    clipKey: 'pier.mp4',
    availability: 'offline',
    startSec: 30,
    endSec: 36,
    durationSec: 6,
    motionType: 'smooth-glide',
    smoothness: 0.92,
    meanCenterDistancePct: 10,
    framingStability: 0.98,
    closestSampleTimeSec: 32,
    footprint: sampleFootprint,
  };
  vi.mocked(findShotsAtPoint).mockReturnValue([match]);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

  await main([
    'node', 'drone-path', 'archive', 'shots-at', '46.7554,14.4532',
    '--min-duration', '4',
    '--status', 'offline',
    '--segment-type', 'smooth-glide',
    '--min-smoothness', '0.8',
    '--sort', 'closest-to-center',
    '--tag', 'Pier',
    '--tag', 'Golden hour',
    '--archive-db', 'query.sqlite',
    '--json',
  ]);

  expect(findShotsAtPoint).toHaveBeenCalledWith(
    path.resolve('query.sqlite'),
    { lat: 46.7554, lon: 14.4532 },
    {
      minDurationSec: 4,
      availability: 'offline',
      segmentType: 'smooth-glide',
      minSmoothness: 0.8,
      sortBy: 'closest-to-center',
      tags: ['Pier', 'Golden hour'],
      includeTrack: false,
    },
  );
  expect(output.mock.calls).toEqual([[JSON.stringify([{
    ...match,
    clip: { ...leanClip, path: 'pier.mp4', availability: 'offline' },
  }]) + '\n']]);
  expect(parseKeyframeSpecs(String(match.closestSampleTimeSec))).toEqual([{ kind: 'time', tSec: 32 }]);
  expect(error).not.toHaveBeenCalled();
});

it('supports negative shots-at coordinates, empty JSON arrays, and readable output', async () => {
  vi.mocked(findShotsAtPoint).mockReturnValueOnce([]);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

  await main(['node', 'drone-path', 'archive', 'shots-at', '-33.86,151.21', '--json']);
  expect(findShotsAtPoint).toHaveBeenLastCalledWith(
    expect.any(String),
    { lat: -33.86, lon: 151.21 },
    { sortBy: 'duration', includeTrack: false },
  );
  expect(output.mock.calls).toEqual([['[]\n']]);

  output.mockClear();
  const sampleFootprint = [
    { lat: 46.755, lon: 14.453 },
    { lat: 46.756, lon: 14.453 },
    { lat: 46.756, lon: 14.454 },
  ];
  vi.mocked(findShotsAtPoint).mockReturnValueOnce([
    {
      clip: { ...clip, path: 'pier.mp4', availability: 'online' },
      clipKey: 'pier.mp4',
      availability: 'online',
      startSec: 10,
      endSec: 16,
      durationSec: 6,
      motionType: 'smooth-glide',
      smoothness: 0.912,
      meanCenterDistancePct: 12.34,
      framingStability: 0.95,
      closestSampleTimeSec: 13.5,
      footprint: sampleFootprint,
    },
    {
      clip: { ...clip, path: 'legacy.mp4', availability: 'offline' },
      clipKey: 'legacy.mp4',
      availability: 'offline',
      startSec: 1,
      endSec: 5,
      durationSec: 4,
      motionType: 'orbit',
      smoothness: 0.85,
      meanCenterDistancePct: null,
      framingStability: null,
      closestSampleTimeSec: null,
      footprint: sampleFootprint,
    },
  ]);

  await main(['node', 'drone-path', 'archive', 'shots-at', '46.7554,14.4532']);
  expect(output.mock.calls).toEqual([
    ['smooth-glide 10.0s-16.0s (6.0s, smoothness 0.912, center 12.3%, stability 0.950, closest 13.5s) [online] pier.mp4\n'],
    ['orbit 1.0s-5.0s (4.0s, smoothness 0.850, center n/a, stability n/a, closest n/a) [offline] legacy.mp4\n'],
  ]);
  expect(error).not.toHaveBeenCalled();
});

it.each([
  [['near', '91,20'], 'expected a latitude,longitude pair'],
  [['near', '--unknown'], 'expected a latitude,longitude pair'],
  [['near', '46,14', '--radius', '-1'], 'expected a nonnegative distance'],
  [['list', '--in-bbox', '5,0,2,0'], 'expected south latitude'],
  [['list', '--status', 'ok'], 'expected online or offline'],
  [['list', '--after', '2025-02-01', '--before', '2025-01-01'], 'expected --after at or before --before'],
  [['list', '--min-smoothness', '1.5'], 'expected a smoothness score between 0 and 1'],
  [['list', '--min-smoothness', '-0.1'], 'expected a smoothness score between 0 and 1'],
  [['shots-at', '91,20'], 'expected a latitude,longitude pair'],
  [['shots-at', '--unknown'], 'expected a latitude,longitude pair'],
  [['shots-at', '46,14', '--min-duration', '-1'], 'expected a non-negative duration in seconds'],
  [['shots-at', '46,14', '--status', 'ok'], 'expected online or offline'],
  [['shots-at', '46,14', '--min-smoothness', '1.5'], 'expected a smoothness score between 0 and 1'],
  [['shots-at', '46,14', '--min-smoothness', '-0.1'], 'expected a smoothness score between 0 and 1'],
])('rejects invalid query arguments %j', async (args, message) => {
  const previous = process.exitCode;
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  try {
    await main(['node', 'drone-path', 'archive', ...args]);
    expect(process.exitCode).toBe(1);
    expect(error.mock.calls).toEqual([[expect.stringContaining(`[drone-path] ERROR: ${message}`)]]);
    expect(output).not.toHaveBeenCalled();
  } finally {
    process.exitCode = previous;
  }
});

it.each([
  [['list', '--segment-type', 'invalid-shot']],
  [['shots-at', '46,14', '--segment-type', 'invalid-shot']],
  [['shots-at', '46,14', '--sort', 'invalid-sort']],
])('rejects invalid choices via Commander %j', async (args) => {
  const previous = process.exitCode;
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  try {
    await main(['node', 'drone-path', 'archive', ...args]);
    expect(process.exitCode).toBe(1);
    expect(error.mock.calls).toEqual([[expect.stringContaining('Allowed choices are')]]);
    expect(output).not.toHaveBeenCalled();
  } finally {
    process.exitCode = previous;
  }
});


it('routes archive export commands through the list filters', async () => {
  await main(['node', 'drone-path', 'archive', 'export-map', 'out.html',
    '--archive-db', 'query.sqlite', '--status', 'offline', '--redact-launch', '150', '--include-gaze', '--offline']);
  await main(['node', 'drone-path', 'archive', 'export-tracks', 'out.kmz', '--after', '2025-01-01']);
  expect(exportArchiveMap).toHaveBeenCalledWith(path.resolve('query.sqlite'), 'out.html', {
    filters: expect.objectContaining({ availability: 'offline' }), redactLaunchM: 150, includeGaze: true,
    offline: true,
  });
  expect(exportArchiveTracks).toHaveBeenCalledWith(expect.any(String), 'out.kmz', {
    filters: expect.objectContaining({ afterMs: parseDateBound('2025-01-01') }), redactLaunchM: undefined,
  });
});

it('queries ranked segments when --segment-type or --min-smoothness is given', async () => {
  const segments: ArchiveSegment[] = [{
    clip,
    type: 'smooth-glide',
    startSec: 2,
    endSec: 14,
    durationSec: 12,
    smoothness: 0.912,
    exposureStable: true,
    meanSpeedMps: 4.5,
    meanYawRateDegPerSec: 0.2,
  }];
  vi.mocked(listArchiveSegments).mockReturnValue(segments);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  await main([
    'node', 'drone-path', 'archive', 'list',
    '--segment-type', 'smooth-glide', '--min-smoothness', '0.7', '--archive-db', 'query.sqlite', '--json',
  ]);
  expect(listArchiveSegments).toHaveBeenCalledWith(path.resolve('query.sqlite'), {
    bbox: undefined, afterMs: undefined, beforeMs: undefined, minDistanceM: undefined, availability: undefined,
    segmentType: 'smooth-glide', minSmoothness: 0.7,
  }, false);
  expect(listArchive).not.toHaveBeenCalled();
  expect(output.mock.calls).toEqual([[JSON.stringify([{ ...segments[0], clip: leanClip }]) + '\n']]);
  expect(error).not.toHaveBeenCalled();
});

it('keeps --group-by flight routing when combined with segment filters', async () => {
  const grouped = [{ flightId: 'first', clips: [{ ...clip, splitFromKey: null }] }];
  vi.mocked(listArchiveFlights).mockReturnValue(grouped);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  await main([
    'node', 'drone-path', 'archive', 'list', '--group-by', 'flight', '--segment-type', 'orbit', '--json',
  ]);
  expect(listArchiveFlights).toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({ segmentType: 'orbit' }),
    { includeTrack: false },
  );
  expect(listArchiveSegments).not.toHaveBeenCalled();
  expect(output.mock.calls).toEqual([[JSON.stringify([{ flightId: 'first', clips: [{ ...leanClip, splitFromKey: null }] }]) + '\n']]);
});

it('prints custom flight names in --group-by flight text and JSON output', async () => {
  const grouped = [{ flightId: 'first', name: 'Hochosterwitz Castle', clips: [{ ...clip, splitFromKey: null }] }];
  vi.mocked(listArchiveFlights).mockReturnValue(grouped);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  await main(['node', 'drone-path', 'archive', 'list', '--group-by', 'flight']);
  expect(output.mock.calls[0]?.[0]).toBe('Flight Hochosterwitz Castle (first)\n');
});

it('routes archive export-markers through all list filters', async () => {
  await main([
    'node', 'drone-path', 'archive', 'export-markers', 'shots.fcpxml',
    '--archive-db', 'query.sqlite',
    '--in-bbox', '1,2,3,4',
    '--after', '2025-01-01',
    '--before', '2025-02-01',
    '--min-dist', '150',
    '--status', 'online',
    '--segment-type', 'orbit',
    '--min-smoothness', '0.75',
  ]);
  expect(exportArchiveMarkers).toHaveBeenCalledWith(path.resolve('query.sqlite'), 'shots.fcpxml', {
    filters: {
      bbox: { minLat: 1, minLon: 2, maxLat: 3, maxLon: 4 },
      afterMs: parseDateBound('2025-01-01'),
      beforeMs: parseDateBound('2025-02-01'),
      minDistanceM: 150,
      availability: 'online',
      segmentType: 'orbit',
      minSmoothness: 0.75,
    },
  });
});

it('routes archive sharpness queries with time-range, paging, and NDJSON export', async () => {
  const timeline = {
    clipPath: 'flight.mp4',
    clipKey: 'flight.mp4',
    availability: 'offline' as const,
    tags: [],
    analyzed: true,
    run: {
      runId: 2,
      clipKey: 'flight.mp4',
      fingerprintKey: '{"size":1,"mtimeMs":1}',
      method: 'ffmpeg-blurdetect',
      version: '1',
      settings: { mode: 'sampled' as const, stride: 30, analysisWidth: 640, minEdgeCoverage: 0.002 },
      sampleCount: 10,
      analyzedAtMs: 1000,
    },
    totalSamples: 5,
    limit: 2,
    offset: 1,
    truncated: true,
    samples: [
      { frameIndex: 30, tSec: 1, sharpnessScore: 50, edgeCoverage: 0.01 },
      { frameIndex: 60, tSec: 2, sharpnessScore: null, edgeCoverage: 0.0005 },
    ],
  };
  vi.mocked(getArchiveSharpness).mockReturnValue(timeline);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);

  await main([
    'node', 'drone-path', 'archive', 'sharpness', 'flight.mp4',
    '--archive-db', 'query.sqlite', '--mode', 'sampled',
    '--start-sec', '1', '--end-sec', '5', '--limit', '2', '--offset', '1', '--json',
  ]);
  expect(getArchiveSharpness).toHaveBeenCalledWith(path.resolve('query.sqlite'), 'flight.mp4', {
    mode: 'sampled', startSec: 1, endSec: 5, limit: 2, offset: 1,
  });
  expect(output.mock.calls).toEqual([[JSON.stringify(timeline) + '\n']]);

  output.mockClear();
  await main(['node', 'drone-path', 'archive', 'sharpness', 'flight.mp4', '--archive-db', 'query.sqlite']);
  expect(output.mock.calls).toEqual([
    ['flight.mp4 [offline] (sampled, stride 30, 5 matching sample(s))\n'],
    ['  frame 30 (1.000s): sharpness 50.00 (edge coverage 1.00%)\n'],
    ['  frame 60 (2.000s): sharpness n/a (edge coverage 0.05%)\n'],
    ['  ... showing 2 of 5 sample(s) (use --offset/--limit or --ndjson)\n'],
  ]);

  output.mockClear();
  vi.mocked(exportArchiveSharpnessNdjson).mockReturnValue({
    clipPath: 'flight.mp4',
    clipKey: 'flight.mp4',
    availability: 'offline',
    tags: [],
    run: timeline.run,
    count: 2,
    ndjson: '{"frameIndex":30}\n{"frameIndex":60}\n',
  });
  await main([
    'node', 'drone-path', 'archive', 'sharpness', 'flight.mp4',
    '--archive-db', 'query.sqlite', '--ndjson', '--out', 'out.ndjson',
  ]);
  expect(exportArchiveSharpnessNdjson).toHaveBeenCalledWith(path.resolve('query.sqlite'), 'flight.mp4', {
    mode: undefined, startSec: undefined, endSec: undefined, outPath: 'out.ndjson', overwrite: false,
  });
  expect(output.mock.calls).toEqual([['{"frameIndex":30}\n{"frameIndex":60}\n']]);

  await main([
    'node', 'drone-path', 'archive', 'sharpness', 'flight.mp4',
    '--archive-db', 'query.sqlite', '--out', 'out.ndjson', '--overwrite',
  ]);
  expect(exportArchiveSharpnessNdjson).toHaveBeenLastCalledWith(path.resolve('query.sqlite'), 'flight.mp4', {
    mode: undefined, startSec: undefined, endSec: undefined, outPath: 'out.ndjson', overwrite: true,
  });
});

it('forwards --media-type to list, near, shots-at, export-map, and export-tracks', async () => {
  vi.mocked(listArchive).mockReturnValue([]);
  vi.mocked(nearArchive).mockReturnValue([]);
  vi.mocked(findShotsAtPoint).mockReturnValue([]);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);

  await main(['node', 'drone-path', 'archive', 'list', '--media-type', 'photo', '--json']);
  expect(listArchive).toHaveBeenLastCalledWith(
    expect.any(String),
    expect.objectContaining({ mediaType: 'photo' }),
    { includeTrack: false },
  );

  await main(['node', 'drone-path', 'archive', 'near', '46.5,14.3', '--media-type', 'photo', '--json']);
  expect(nearArchive).toHaveBeenLastCalledWith(
    expect.any(String), { lat: 46.5, lon: 14.3 }, expect.objectContaining({ radiusM: 100, mediaType: 'photo' }),
  );

  await main(['node', 'drone-path', 'archive', 'shots-at', '46.5,14.3', '--media-type', 'video', '--json']);
  expect(findShotsAtPoint).toHaveBeenLastCalledWith(
    expect.any(String), { lat: 46.5, lon: 14.3 }, expect.objectContaining({ mediaType: 'video' }),
  );

  await main(['node', 'drone-path', 'archive', 'export-map', 'out.html', '--media-type', 'photo']);
  expect(exportArchiveMap).toHaveBeenLastCalledWith(
    expect.any(String), 'out.html', expect.objectContaining({ filters: expect.objectContaining({ mediaType: 'photo' }) }),
  );

  await main(['node', 'drone-path', 'archive', 'export-tracks', 'out.gpx', '--media-type', 'video']);
  expect(exportArchiveTracks).toHaveBeenLastCalledWith(
    expect.any(String), 'out.gpx', expect.objectContaining({ filters: expect.objectContaining({ mediaType: 'video' }) }),
  );

  expect(output.mock.calls).toEqual([['[]\n'], ['[]\n'], ['[]\n']]);
});

it('fails fast when export-markers or segment list is invoked with --media-type photo', async () => {
  const previous = process.exitCode;
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  try {
    await main(['node', 'drone-path', 'archive', 'export-markers', 'out.csv', '--media-type', 'photo']);
    expect(process.exitCode).toBe(1);
    expect(exportArchiveMarkers).not.toHaveBeenCalled();
    expect(error.mock.calls.at(-1)?.[0]).toContain('export-markers only supports video recordings');

    process.exitCode = previous;
    await main(['node', 'drone-path', 'archive', 'list', '--segment-type', 'orbit', '--media-type', 'photo']);
    expect(process.exitCode).toBe(1);
    expect(listArchiveSegments).not.toHaveBeenCalled();
    expect(error.mock.calls.at(-1)?.[0]).toContain('shot segment filters only apply to video recordings');

    process.exitCode = previous;
    await main(['node', 'drone-path', 'archive', 'list', '--group-by', 'flight', '--min-smoothness', '0.5', '--media-type', 'photo']);
    expect(process.exitCode).toBe(1);
    expect(listArchiveFlights).not.toHaveBeenCalled();
    expect(error.mock.calls.at(-1)?.[0]).toContain('shot segment filters only apply to video recordings');
  } finally {
    process.exitCode = previous;
  }
});

it('supports --fields selection, dotted video.*, --fields all, and track opt-in across query commands', async () => {
  const fullClip: ArchiveClip = {
    ...clip,
    video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 600, width: 1920, height: 1080, durationSec: 20 },
    telemetry: { source: 'cammeta', method: 'dvtm-packets', fixCount: 2, noLock: 0, trackDistanceM: 45 },
    bbox: { minLat: 46, minLon: 14, maxLat: 46.01, maxLon: 14.01 },
    track: [[{ lat: 46, lon: 14, tSec: 0 }, { lat: 46.01, lon: 14.01, tSec: 20 }]],
  };
  vi.mocked(listArchive).mockReturnValue([fullClip]);
  vi.mocked(listArchiveFlights).mockReturnValue([{ flightId: 'f1', clips: [{ ...fullClip, splitFromKey: 'prev.mp4' }] }]);
  vi.mocked(listArchiveSegments).mockReturnValue([{
    clip: fullClip, type: 'orbit', startSec: 1, endSec: 5, durationSec: 4,
    smoothness: 0.9, exposureStable: true, meanSpeedMps: 3, meanYawRateDegPerSec: 10,
  }]);
  vi.mocked(nearArchive).mockReturnValue([{ clip: fullClip, tSec: 2, distanceM: 5, matchType: 'track' }]);
  vi.mocked(findShotsAtPoint).mockReturnValue([{
    clip: fullClip, clipKey: fullClip.path, availability: 'online',
    startSec: 1, endSec: 5, durationSec: 4, motionType: 'orbit', smoothness: 0.9,
    meanCenterDistancePct: 15, framingStability: 0.95, closestSampleTimeSec: 3,
    footprint: [{ lat: 46, lon: 14 }],
  }]);

  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);

  await main(['node', 'drone-path', 'archive', 'list', '--json', '--fields', 'path,video.durationSec,video.fps']);
  expect(listArchive).toHaveBeenLastCalledWith(expect.any(String), expect.any(Object), { includeTrack: false });
  expect(JSON.parse(String(output.mock.calls[0]?.[0]))).toEqual([
    { path: 'flight.mp4', video: { durationSec: 20, fps: fullClip.video?.fps } },
  ]);

  output.mockClear();
  await main(['node', 'drone-path', 'archive', 'list', '--group-by', 'flight', '--json', '--fields', 'path,splitFromKey']);
  expect(listArchiveFlights).toHaveBeenLastCalledWith(expect.any(String), expect.any(Object), { includeTrack: false });
  expect(JSON.parse(String(output.mock.calls[0]?.[0]))).toEqual([
    { flightId: 'f1', clips: [{ path: 'flight.mp4', splitFromKey: 'prev.mp4' }] },
  ]);

  output.mockClear();
  await main(['node', 'drone-path', 'archive', 'list', '--segment-type', 'orbit', '--json', '--fields', 'track']);
  expect(listArchiveSegments).toHaveBeenLastCalledWith(expect.any(String), expect.any(Object), true);
  expect(JSON.parse(String(output.mock.calls[0]?.[0]))[0].clip).toEqual({ track: fullClip.track });

  output.mockClear();
  await main(['node', 'drone-path', 'archive', 'near', '46,14', '--json', '--fields', 'all']);
  expect(nearArchive).toHaveBeenLastCalledWith(
    expect.any(String), { lat: 46, lon: 14 }, expect.objectContaining({ includeTrack: true }),
  );
  expect(JSON.parse(String(output.mock.calls[0]?.[0]))[0].clip).toEqual(fullClip);

  output.mockClear();
  await main(['node', 'drone-path', 'archive', 'shots-at', '46,14', '--json', '--fields', 'path,telemetry']);
  expect(findShotsAtPoint).toHaveBeenLastCalledWith(
    expect.any(String), { lat: 46, lon: 14 }, expect.objectContaining({ includeTrack: false }),
  );
  expect(JSON.parse(String(output.mock.calls[0]?.[0]))[0].clip).toEqual({
    path: 'flight.mp4',
    telemetry: fullClip.telemetry,
  });
});

it.each([
  [['list', '--fields', 'path'], '--fields requires --json'],
  [['near', '46,14', '--fields', 'path'], '--fields requires --json'],
  [['shots-at', '46,14', '--fields', 'path'], '--fields requires --json'],
  [['list', '--json', '--fields', 'splitFromKey'], 'unknown --fields field: splitFromKey'],
  [['list', '--json', '--fields', ''], 'expected non-empty field names in --fields'],
  [['near', '46,14', '--json', '--fields', 'video.bogus'], 'unknown --fields field: video.bogus'],
])('rejects invalid --fields usage %j', async (args, message) => {
  const previous = process.exitCode;
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  try {
    await main(['node', 'drone-path', 'archive', ...args]);
    expect(process.exitCode).toBe(1);
    expect(error.mock.calls).toEqual([[expect.stringContaining(`[drone-path] ERROR: ${message}`)]]);
    expect(output).not.toHaveBeenCalled();
  } finally {
    process.exitCode = previous;
  }
});
