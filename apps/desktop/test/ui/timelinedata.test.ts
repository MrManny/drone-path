import { describe, expect, it } from 'vitest';

import { tEnglish } from '../../shared/desktop-i18n/loader.js';
import { lanePlot, timelineData, timelineReadouts, timelineScrubReadout, timelineTime, valueAt } from '../../ui/lib/timelinedata.js';
import { SESSION } from './harness.js';

describe('timelineData', () => {
  it('reuses source frames and keeps a stored run even when its score is unavailable', () => {
    const data = timelineData({ ...SESSION, sharpness: [{ tSec: 0, sharpnessScore: null }] });
    expect(data.lanes.map(({ metric }) => metric)).toEqual(['altitude', 'speed', 'sharpness']);
    expect(timelineReadouts(data, 0, tEnglish, 'en')).toEqual([
      { label: 'Altitude', reading: '10 m' },
      { label: 'Speed', reading: 'Unavailable' },
      { label: 'Sharpness', reading: 'Unavailable' },
    ]);
  });

  it('formats readouts in the app language rather than the OS locale', () => {
    const scene = { ...SESSION.scene, alt: [12.46, 12.46], speed: [3.25, 3.25] };
    const data = timelineData({ ...SESSION, scene });
    expect(timelineReadouts(data, 0, tEnglish, 'de')).toEqual([
      { label: 'Altitude', reading: '12,5 m' },
      { label: 'Speed', reading: '3,3 m/s' },
    ]);
    expect(timelineReadouts(data, 0, tEnglish, 'en')[0].reading).toBe('12.5 m');
  });

  it('rounds a negative halfway altitude away from zero', () => {
    const scene = { ...SESSION.scene, alt: [-12.25, -12.25], speed: [0, 0] };
    expect(timelineReadouts(timelineData({ ...SESSION, scene }), 0, tEnglish, 'en')[0].reading).toBe('-12.3 m');
  });

  it('omits missing telemetry independently and keeps zero as a measurement', () => {
    const scene = { ...SESSION.scene, alt: [null, NaN], speed: [0, null] };
    const data = timelineData({ ...SESSION, scene });
    expect(data.lanes.map(({ metric }) => metric)).toEqual(['speed']);
    expect(timelineReadouts(data, 0, tEnglish, 'en')).toEqual([{ label: 'Speed', reading: '0 m/s' }]);
  });

  it('announces the last frame’s sharpness when FFmpeg rounds its timestamp down', () => {
    const data = timelineData({
      ...SESSION,
      sharpness: [
        { tSec: 2.9, sharpnessScore: 76 },
        { tSec: 2.93333, sharpnessScore: 82 },
      ],
    });
    expect(timelineScrubReadout(88, 30, 89 / 30, data, tEnglish, 'en')).toContain('Sharpness: 82');
    expect(timelineScrubReadout(89, 30, 3, data, tEnglish, 'en')).toContain('Sharpness: Unavailable');
  });

  it('reads variable-frame-rate sharpness by timestamp rather than decoded frame number', () => {
    const data = timelineData({
      ...SESSION,
      sharpness: [
        { tSec: 0, sharpnessScore: 10 },
        { tSec: 0.08, sharpnessScore: 20 },
        { tSec: 0.12, sharpnessScore: 30 },
        { tSec: 0.16, sharpnessScore: 40 },
      ],
    });
    expect(timelineScrubReadout(2, 25, 0.2, data, tEnglish, 'en')).toContain('Sharpness: 20');
  });

  it('announces the last sharpness sample when it is within half a frame of the last scrub time', () => {
    const data = timelineData({ ...SESSION, sharpness: [{ tSec: 2.954, sharpnessScore: 82 }] });
    expect(timelineScrubReadout(89, 30, 3, data, tEnglish, 'en')).toContain('Sharpness: 82');
  });

  it('announces the first sharpness sample when it begins after the first scrub time', () => {
    const data = timelineData({ ...SESSION, sharpness: [{ tSec: 0.012, sharpnessScore: 20 }] });
    expect(timelineScrubReadout(0, 30, 3, data, tEnglish, 'en')).toContain('Sharpness: 20');
  });

  it('uses the closest timestamp inside a VFR slot and does not interpolate across a gap', () => {
    const data = timelineData({
      ...SESSION,
      sharpness: [
        { tSec: 0.024, sharpnessScore: 10 },
        { tSec: 0.048, sharpnessScore: 20 },
        { tSec: 0.16, sharpnessScore: 40 },
      ],
    });
    expect(timelineScrubReadout(1, 25, 0.2, data, tEnglish, 'en')).toContain('Sharpness: 20');
    expect(timelineScrubReadout(2, 25, 0.2, data, tEnglish, 'en')).toContain('Sharpness: Unavailable');
  });

  it('builds altitude and sharpness lanes when scene is null (#684)', () => {
    const noGps = { ...SESSION, scene: null, bbox: null, altitude: [12, 14] };
    const withAlt = timelineData(noGps);
    expect(withAlt.lanes.map(({ metric }) => metric)).toEqual(['altitude']);
    expect(timelineReadouts(withAlt, 0, tEnglish, 'en')).toEqual([
      { label: 'Altitude', reading: '12 m' },
    ]);

    const empty = timelineData({ ...SESSION, scene: null, bbox: null });
    expect(empty.lanes).toEqual([]);
    expect(empty.shots).toEqual([]);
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

describe('timelineTime', () => {
  it.for([
    { locale: 'en', time: 1.5, want: '0:01.5' },
    { locale: 'de', time: 1.5, want: '0:01,5' },
    { locale: 'fr', time: 61.96, want: '1:02,0' },
  ] as const)('shows $time s as $want for $locale', ({ locale, time, want }) => {
    expect(timelineTime(time, locale)).toBe(want);
  });
});
