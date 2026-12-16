import { describe, expect, it } from 'vitest';

import type { ArchivePointShotMatch } from '../../shared/ipc.js';
import {
  DEFAULT_POINT_SHOT_FILTERS,
  comparePointShots,
  countActivePointShotFilters,
  filterAndSortPointShots,
  sliceTrackSection,
  toShotsAtPointOptions,
} from '../../ui/lib/pointshots.js';

function makeShot(
  overrides: Partial<ArchivePointShotMatch> & Pick<ArchivePointShotMatch, 'clipKey' | 'startSec' | 'endSec'>,
): ArchivePointShotMatch {
  const durationSec = overrides.durationSec ?? overrides.endSec - overrides.startSec;
  return {
    clip: {
      path: `/clips/${overrides.clipKey}.mp4`,
      size: 1000,
      mtimeMs: 1,
      status: 'ok',
      availability: overrides.availability ?? 'online',
      video: null,
      cameraCreationTime: null,
      telemetry: null,
      bbox: null,
      track: [],
      error: null,
    },
    availability: 'online',
    durationSec,
    motionType: 'smooth-glide',
    smoothness: 0.85,
    meanCenterDistancePct: 15,
    framingStability: 0.9,
    closestSampleTimeSec: (overrides.startSec + overrides.endSec) / 2,
    ...overrides,
  };
}

