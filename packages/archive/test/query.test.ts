import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { DEG_TO_RAD, METERS_PER_DEGREE, normalizeLongitude } from 'drone-path-core/geo';
import { DEFAULT_CAMERA_FOV, projectGroundFootprint } from 'drone-path-core/ground-footprint';
import type { GroundCamera } from 'drone-path-core/ground-footprint';

import { cleanupTmpDirs, probeFixture, tmpDir } from '../../../test/fixtures/core.js';
import { dateRangeToBounds } from '../src/camera-time.js';
import type { GazeSample } from '../src/gaze.js';
import {
  ARCHIVE_AVAILABILITIES,
  findShotsAtPoint,
  listArchive,
  listArchiveClipOverviews,
  listArchiveFlightOverviews,
  listArchiveFlights,
  listArchiveSegments,
  listArchiveVideos,
  nearArchive,
  parseDateBound,
  pruneArchiveOffline,
  readArchivePointFraming,
  readArchiveVideos,
  setArchiveFlightName,
  updateArchiveClipTags,
} from '../src/query.js';
import type { ArchiveAvailability } from '../src/query.js';
import { decimateSegments } from '../src/scan-track.js';
import type { SparseSample } from '../src/scan-track.js';
import { ArchiveStore, CLIP_FINGERPRINT_VERSION } from '../src/store.js';
import type { ClipUpdate, IndexedClip } from '../src/store.js';

afterEach(cleanupTmpDirs);

describe('archive availability single source', () => {
  it('pins the availability literals', () => {
    expect(ARCHIVE_AVAILABILITIES).toEqual(['online', 'offline']);
  });

  it('derives the same union as the indexed clip availability', () => {
    const availability: IndexedClip['availability'] = 'online';
    const derived: ArchiveAvailability = availability;
    expect(derived).toBe(availability);
  });
});

const time = '2025-02-02T06:00:00+06:00';

function clip(
  key: string, samples: SparseSample[], availability: ClipUpdate['availability'] = 'online',
  cameraCreationTime: string | null = time, trackDistanceM = 500,
): ClipUpdate {
  const lat = samples.map((sample) => sample.lat);
  const lon = samples.map((sample) => sample.lon);
  const mtimeMs = Date.parse('2025-02-02');
  return {
    key, availability, samples, overview: [],
    fingerprint: { size: 1, mtimeMs, srtSize: null, srtMtimeMs: null, schemaVersion: CLIP_FINGERPRINT_VERSION },
    record: {
      path: key, size: 1, mtimeMs, cameraCreationTime, video: null,
      status: samples.length ? 'ok' : 'no-telemetry',
      telemetry: samples.length ? {
        source: 'srt', method: 'srt-cues', fixCount: samples.length, noLock: 0, trackDistanceM,
      } : null,
      bbox: samples.length ? {
        minLat: Math.min(...lat), maxLat: Math.max(...lat),
        minLon: Math.min(...lon), maxLon: Math.max(...lon),
      } : null,
      track: [], error: null,
    },
  };
}

function index(...clips: ClipUpdate[]): string {
  const db = path.join(tmpDir(), 'archive.sqlite');
  const store = new ArchiveStore(db);
  try {
    store.commit(0, clips, [], [], []);
  } finally {
    store.close();
  }
  return db;
}

it('combines inclusive bbox, date, distance, and offline availability filters', () => {
  const points = [{ lat: 30, lon: -179, tSec: 1, segment: 0 }];
  const db = index(
    clip('z', points, 'offline'),
    clip('no-zone', points, 'offline', '2025-02-02T00:00:00'),
    clip('no-tag', points, 'offline', null),
    clip('invalid-tag', points, 'offline', '2025-02-30T00:00:00Z'),
    clip('too-early', points, 'offline', '2025-02-01T23:59:59Z'),
    clip('upper-bound', points, 'offline', '2025-02-03T00:00:00Z'),
    clip('too-short', points, 'offline', time, 499),
    clip('online', points),
    clip('no-track', [], 'offline'),
    clip('a', [{ ...points[0], lon: 175 }], 'offline'),
    clip('outside', [{ ...points[0], lon: 170 }], 'offline'),
  );
  expect(listArchive(db, {
    bbox: { minLat: 29, maxLat: 30, minLon: 175, maxLon: -179 },
    afterMs: parseDateBound('2025-02-02'),
    beforeMs: parseDateBound('2025-02-03'),
    minDistanceM: 500,
    availability: 'offline',
  }).map(({ path: name, availability }) => [name, availability])).toEqual([['a', 'offline'], ['z', 'offline']]);
  expect(listArchive(db)).toHaveLength(11);
});

it('ranks near clips, includes offline data, and does not interpolate over gaps', () => {
  const samples = [
    { lat: 1, lon: 179.99, tSec: 2, segment: 0 },
    { lat: 1, lon: -179.99, tSec: 10, segment: 0 },
  ];
  const db = index(
    clip('second', [{ lat: 1.0005, lon: 179.9999, tSec: 3, segment: 0 }]),
    clip('tie', samples, 'offline'),
    clip('first', samples),
    clip('gap', [samples[0], { ...samples[1], segment: 1 }]),
    clip('none', []),
  );
  const hits = nearArchive(db, { lat: 1, lon: 180 }, { radiusM: 100 });
  expect(hits.map(({ clip: { path: name }, matchType }) => [name, matchType])).toEqual([
    ['first', 'track'], ['tie', 'track'], ['second', 'track'],
  ]);
  expect(hits[0].tSec).toBeCloseTo(6, 8);
  expect(hits[1].clip.availability).toBe('offline');
  expect(hits[2].tSec).toBe(3);
  expect(nearArchive(db, { lat: -30, lon: 0 }, { radiusM: 100 })).toEqual([]);
});

