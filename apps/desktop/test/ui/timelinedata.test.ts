import { describe, expect, it } from 'vitest';

import { tEnglish } from '../../shared/desktop-i18n/loader.js';
import { translator } from '../../shared/desktop-i18n/messages.js';
import {
  lanePlot,
  shotAt,
  shotIndexAt,
  shotMetadataReadouts,
  timelineData,
  timelineReadouts,
  timelineScrubReadout,
  timelineTime,
  valueAt,
} from '../../ui/lib/timelinedata.js';
import { zoomTimelineToRange } from '../../ui/lib/timelineviewport.js';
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

describe('shotIndexAt', () => {
  const shot = (type: 'takeoff' | 'hover', startSec: number, endSec: number) => ({
    type, startSec, endSec, durationSec: endSec - startSec,
    smoothness: 1, exposureStable: true, meanSpeedMps: 0, meanYawRateDegPerSec: 0,
  });
  const shots = [shot('takeoff', 0, 4), shot('hover', 4, 9)];

  it.for([
    [-0.1, -1],
    [0, 0],
    [4, 1],
    [9, 1],
    [9.1, -1],
  ] as const)('maps %s s to shot %s, with only the last shot end inclusive', ([time, index]) => {
    expect(shotIndexAt(shots, time)).toBe(index);
    expect(shotAt(shots, time)).toBe(shots[index]);
  });
});

describe('timelineTime', () => {
  it.for([
    { locale: 'en', time: 1.5, want: '0:01.5' },
    { locale: 'de', time: 1.5, want: '0:01,5' },
    { locale: 'es', time: 61.96, want: '1:02,0' },
  ] as const)('shows $time s as $want for $locale', ({ locale, time, want }) => {
    expect(timelineTime(time, locale)).toBe(want);
  });
});

describe('centerDistance framing lane and zoomTimelineToRange', () => {
  it('plots Distance from frame center with gaps when outside frame or missing samples, and reports 2D position', () => {
    const data = timelineData(SESSION, [
      { tSec: 0, inFrame: true, x: 0.1, y: -0.2, centerDistancePct: 20 },
      { tSec: 1, inFrame: true, x: 0.0, y: 0.0, centerDistancePct: 0 },
      { tSec: 2, inFrame: false, x: 1.4, y: 0.1, centerDistancePct: 140 },
      { tSec: 5, inFrame: true, x: -0.3, y: 0.4, centerDistancePct: 40 },
      { tSec: 8, inFrame: true, x: -0.1, y: 0.1, centerDistancePct: 10 },
    ]);
    const lane = data.lanes.find(({ metric }) => metric === 'centerDistance')!;
    expect(lane).toBeDefined();
    expect(timelineReadouts(data, 0.5, tEnglish, 'en')).toContainEqual({
      label: 'Distance from frame center',
      reading: '10% (x 0.05, y -0.10)',
    });
    // Out-of-frame sample at t=2 and >1.5s gap between t=5 and t=8 must produce Unavailable and break the SVG path.
    expect(timelineReadouts(data, 2, tEnglish, 'en')).toContainEqual({
      label: 'Distance from frame center',
      reading: 'Unavailable',
    });
    expect(timelineReadouts(data, 6.5, tEnglish, 'en')).toContainEqual({
      label: 'Distance from frame center',
      reading: 'Unavailable',
    });
    const plot = lanePlot(lane, 8);
    expect(plot.split('M').length - 1).toBe(3);
  });

  it('formats shot range, smoothness, and exposure stability metadata', () => {
    const meta = shotMetadataReadouts(
      {
        type: 'smooth-glide',
        startSec: 10,
        endSec: 16,
        durationSec: 6,
        smoothness: 0.914,
        exposureStable: false,
        meanSpeedMps: 4,
        meanYawRateDegPerSec: 1,
      },
      translator('de'),
      'de',
    );
    expect(meta).toEqual({
      type: 'Gleitflug',
      range: '0:10,0–0:16,0',
      smoothness: '0,91',
      exposure: 'Wechselnd',
    });
  });

  it('zooms the timeline to a shot range with surrounding context', () => {
    const view = zoomTimelineToRange(1800, 30, 30, 30, 36);
    expect(view.start).toBeGreaterThan(0);
    expect(view.start).toBeLessThan(30 * 30);
    expect(view.start + view.span).toBeGreaterThan(36 * 30);
    expect(view.start + view.span).toBeLessThan(1800);
  });
});
