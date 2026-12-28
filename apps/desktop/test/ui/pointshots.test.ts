import { describe, expect, it } from 'vitest';

import { tEnglish } from '../../shared/desktop-i18n/loader.js';
import type { ArchiveNearHit, ArchivePointShotMatch } from '../../shared/ipc.js';
import {
  DEFAULT_POINT_SHOT_FILTERS,
  countActivePointShotFilters,
  filterAndSortPointShots,
  formatLandmarkCoords,
  formatLandmarkTimestamp,
  landmarkShotKeyframeSec,
  partitionLandmarkProximityHits,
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
      mediaType: 'video',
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
      sortBy: 'closest-to-center',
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
  });

  it('formats landmark coordinates with N/S/E/W hemispheres and 4 decimal places', () => {
    expect(formatLandmarkCoords({ lat: 46.7554, lon: 14.4532 }, tEnglish)).toBe('46.7554° N, 14.4532° E');
    expect(formatLandmarkCoords({ lat: -33.8688, lon: -151.2093 }, tEnglish)).toBe('33.8688° S, 151.2093° W');
  });

  it('formats landmark timestamps and resolves keyframe seek seconds', () => {
    expect(formatLandmarkTimestamp(0)).toBe('00:00');
    expect(formatLandmarkTimestamp(94)).toBe('01:34');
    expect(formatLandmarkTimestamp(3661)).toBe('1:01:01');
    expect(landmarkShotKeyframeSec({ closestSampleTimeSec: 16, startSec: 10, endSec: 20 })).toBe(16);
    expect(landmarkShotKeyframeSec({ closestSampleTimeSec: null, startSec: 10, endSec: 20 })).toBe(15);
  });

  it('partitions gaze cones, SRT proximity clips, and nearby track fallbacks', () => {
    const shotA = makeShot({ clipKey: 'dvtm-a', startSec: 10, endSec: 20 });
    const footprint = [
      { lat: 46.75, lon: 14.45 },
      { lat: 46.76, lon: 14.45 },
      { lat: 46.76, lon: 14.46 },
      { lat: 46.75, lon: 14.46 },
    ];
    const gazeHit = {
      clip: shotA.clip,
      tSec: 15,
      distanceM: 0,
      matchType: 'gaze',
      footprint,
    } as unknown as ArchiveNearHit;
    const srtHit = {
      clip: {
        ...shotA.clip,
        path: '/clips/srt-1.mp4',
        telemetry: { source: 'srt' },
      },
      tSec: 22,
      distanceM: 95,
      matchType: 'track',
    } as unknown as ArchiveNearHit;
    const otherTrackHit = {
      clip: {
        ...shotA.clip,
        path: '/clips/other-track.mp4',
        telemetry: { source: 'dvtm' },
      },
      tSec: 8,
      distanceM: 40,
      matchType: 'track',
    } as unknown as ArchiveNearHit;

    const summary = partitionLandmarkProximityHits([gazeHit, srtHit, otherTrackHit], [shotA]);
    expect(summary.gazeCones).toHaveLength(1);
    expect(summary.gazeCones[0].clipPath).toBe('/clips/dvtm-a.mp4');
    expect(summary.srtNearbyHits.map((h) => h.clip.path)).toEqual(['/clips/srt-1.mp4']);
    expect(summary.allNearbyTrackHits.map((h) => h.clip.path)).toEqual([
      '/clips/other-track.mp4',
      '/clips/srt-1.mp4',
    ]);
    expect(summary.showFallbackBanner).toBe(true);

    // Zero gaze shots with a non-SRT nearby track still triggers fallback banner.
    const zeroGaze = partitionLandmarkProximityHits([otherTrackHit], []);
    expect(zeroGaze.srtNearbyHits).toHaveLength(0);
    expect(zeroGaze.allNearbyTrackHits).toHaveLength(1);
    expect(zeroGaze.showFallbackBanner).toBe(true);
  });

  it('emits distinct per-pass gaze cones when a single clip frames the landmark in multiple passes', () => {
    const pass1Footprint = [
      { lat: 46.75, lon: 14.45 },
      { lat: 46.76, lon: 14.45 },
      { lat: 46.76, lon: 14.46 },
    ];
    const pass2Footprint = [
      { lat: 46.74, lon: 14.44 },
      { lat: 46.755, lon: 14.44 },
      { lat: 46.755, lon: 14.455 },
    ];
    const pass1 = makeShot({
      clipKey: 'multi-pass',
      startSec: 10,
      endSec: 18,
      footprint: pass1Footprint,
    });
    const pass2 = makeShot({
      clipKey: 'multi-pass',
      startSec: 45,
      endSec: 54,
      footprint: pass2Footprint,
    });
    const nearHit = {
      clip: pass1.clip,
      tSec: 10,
      distanceM: 0,
      matchType: 'gaze',
      footprint: pass1Footprint,
    } as unknown as ArchiveNearHit;

    const summary = partitionLandmarkProximityHits([nearHit], [pass1, pass2]);
    expect(summary.gazeCones).toEqual([
      { key: '/clips/multi-pass.mp4#10-18', clipPath: '/clips/multi-pass.mp4', footprint: pass1Footprint },
      { key: '/clips/multi-pass.mp4#45-54', clipPath: '/clips/multi-pass.mp4', footprint: pass2Footprint },
    ]);
  });
});