it('attaches full tracks to near hits only when includeTrack is on', () => {
  const samples = [{ lat: 1, lon: 1, tSec: 0, segment: 0 }];
  const track = [[{ lat: 1, lon: 1, tSec: 0 }, { lat: 1.0001, lon: 1, tSec: 1 }]];
  const entry = clip('tracked', samples);
  const db = index({ ...entry, record: { ...entry.record, track } });
  expect(nearArchive(db, { lat: 1, lon: 1 }, { radiusM: 10 }).map((hit) => hit.clip.track)).toEqual([track]);
  expect(nearArchive(db, { lat: 1, lon: 1 }, { radiusM: 10, includeTrack: false }).map((hit) => hit.clip.track)).toEqual([[]]);
});

it('finds a match in segment 31 via indexed spatial samples even when the 60-point overview drops it', () => {
  const segments = Array.from({ length: 31 }, (_, seg) => {
    const baseLat = seg === 30 ? 46.6 : 10.0 + seg * 0.01;
    const baseLon = seg === 30 ? 14.2 : 10.0 + seg * 0.01;
    return [
      { lat: baseLat, lon: baseLon, tSec: seg * 10 },
      { lat: baseLat + 0.001, lon: baseLon + 0.001, tSec: seg * 10 + 1 },
    ];
  });
  const overview = decimateSegments(segments, 60, 12);
  expect(overview).toHaveLength(30);

  const samples: SparseSample[] = segments.flatMap((pts, segment) =>
    pts.map((pt) => ({ ...pt, segment })),
  );
  const entry = {
    ...clip('many-segments.mp4', samples),
    overview,
  };
  const db = index(entry);

  const overviews = listArchiveFlightOverviews(db);
  expect(overviews[0].clips[0].track).toHaveLength(30);
  expect(listArchiveClipOverviews(db).map(({ path: name, track }) => [name, track.length]))
    .toEqual([['many-segments.mp4', 30]]);

  const hits = nearArchive(db, { lat: 46.6005, lon: 14.2005 }, { radiusM: 5000, includeGaze: false });
  expect(hits).toHaveLength(1);
  expect(hits[0].clip.path).toBe('many-segments.mp4');
});

it('lists an indexed antimeridian crossing in a narrow wrapped viewport and excludes it near Greenwich', () => {
  const db = index(
    clip('crossing', [
      { lat: 10, lon: 179, tSec: 1, segment: 0 },
      { lat: 10, lon: -179, tSec: 2, segment: 0 },
    ]),
    clip('greenwich', [{ lat: 10, lon: 0, tSec: 1, segment: 0 }]),
  );
  const viewport = { minLat: 9, maxLat: 11 };
  expect(listArchive(db, {
    bbox: { ...viewport, minLon: 179.5, maxLon: -179.5 },
  }).map(({ path: name }) => name)).toEqual(['crossing']);
  expect(listArchive(db, {
    bbox: { ...viewport, minLon: -0.5, maxLon: 0.5 },
  }).map(({ path: name }) => name)).toEqual(['greenwich']);
});

it('lists segments of an antimeridian crossing in a narrow wrapped viewport and excludes them near Greenwich', () => {
  const shot = {
    type: 'smooth-glide' as const, startSec: 0, endSec: 2, durationSec: 2,
    smoothness: 0.9, exposureStable: true, meanSpeedMps: 4, meanYawRateDegPerSec: 0.5,
  };
  const crossing = clip('crossing', [
    { lat: 10, lon: 179, tSec: 1, segment: 0 },
    { lat: 10, lon: -179, tSec: 2, segment: 0 },
  ]);
  crossing.segments = [shot, { ...shot, startSec: 2, endSec: 4, smoothness: 0.8 }];
  const greenwich = clip('greenwich', [{ lat: 10, lon: 0, tSec: 1, segment: 0 }]);
  greenwich.segments = [shot];
  const db = index(crossing, greenwich);
  const viewport = { minLat: 9, maxLat: 11 };
  expect(listArchiveSegments(db, {
    bbox: { ...viewport, minLon: 179.5, maxLon: -179.5 },
  }).map(({ clip: c, startSec }) => [c.path, startSec])).toEqual([['crossing', 0], ['crossing', 2]]);
  expect(listArchiveSegments(db, {
    bbox: { ...viewport, minLon: -0.5, maxLon: 0.5 },
  }).map(({ clip: c }) => c.path)).toEqual(['greenwich']);
});

it('matches overview clips in a wide viewport by their full track, not the decimated overview', () => {
  const wide = clip('wide', [
    { lat: 10, lon: 179, tSec: 1, segment: 0 },
    { lat: 10, lon: -179, tSec: 3, segment: 0 },
  ]);
  wide.record.track = [[{ lat: 10, lon: 179, tSec: 1 }, { lat: 10, lon: 0, tSec: 2 }, { lat: 10, lon: -179, tSec: 3 }]];
  const db = index(wide);
  const filters = { bbox: { minLat: 9, maxLat: 11, minLon: -0.5, maxLon: 0.5 } };
  expect(listArchive(db, filters).map(({ path: name }) => name)).toEqual(['wide']);
  expect(listArchiveClipOverviews(db, filters).map(({ path: name }) => name)).toEqual(['wide']);
});

