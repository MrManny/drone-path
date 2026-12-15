import { describe, expect, it } from 'vitest';

import {
  DEFAULT_POINT_SHOT_FILTERS,
  countActivePointShotFilters,
  sliceTrackSection,
  toShotsAtPointOptions,
} from '../../ui/lib/pointshots.js';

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
});