describe('pointshots helpers', () => {
  it('slices track segments to [startSec, endSec] and interpolates boundaries', () => {
    const track = [
      [
        { lat: 46.0, lon: 14.0, tSec: 0 },
        { lat: 46.01, lon: 14.01, tSec: 10 },
        { lat: 46.02, lon: 14.02, tSec: 20 },
        { lat: 46.03, lon: 14.03, tSec: 30 },
      ],
    ];
    const sliced = sliceTrackSection(track, 5, 25);
    expect(sliced).toHaveLength(1);
    expect(sliced[0]).toHaveLength(4);
    expect(sliced[0][0].lat).toBeCloseTo(46.005, 8);
    expect(sliced[0][0].lon).toBeCloseTo(14.005, 8);
    expect(sliced[0][0].tSec).toBe(5);
    expect(sliced[0][1]).toEqual({ lat: 46.01, lon: 14.01, tSec: 10 });
    expect(sliced[0][2]).toEqual({ lat: 46.02, lon: 14.02, tSec: 20 });
    expect(sliced[0][3].lat).toBeCloseTo(46.025, 8);
    expect(sliced[0][3].lon).toBeCloseTo(14.025, 8);
    expect(sliced[0][3].tSec).toBe(25);
  });

  it('drops segments outside [startSec, endSec] and preserves gaps', () => {
    const track = [
      [
        { lat: 46.0, lon: 14.0, tSec: 0 },
        { lat: 46.001, lon: 14.001, tSec: 2 },
      ],
      [
        { lat: 46.01, lon: 14.01, tSec: 10 },
        { lat: 46.012, lon: 14.012, tSec: 12 },
      ],
      [
        { lat: 46.015, lon: 14.015, tSec: 14 },
        { lat: 46.016, lon: 14.016, tSec: 15 },
      ],
    ];
    expect(sliceTrackSection(track, 10, 15)).toEqual([
      [
        { lat: 46.01, lon: 14.01, tSec: 10 },
        { lat: 46.012, lon: 14.012, tSec: 12 },
      ],
      [
        { lat: 46.015, lon: 14.015, tSec: 14 },
        { lat: 46.016, lon: 14.016, tSec: 15 },
      ],
    ]);
    expect(sliceTrackSection(track, 20, 10)).toEqual([]);
  });

  it('builds ShotsAtPointOptions from PointShotFilterState', () => {
    expect(countActivePointShotFilters(DEFAULT_POINT_SHOT_FILTERS)).toBe(0);
    expect(toShotsAtPointOptions(DEFAULT_POINT_SHOT_FILTERS)).toEqual({
      sortBy: 'duration',
      includeTrack: true,
    });
    const active = {
      minDurationSec: 4,
      segmentType: 'smooth-glide' as const,
      minSmoothness: 0.7,
      sortBy: 'closest-to-center' as const,
    };
    expect(countActivePointShotFilters(active)).toBe(3);
    expect(toShotsAtPointOptions(active)).toEqual({
      minDurationSec: 4,
      segmentType: 'smooth-glide',
      minSmoothness: 0.7,
      sortBy: 'closest-to-center',
      includeTrack: true,
    });
  });

  it('filters point shots by minDurationSec, segmentType, and minSmoothness without mutating input', () => {
    const shots = [
      makeShot({ clipKey: 'a', startSec: 0, endSec: 4, motionType: 'smooth-glide', smoothness: 0.8 }),
      makeShot({ clipKey: 'b', startSec: 0, endSec: 3, motionType: 'smooth-glide', smoothness: 0.95 }),
      makeShot({ clipKey: 'c', startSec: 0, endSec: 6, motionType: 'orbit', smoothness: 0.9 }),
      makeShot({ clipKey: 'd', startSec: 0, endSec: 8, motionType: 'orbit', smoothness: 0.65 }),
    ];
    const snapshot = [...shots];

    expect(
      filterAndSortPointShots(shots, {
        minDurationSec: 4,
        segmentType: '',
        minSmoothness: null,
        sortBy: 'duration',
      }).map((s) => s.clipKey),
    ).toEqual(['d', 'c', 'a']);

    expect(
      filterAndSortPointShots(shots, {
        minDurationSec: 4,
        segmentType: 'orbit',
        minSmoothness: 0.9,
        sortBy: 'duration',
      }).map((s) => s.clipKey),
    ).toEqual(['c']);

    expect(shots).toEqual(snapshot);
  });

  it('sorts by duration, smoothness, closest-to-center (null last), and deterministic tie-breakers', () => {
    const aEarly = makeShot({
      clipKey: 'clip-a',
      startSec: 2,
      endSec: 6,
      durationSec: 4,
      smoothness: 0.8,
      meanCenterDistancePct: 20,
    });
    const aEarlyShorterEnd = makeShot({
      clipKey: 'clip-a',
      startSec: 2,
      endSec: 5,
      durationSec: 4,
      smoothness: 0.8,
      meanCenterDistancePct: 20,
    });
    const aLater = makeShot({
      clipKey: 'clip-a',
      startSec: 10,
      endSec: 14,
      durationSec: 4,
      smoothness: 0.8,
      meanCenterDistancePct: null,
    });
    const bMid = makeShot({
      clipKey: 'clip-b',
      startSec: 1,
      endSec: 7,
      durationSec: 6,
      smoothness: 0.7,
      meanCenterDistancePct: 8,
    });
    const cNull = makeShot({
      clipKey: 'clip-c',
      startSec: 0,
      endSec: 4,
      durationSec: 4,
      smoothness: 0.95,
      meanCenterDistancePct: null,
    });

    const input = [cNull, aLater, bMid, aEarly, aEarlyShorterEnd];

    expect(
      filterAndSortPointShots(input, { ...DEFAULT_POINT_SHOT_FILTERS, sortBy: 'duration' }).map(
        (s) => `${s.clipKey}:${s.startSec}-${s.endSec}`,
      ),
    ).toEqual(['clip-b:1-7', 'clip-a:2-5', 'clip-a:2-6', 'clip-a:10-14', 'clip-c:0-4']);

    expect(
      filterAndSortPointShots(input, { ...DEFAULT_POINT_SHOT_FILTERS, sortBy: 'smoothness' }).map(
        (s) => `${s.clipKey}:${s.startSec}-${s.endSec}`,
      ),
    ).toEqual(['clip-c:0-4', 'clip-a:2-5', 'clip-a:2-6', 'clip-a:10-14', 'clip-b:1-7']);

    expect(
      filterAndSortPointShots(input, { ...DEFAULT_POINT_SHOT_FILTERS, sortBy: 'closest-to-center' }).map(
        (s) => `${s.clipKey}:${s.startSec}-${s.endSec}`,
      ),
    ).toEqual(['clip-b:1-7', 'clip-a:2-5', 'clip-a:2-6', 'clip-a:10-14', 'clip-c:0-4']);

    expect(comparePointShots(aEarly, cNull, 'closest-to-center')).toBeLessThan(0);
    expect(comparePointShots(cNull, aEarly, 'closest-to-center')).toBeGreaterThan(0);
  });
});