it('keeps arcs that reach outside the raw latitude bounds in the SQL prefilter', () => {
  const db = index(clip('arc', [
    { lat: 60, lon: -60, tSec: 2, segment: 0 },
    { lat: 60, lon: 60, tSec: 10, segment: 0 },
  ]));
  const lat = Math.atan(Math.tan(Math.PI / 3) / 0.5) * 180 / Math.PI;
  const hits = nearArchive(db, { lat, lon: 0 }, { radiusM: 1 });
  expect(hits).toHaveLength(1);
  expect(hits[0].tSec).toBeCloseTo(6, 8);
});

it('assembles filtered flight members in recording order with their split predecessor', () => {
  const samples = [{ lat: 46, lon: 14, tSec: 0, segment: 0 }, { lat: 46.0002, lon: 14, tSec: 20, segment: 0 }];
  const first = clip('DJI_9999.MP4', samples, 'offline');
  first.record.video = probeFixture({ durationSec: 20 });
  first.fingerprint.size = first.record.size = 4_000_000_000;
  const next = clip('DJI_0000.MP4', [
    { ...samples[1], tSec: 0 }, { ...samples[1], tSec: 15 },
  ], 'online', '2025-02-02T00:00:20Z');
  next.record.video = probeFixture({ durationSec: 15 });
  const db = index(next, first);
  const [flight] = listArchiveFlights(db);
  expect(listArchiveFlights(db)).toEqual([{
    flightId: expect.any(String),
    clips: [
      { ...first.record, mediaType: 'video', availability: 'offline', splitFromKey: null, tags: [] },
      { ...next.record, mediaType: 'video', availability: 'online', splitFromKey: first.key, tags: [] },
    ],
  }]);
  expect(listArchiveFlights(db, { availability: 'online' })).toEqual([{ ...flight, clips: [flight.clips[1]] }]);
  expect(listArchiveFlightOverviews(db, { afterMs: Date.parse('2025-02-02T00:00:01Z') })).toEqual([
    { ...flight, clips: [flight.clips[1]], startMs: Date.parse(time) },
  ]);
  expect(listArchive(db)).toEqual([
    { ...next.record, mediaType: 'video', availability: 'online', tags: [] }, { ...first.record, mediaType: 'video', availability: 'offline', tags: [] },
  ]);

  const store = new ArchiveStore(db);
  try {
    store.commit(store.snapshot().revision, [], [], [], [first.key]);
  } finally {
    store.close();
  }
  const [remaining] = listArchiveFlights(db);
  expect(remaining.flightId).not.toBe(flight.flightId);
  expect(remaining.clips).toEqual([{ ...next.record, mediaType: 'video', availability: 'online', splitFromKey: null, tags: [] }]);
});

it('exposes custom flight names on flight queries and matches them in query filters', () => {
  const first = clip('DJI_0001.MP4', [{ lat: 46, lon: 14, tSec: 0, segment: 0 }], 'online');
  const second = clip('DJI_0002.MP4', [{ lat: 46.5, lon: 14.5, tSec: 0, segment: 0 }], 'offline', '2025-02-03T10:00:00Z');
  const db = index(first, second);
  const [flight1, flight2] = listArchiveFlights(db);

  expect(setArchiveFlightName(db, flight1.flightId, 'Hochosterwitz Castle')).toBe('Hochosterwitz Castle');
  expect(setArchiveFlightName(db, flight2.flightId, 'Dolomites Pass')).toBe('Dolomites Pass');

  expect(listArchiveFlights(db).map(({ flightId, name }) => ({ flightId, name }))).toEqual([
    { flightId: flight1.flightId, name: 'Hochosterwitz Castle' },
    { flightId: flight2.flightId, name: 'Dolomites Pass' },
  ]);
  expect(listArchiveFlightOverviews(db, { query: 'dolomites' }).map(({ flightId, name }) => ({ flightId, name }))).toEqual([
    { flightId: flight2.flightId, name: 'Dolomites Pass' },
  ]);

  expect(setArchiveFlightName(db, flight2.flightId, null)).toBeNull();
  const afterClear = listArchiveFlights(db).find(({ flightId }) => flightId === flight2.flightId);
  expect(afterClear?.name).toBeUndefined();
});
it('finds a gaze match outside the track radius without adding gaze to SRT clips', () => {
  const point = { lat: 45, lon: -180 };
  const far = { lat: 45.004, lon: 179.999, tSec: 7, segment: 0 };
  const dvtm = clip('dvtm', [far], 'offline');
  dvtm.record.telemetry = {
    source: 'cammeta', method: 'dvtm-packets', fixCount: 1, noLock: 0, trackDistanceM: 0,
  };
  const polygon = [
    { lat: 44.999, lon: 179.999 }, { lat: 44.999, lon: -179.999 },
    { lat: 45.001, lon: -179.999 }, { lat: 45.001, lon: 179.999 },
  ];
  dvtm.gaze = [{ tSec: 7, polygon }];
  const db = index(dvtm, clip('srt', [far]));
  expect(nearArchive(db, point, { radiusM: 15 })).toEqual([]);
  expect(nearArchive(db, point, { radiusM: 15, includeGaze: true })).toMatchObject([
    { clip: { path: 'dvtm', availability: 'offline' }, matchType: 'gaze', tSec: 7, distanceM: 0, footprint: polygon },
  ]);
  expect(nearArchive(db, { lat: 45, lon: 0 }, { radiusM: 15, includeGaze: true })).toEqual([]);
  const combined = nearArchive(db, point, { radiusM: 500, includeGaze: true });
  expect(combined.map(({ matchType }) => matchType)).toEqual(['gaze', 'track', 'track']);
  expect(combined[0].footprint).toEqual(polygon);
  expect(combined[1].footprint).toBeUndefined();
  expect(combined[2].footprint).toBeUndefined();
});

