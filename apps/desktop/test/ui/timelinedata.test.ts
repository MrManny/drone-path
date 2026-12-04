import { describe, expect, it } from 'vitest';

import { tEnglish } from '../../shared/desktop-i18n/loader.js';
import { lanePlot, timelineData, timelineReadouts, timelineScrubReadout, valueAt } from '../../ui/lib/timelinedata.js';
import { SESSION } from './harness.js';

describe('timelineData', () => {
  it('reuses source frames and keeps a stored run even when its score is unavailable', () => {
    const data = timelineData({ ...SESSION, sharpness: [{ frameIndex: 0, tSec: 0, sharpnessScore: null }] });
    expect(data.lanes.map(({ metric }) => metric)).toEqual(['altitude', 'speed', 'sharpness']);
    expect(timelineReadouts(data, 0, tEnglish)).toEqual([
      { label: 'Altitude', reading: '10 m' },
      { label: 'Speed', reading: 'Unavailable' },
      { label: 'Sharpness', reading: 'Unavailable' },
    ]);
  });

  it('omits missing telemetry independently and keeps zero as a measurement', () => {
    const scene = { ...SESSION.scene, alt: [null, NaN], speed: [0, null] };
    const data = timelineData({ ...SESSION, scene });
    expect(data.lanes.map(({ metric }) => metric)).toEqual(['speed']);
    expect(timelineReadouts(data, 0, tEnglish)).toEqual([{ label: 'Speed', reading: '0 m/s' }]);
  });

  it('announces the last frame’s sharpness when FFmpeg rounds its timestamp down', () => {
    const data = timelineData({
      ...SESSION,
      sharpness: [
        { frameIndex: 88, tSec: 2.93333, sharpnessScore: 76 },
        { frameIndex: 89, tSec: 2.96666, sharpnessScore: 82 },
      ],
    });
    expect(timelineScrubReadout(89, 30, 3, data, tEnglish)).toContain('Sharpness: 82');
  });
});

describe('timeline points', () => {
  it('interpolates within a run but does not bridge missing points or extrapolate', () => {
    const points = [5, 7, null, 11].map((value, time) => ({ time, value }));
    expect(valueAt(points, 0.5)).toBe(6);
    expect(valueAt(points, 1.5)).toBeNull();
    expect(valueAt(points, 3)).toBe(11);
    expect(valueAt(points, 3.1)).toBeNull();
    expect(lanePlot({ metric: 'altitude', points }, 3)).toBe('M0.00 18.00l0 0 L333.33 12.67 M1000.00 2.00l0 0');
  });
});