function segmentedClips(): ClipUpdate[] {
  const points = [{ lat: 46, lon: 14, tSec: 1, segment: 0 }];
  const alpha = clip('alpha.mp4', points, 'online');
  alpha.segments = [
    {
      type: 'smooth-glide', startSec: 0, endSec: 5, durationSec: 5,
      smoothness: 0.72, exposureStable: true, meanSpeedMps: 4, meanYawRateDegPerSec: 0.5,
    },
    {
      type: 'reposition', startSec: 5, endSec: 8, durationSec: 3,
      smoothness: 0.3, exposureStable: false, meanSpeedMps: 7, meanYawRateDegPerSec: 60,
    },
  ];
  const beta = clip('beta.mp4', points, 'offline');
  beta.segments = [
    {
      type: 'smooth-glide', startSec: 2, endSec: 9, durationSec: 7,
      smoothness: 0.94, exposureStable: true, meanSpeedMps: 5, meanYawRateDegPerSec: 0.1,
    },
    {
      type: 'smooth-glide', startSec: 10, endSec: 14, durationSec: 4,
      smoothness: 0.65, exposureStable: true, meanSpeedMps: 4.5, meanYawRateDegPerSec: 0.2,
    },
  ];
  const gamma = clip('gamma.mp4', points, 'online');
  gamma.segments = [
    {
      type: 'hover', startSec: 0, endSec: 6, durationSec: 6,
      smoothness: 0.98, exposureStable: true, meanSpeedMps: 0.1, meanYawRateDegPerSec: 0,
    },
  ];
  return [alpha, beta, gamma];
}

it('lists and filters ranked segments and matching clips/flights', () => {
  const db = index(...segmentedClips());

  const ranked = listArchiveSegments(db, { segmentType: 'smooth-glide', minSmoothness: 0.7 });
  expect(ranked.map(({ clip: c, smoothness, startSec }) => [c.path, smoothness, startSec])).toEqual([
    ['beta.mp4', 0.94, 2],
    ['alpha.mp4', 0.72, 0],
  ]);
  expect(listArchiveSegments(db, { segmentType: 'smooth-glide', availability: 'online' })).toHaveLength(1);
  expect(listArchive(db, { segmentType: 'smooth-glide', minSmoothness: 0.8 }).map(({ path: p }) => p)).toEqual(['beta.mp4']);
  expect(listArchiveFlights(db, { segmentType: 'hover' }).map(({ clips }) => clips[0].path)).toEqual(['gamma.mp4']);
  expect(() => listArchiveSegments(db, { minSmoothness: 1.5 })).toThrow('expected a smoothness score between 0 and 1');
});

it('matches all exact tags case-insensitively across clip, flight, segment and point queries', () => {
  const db = index(...segmentedClips());
  updateArchiveClipTags(db, 'alpha.mp4', 'add', ['Castle', 'Golden hour']);
  updateArchiveClipTags(db, 'beta.mp4', 'add', ['Castle']);
  const tags = ['  cAsTlE  ', 'GOLDEN HOUR'];
  expect(listArchive(db, { tags })).toMatchObject([{ path: 'alpha.mp4', tags: ['Castle', 'Golden hour'] }]);
  expect(listArchiveClipOverviews(db, { tags })).toMatchObject([{ path: 'alpha.mp4', tags: ['Castle', 'Golden hour'] }]);
  expect(listArchiveFlightOverviews(db, { tags })).toMatchObject([{ clips: [{ path: 'alpha.mp4', tags: ['Castle', 'Golden hour'] }] }]);
  expect(listArchiveSegments(db, { tags, segmentType: 'smooth-glide' })).toMatchObject([
    { clip: { path: 'alpha.mp4', tags: ['Castle', 'Golden hour'] } },
  ]);
  expect(nearArchive(db, { lat: 46, lon: 14 }, { radiusM: 50, includeGaze: true, tags })).toMatchObject([
    { clip: { path: 'alpha.mp4', tags: ['Castle', 'Golden hour'] } },
  ]);
  expect(listArchive(db, { tags: ['cast'] })).toEqual([]);
  expect(nearArchive(db, { lat: 46, lon: 14 }, { radiusM: 50, includeGaze: true, tags: ['missing'] })).toEqual([]);
});

describe.for([
  {},
  { segmentType: 'smooth-glide' as const },
  { minSmoothness: 0.9 },
  { segmentType: 'smooth-glide' as const, minSmoothness: 0.7 },
  { segmentType: 'reposition' as const, minSmoothness: 0.5 },
])('segment filter %o', (filter) => {
  it('selects the same clips for clip listings and segment listings', () => {
    const db = index(...segmentedClips());
    const segmentClips = new Set(listArchiveSegments(db, filter).map(({ clip: c }) => c.path));
    expect(listArchive(db, filter).map(({ path: p }) => p).sort()).toEqual([...segmentClips].sort());
  });
});

it('lists decimated flight overviews without transferring full 500-point tracks', () => {
  const fullSegment = Array.from({ length: 100 }, (_, i) => ({
    lat: 46.6 + i * 0.0001,
    lon: 14.2 + i * 0.0001,
    tSec: i,
  }));
  const overviewSegment = [fullSegment[0], fullSegment[50], fullSegment[99]];
  const sample = clip('flight.mp4', [
    { lat: 46.6, lon: 14.2, tSec: 0, segment: 0 },
    { lat: 46.6099, lon: 14.2099, tSec: 99, segment: 0 },
  ]);
  sample.record.track = [fullSegment];
  sample.overview = [overviewSegment];

  const db = index(sample);
  const fullFlights = listArchiveFlights(db);
  expect(fullFlights[0].clips[0].track[0]).toHaveLength(100);

  const overviewFlights = listArchiveFlightOverviews(db);
  expect(overviewFlights).toHaveLength(1);
  expect(overviewFlights[0].clips[0].track).toEqual([overviewSegment]);
  expect(listArchiveFlights(db, {}, { overview: true })[0].clips[0].track).toEqual([overviewSegment]);
});

it('prunes offline clips via pruneArchiveOffline while keeping online clips intact', () => {
  const points = [{ lat: 46, lon: 14, tSec: 1, segment: 0 }];
  const db = index(
    clip('keep.mp4', points, 'online'),
    clip('gone-1.mp4', points, 'offline'),
    clip('gone-2.mp4', points, 'offline'),
  );
  expect(pruneArchiveOffline(db)).toBe(2);
  expect(listArchive(db).map(({ path: p }) => p)).toEqual(['keep.mp4']);
  expect(pruneArchiveOffline(db)).toBe(0);
});

it('filters by date range bounds, path query, GPS presence, and clip duration', () => {
  const points = [{ lat: 46.6, lon: 14.2, tSec: 1, segment: 0 }];
  const harbor = clip('Harbor\\DJI_0001.MP4', points, 'online', '2026-01-01T10:00:00Z');
  harbor.record.video = probeFixture({ durationSec: 12 });
  const ridge = clip('Alps\\DJI_0002.MP4', points, 'online', '2026-01-03T23:30:00Z');
  ridge.record.video = probeFixture({ durationSec: 45 });
  const noGps = clip('Alps\\DJI_0003.MP4', [], 'online', '2026-01-03T12:00:00Z');
  noGps.record.video = probeFixture({ durationSec: 30 });
  const undated = clip('Alps\\DJI_0004.MP4', points, 'online', null);
  undated.record.video = probeFixture({ durationSec: 20 });

  const db = index(harbor, ridge, noGps, undated);

  expect(dateRangeToBounds('2026-01-02', '2026-01-03')).toEqual({
    afterMs: Date.parse('2026-01-02T00:00:00.000Z'),
    beforeMs: Date.parse('2026-01-04T00:00:00.000Z'),
  });
  expect(dateRangeToBounds('', '')).toEqual({});
  expect(() => dateRangeToBounds('2026-02-30')).toThrow('expected an ISO date or timestamp with a time zone');

  expect(listArchive(db, dateRangeToBounds('2026-01-03', '2026-01-03')).map((c) => c.path)).toEqual([
    'Alps\\DJI_0002.MP4',
    'Alps\\DJI_0003.MP4',
  ]);
  expect(listArchive(db, { query: '  alps  ', hasGps: true }).map((c) => c.path)).toEqual([
    'Alps\\DJI_0002.MP4',
    'Alps\\DJI_0004.MP4',
  ]);
  expect(listArchive(db, { hasGps: false }).map((c) => c.path)).toEqual(['Alps\\DJI_0003.MP4']);
  expect(listArchive(db, { minDurationSec: 15, maxDurationSec: 35 }).map((c) => c.path)).toEqual([
    'Alps\\DJI_0003.MP4',
    'Alps\\DJI_0004.MP4',
  ]);
  expect(listArchiveFlights(db, { ...dateRangeToBounds('2026-01-01', '2026-01-01'), query: 'harbor' })).toHaveLength(1);
  expect(() => listArchive(db, { minDurationSec: -1 })).toThrow('expected a nonnegative minimum duration in seconds');
  expect(() => listArchiveSegments(db, { maxDurationSec: Number.NaN })).toThrow(
    'expected a nonnegative maximum duration in seconds',
  );
});

it('reads video metadata only for the requested indexed clips, keyed by the requested path', () => {
  const video = { fps: { num: 30000, den: 1001, value: 30000 / 1001, str: '30000/1001' }, frames: 300, width: 3840, height: 2160, durationSec: 10.01 };
  const withVideo = (key: string): ClipUpdate => {
    const update = clip(key, []);
    return { ...update, record: { ...update.record, video } };
  };
  const db = index(withVideo('/clips/a.mp4'), withVideo('/clips/b.mp4'), clip('/clips/no-video.mp4', []));

  const videos = readArchiveVideos(db, ['/clips/a.mp4', '/clips/a.mp4', '/clips/no-video.mp4', '/clips/missing.mp4']);

  expect([...videos]).toEqual([['/clips/a.mp4', video]]);
  expect(readArchiveVideos(db, [])).toEqual(new Map());
});

it('lists indexed clip paths with their video metadata', () => {
  const points = [{ lat: 30, lon: 10, tSec: 1, segment: 0 }];
  const db = index(clip('b', points), clip('a', [], 'offline'));
  expect(listArchiveVideos(db)).toEqual(listArchive(db).map(({ path: clipPath, video }) => ({ path: clipPath, video })));
});

function cameraForTarget(target: { lat: number; lon: number }, x: number, y: number, altitudeM = 100): GroundCamera {
  const halfW = Math.tan(DEFAULT_CAMERA_FOV.horizontalDeg * DEG_TO_RAD / 2);
  const halfH = Math.tan(DEFAULT_CAMERA_FOV.verticalDeg * DEG_TO_RAD / 2);
  const eastM = -x * halfW * altitudeM;
  const northM = -y * halfH * altitudeM;
  return {
    lat: target.lat + northM / METERS_PER_DEGREE,
    lon: normalizeLongitude(target.lon + eastM / (METERS_PER_DEGREE * Math.cos(target.lat * DEG_TO_RAD))),
    altitudeM,
    pitchDeg: -90,
    yawDeg: 0,
    rollDeg: 0,
  };
}

function gazeAt(tSec: number, camera: GroundCamera): GazeSample {
  return { tSec, polygon: projectGroundFootprint(camera)!, camera };
}

describe('findShotsAtPoint and readArchivePointFraming', () => {
  const pier = { lat: 46.7554, lon: 14.4532 };

  it('finds repeated passes, excludes track-only flybys, and supports filters and sort orders', () => {
    const pass1Cam = cameraForTarget(pier, 0.4, 0);
    const pass2Cam = cameraForTarget(pier, -0.1, 0);
    const orbitCam = cameraForTarget(pier, 0.2, 0);
    const awayCam: GroundCamera = { lat: pier.lat, lon: pier.lon, altitudeM: 50, pitchDeg: -45, yawDeg: 180, rollDeg: 0 };

    const pierClip = clip('pier.mp4', [
      { lat: pier.lat, lon: pier.lon, tSec: 0, segment: 0 },
      { lat: pier.lat, lon: pier.lon, tSec: 40, segment: 0 },
    ], 'offline');
    pierClip.record.telemetry = { source: 'cammeta', method: 'dvtm-packets', fixCount: 2, noLock: 0, trackDistanceM: 100 };
    pierClip.record.track = [[{ lat: pier.lat, lon: pier.lon, tSec: 0 }, { lat: pier.lat, lon: pier.lon, tSec: 40 }]];
    pierClip.segments = [
      {
        type: 'smooth-glide', startSec: 0, endSec: 40, durationSec: 40,
        smoothness: 0.92, exposureStable: true, meanSpeedMps: 5, meanYawRateDegPerSec: 0.2,
      },
    ];
    pierClip.gaze = [
      ...[10, 11, 12, 13].map((t) => gazeAt(t, pass1Cam)),
      gazeAt(20, cameraForTarget(pier, 2.5, 0)),
      ...[30, 31, 32, 33, 34, 35, 36].map((t) => gazeAt(t, pass2Cam)),
    ];

    const orbitClip = clip('orbit.mp4', [{ lat: pier.lat, lon: pier.lon, tSec: 0, segment: 0 }], 'online');
    orbitClip.record.telemetry = { source: 'cammeta', method: 'dvtm-packets', fixCount: 1, noLock: 0, trackDistanceM: 50 };
    orbitClip.segments = [
      {
        type: 'orbit', startSec: 0, endSec: 12, durationSec: 12,
        smoothness: 0.97, exposureStable: true, meanSpeedMps: 4, meanYawRateDegPerSec: 12,
      },
    ];
    orbitClip.gaze = [0, 1, 2, 3, 4].map((t) => gazeAt(t, orbitCam));

    const flybyDvtm = clip('flyby.mp4', [{ lat: pier.lat, lon: pier.lon, tSec: 0, segment: 0 }], 'online');
    flybyDvtm.record.telemetry = { source: 'cammeta', method: 'dvtm-packets', fixCount: 1, noLock: 0, trackDistanceM: 50 };
    flybyDvtm.segments = pierClip.segments;
    flybyDvtm.gaze = [0, 1, 2, 3, 4].map((t) => gazeAt(t, awayCam));

    const srtOverPier = clip('srt.mp4', [
      { lat: pier.lat, lon: pier.lon, tSec: 0, segment: 0 },
      { lat: pier.lat, lon: pier.lon, tSec: 10, segment: 0 },
    ], 'online');
    srtOverPier.segments = pierClip.segments;

    const db = index(pierClip, orbitClip, flybyDvtm, srtOverPier);

    // Closest-to-center puts pier 30..36 (10%) first, then orbit 0..4 (20%), then pier 10..13 (40%).
    const byCenter = findShotsAtPoint(db, pier, { sortBy: 'closest-to-center' });
    expect(byCenter.map((s) => ({
      path: s.clip.path, availability: s.availability, startSec: s.startSec, endSec: s.endSec,
      durationSec: s.durationSec, motionType: s.motionType, meanCenterDistancePct: s.meanCenterDistancePct,
      framingStability: s.framingStability, closestSampleTimeSec: s.closestSampleTimeSec,
    }))).toEqual([
      {
        path: 'pier.mp4', availability: 'offline', startSec: 30, endSec: 36, durationSec: 6,
        motionType: 'smooth-glide', meanCenterDistancePct: 10, framingStability: 1, closestSampleTimeSec: 30,
      },
      {
        path: 'orbit.mp4', availability: 'online', startSec: 0, endSec: 4, durationSec: 4,
        motionType: 'orbit', meanCenterDistancePct: 20, framingStability: 1, closestSampleTimeSec: 0,
      },
      {
        path: 'pier.mp4', availability: 'offline', startSec: 10, endSec: 13, durationSec: 3,
        motionType: 'smooth-glide', meanCenterDistancePct: 40, framingStability: 1, closestSampleTimeSec: 10,
      },
    ]);
    expect(byCenter[0].clip.track).toEqual(pierClip.record.track);

    // Duration descending (default) and smoothness descending.
    expect(findShotsAtPoint(db, pier).map((s) => [s.clip.path, s.startSec])).toEqual([
      ['pier.mp4', 30],
      ['orbit.mp4', 0],
      ['pier.mp4', 10],
    ]);
    expect(findShotsAtPoint(db, pier, { sortBy: 'smoothness', includeTrack: false }).map((s) => [
      s.clip.path, s.clip.track.length,
    ])).toEqual([
      ['orbit.mp4', 0],
      ['pier.mp4', 0],
      ['pier.mp4', 0],
    ]);

    // Filters: minDurationSec, segmentType, minSmoothness.
    expect(findShotsAtPoint(db, pier, { minDurationSec: 5 }).map((s) => [s.clip.path, s.availability])).toEqual([
      ['pier.mp4', 'offline'],
    ]);
    expect(findShotsAtPoint(db, pier, { segmentType: 'orbit' }).map((s) => s.clip.path)).toEqual(['orbit.mp4']);
    expect(findShotsAtPoint(db, pier, { minSmoothness: 0.95 }).map((s) => s.clip.path)).toEqual(['orbit.mp4']);

    // Per-sample framing timeline for Review on demand.
    expect(readArchivePointFraming(db, 'pier.mp4', pier, { startSec: 10, endSec: 25 })).toEqual([
      { tSec: 10, inFrame: true, x: 0.4, y: 0, centerDistancePct: 40 },
      { tSec: 11, inFrame: true, x: 0.4, y: 0, centerDistancePct: 40 },
      { tSec: 12, inFrame: true, x: 0.4, y: 0, centerDistancePct: 40 },
      { tSec: 13, inFrame: true, x: 0.4, y: 0, centerDistancePct: 40 },
      { tSec: 20, inFrame: false, x: 2.5, y: 0, centerDistancePct: 250 },
    ]);
    expect(readArchivePointFraming(db, 'missing.mp4', pier)).toEqual([]);
  });

  it('intersects with motion segment bounds before filtering duration and splits on telemetry breaks', () => {
    const cam = cameraForTarget(pier, 0, 0);
    const straddling = clip('straddle.mp4', [
      { lat: pier.lat, lon: pier.lon, tSec: 0, segment: 0 },
      { lat: pier.lat, lon: pier.lon, tSec: 10, segment: 0 },
    ]);
    straddling.segments = [
      {
        type: 'smooth-glide', startSec: 0, endSec: 5, durationSec: 5,
        smoothness: 0.9, exposureStable: true, meanSpeedMps: 4, meanYawRateDegPerSec: 0,
      },
      {
        type: 'smooth-glide', startSec: 5, endSec: 10, durationSec: 5,
        smoothness: 0.9, exposureStable: true, meanSpeedMps: 4, meanYawRateDegPerSec: 0,
      },
    ];
    // Continuous 6s in gaze (2..8), but split at segment boundary 5 -> two 3s ranges.
    straddling.gaze = [2, 3, 4, 5, 6, 7, 8].map((t) => gazeAt(t, cam));

    const broken = clip('broken.mp4', [
      { lat: pier.lat, lon: pier.lon, tSec: 0, segment: 0 },
      { lat: pier.lat, lon: pier.lon, tSec: 2, segment: 0 },
      { lat: pier.lat, lon: pier.lon, tSec: 2.5, segment: 1 },
      { lat: pier.lat, lon: pier.lon, tSec: 5, segment: 1 },
    ]);
    broken.segments = [
      {
        type: 'smooth-glide', startSec: 0, endSec: 6, durationSec: 6,
        smoothness: 0.9, exposureStable: true, meanSpeedMps: 4, meanYawRateDegPerSec: 0,
      },
    ];
    broken.gaze = [0, 1, 2, 3, 4, 5].map((t) => gazeAt(t, cam));

    const db = index(straddling, broken);
    expect(findShotsAtPoint(db, pier, { minDurationSec: 4 })).toEqual([]);
    expect(findShotsAtPoint(db, pier).map((s) => [s.clip.path, s.startSec, s.endSec])).toEqual([
      ['straddle.mp4', 2, 5],
      ['straddle.mp4', 5, 8],
      ['broken.mp4', 0, 2],
      ['broken.mp4', 3, 5],
    ]);
  });

  it('uses deterministic clipKey and time tie-breakers and handles older offline records without camera pose', () => {
    const cam = cameraForTarget(pier, 0.25, 0);
    const poly = projectGroundFootprint(cam)!;
    const legacyOffline = clip('b-legacy.mp4', [{ lat: pier.lat, lon: pier.lon, tSec: 0, segment: 0 }], 'offline');
    legacyOffline.segments = [
      {
        type: 'smooth-glide', startSec: 0, endSec: 10, durationSec: 10,
        smoothness: 0.9, exposureStable: true, meanSpeedMps: 4, meanYawRateDegPerSec: 0,
      },
    ];
    legacyOffline.gaze = [0, 1, 2, 3].map((t) => ({ tSec: t, polygon: poly }));

    const onlineA = clip('a-online.mp4', [{ lat: pier.lat, lon: pier.lon, tSec: 0, segment: 0 }], 'online');
    onlineA.segments = legacyOffline.segments;
    onlineA.gaze = [
      ...[0, 1, 2, 3].map((t) => gazeAt(t, cam)),
      ...[5, 6, 7, 8].map((t) => gazeAt(t, cam)),
    ];

    const db = index(legacyOffline, onlineA);
    // Duration ties at 3s -> clipKey ascending ('a-online.mp4' < 'b-legacy.mp4'), then startSec ascending.
    expect(findShotsAtPoint(db, pier, { sortBy: 'duration' }).map((s) => [s.clip.path, s.startSec, s.meanCenterDistancePct])).toEqual([
      ['a-online.mp4', 0, 25],
      ['a-online.mp4', 5, 25],
      ['b-legacy.mp4', 0, null],
    ]);
    // Closest-to-center places unavailable (null) framing estimates after quantified shots.
    expect(findShotsAtPoint(db, pier, { sortBy: 'closest-to-center' }).map((s) => [
      s.clip.path, s.meanCenterDistancePct, s.framingStability, s.closestSampleTimeSec,
    ])).toEqual([
      ['a-online.mp4', 25, 1, 0],
      ['a-online.mp4', 25, 1, 5],
      ['b-legacy.mp4', null, null, null],
    ]);
    expect(readArchivePointFraming(db, 'b-legacy.mp4', pier)).toEqual([
      { tSec: 0, inFrame: true, x: null, y: null, centerDistancePct: null },
      { tSec: 1, inFrame: true, x: null, y: null, centerDistancePct: null },
      { tSec: 2, inFrame: true, x: null, y: null, centerDistancePct: null },
      { tSec: 3, inFrame: true, x: null, y: null, centerDistancePct: null },
    ]);

    expect(() => findShotsAtPoint(db, { lat: 90, lon: 0 })).toThrow('expected valid latitude and longitude');
    expect(() => findShotsAtPoint(db, pier, { minDurationSec: -1 })).toThrow('expected a nonnegative minimum duration in seconds');
    expect(() => findShotsAtPoint(db, pier, { minSmoothness: 2 })).toThrow('expected a smoothness score between 0 and 1');
  });
});

it('omits tracks in listArchive and listArchiveFlights when includeTrack is false while preserving filters and grouping', () => {
  const crossingSamples = [
    { lat: 10, lon: 179, tSec: 1, segment: 0 },
    { lat: 10, lon: -179, tSec: 20, segment: 0 },
  ];
  const crossing = clip('dji_0001.mp4', crossingSamples, 'online', '2026-01-01T10:00:00Z', 600);
  crossing.record.video = probeFixture({ durationSec: 20 });
  crossing.record.track = [
    [{ lat: 10, lon: 179, tSec: 1 }, { lat: 10, lon: 0, tSec: 2 }, { lat: 10, lon: -179, tSec: 3 }],
  ];
  crossing.segments = [{
    type: 'smooth-glide', startSec: 0, endSec: 20, durationSec: 20,
    smoothness: 0.9, exposureStable: true, meanSpeedMps: 5, meanYawRateDegPerSec: 0.1,
  }];

  const followUp = clip(
    'dji_0002.mp4',
    [{ lat: 10, lon: -179, tSec: 0, segment: 0 }, { lat: 10, lon: -179, tSec: 15, segment: 0 }],
    'online',
    '2026-01-01T10:00:25Z',
    300,
  );
  followUp.record.video = probeFixture({ durationSec: 15 });
  followUp.record.track = [[{ lat: 10, lon: -179, tSec: 0 }, { lat: 10, lon: -179, tSec: 15 }]];

  const greenwich = clip('dji_0003.mp4', [{ lat: 10, lon: 0, tSec: 0, segment: 0 }], 'offline', '2026-01-01T12:00:00Z', 100);
  greenwich.record.track = [[{ lat: 10, lon: 0, tSec: 0 }]];

  const db = index(crossing, followUp, greenwich);
  updateArchiveClipTags(db, 'dji_0001.mp4', 'add', ['Ocean']);

  expect(listArchive(db, {}, { includeTrack: false }).map((c) => [c.path, c.track.length])).toEqual([
    ['dji_0001.mp4', 0],
    ['dji_0002.mp4', 0],
    ['dji_0003.mp4', 0],
  ]);

  const filtered = listArchive(db, {
    bbox: { minLat: 9, maxLat: 11, minLon: -0.5, maxLon: 0.5 },
    minDistanceM: 500,
    hasGps: true,
    minDurationSec: 10,
    segmentType: 'smooth-glide',
    tags: ['ocean'],
  }, { includeTrack: false });
  expect(filtered).toHaveLength(1);
  expect(filtered[0]).toMatchObject({
    path: 'dji_0001.mp4',
    track: [],
    tags: ['Ocean'],
    telemetry: { trackDistanceM: 600 },
  });

  const flights = listArchiveFlights(db, {}, { includeTrack: false });
  expect(flights.map((flight) => flight.clips.map((c) => [c.path, c.track.length]))).toEqual([
    [['dji_0001.mp4', 0], ['dji_0002.mp4', 0]],
    [['dji_0003.mp4', 0]],
  ]);
  expect(listArchive(db)[0].track).toEqual(crossing.record.track);
  expect(listArchiveFlights(db)[0].clips[0].track).toEqual(crossing.record.track);
});
