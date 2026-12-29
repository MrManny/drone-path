import { describe, expect, it } from 'vitest';

import { DEG_TO_RAD, METERS_PER_DEGREE, normalizeLongitude } from 'drone-path-core/geo';
import { DEFAULT_CAMERA_FOV, projectGroundFootprint } from 'drone-path-core/ground-footprint';
import type { GroundCamera } from 'drone-path-core/ground-footprint';
import type { KinematicShot } from 'drone-path-core/shot-segmentation';

import {
  MAX_GAZE_CONTINUITY_GAP_SEC,
  gazeBbox,
  measureContinuousPointShots,
  projectGazeSample,
  sampleGaze,
} from '../src/gaze.js';
import type { GazeSample } from '../src/gaze.js';

function groundTargetAtFrame(camera: GroundCamera, x: number, y: number) {
  const pitch = -camera.pitchDeg * DEG_TO_RAD;
  const yaw = camera.yawDeg * DEG_TO_RAD;
  const roll = (camera.rollDeg ?? 0) * DEG_TO_RAD;
  const halfW = Math.tan(DEFAULT_CAMERA_FOV.horizontalDeg * DEG_TO_RAD / 2);
  const halfH = Math.tan(DEFAULT_CAMERA_FOV.verticalDeg * DEG_TO_RAD / 2);
  const right = x * halfW * Math.cos(roll) - y * halfH * Math.sin(roll);
  const up = x * halfW * Math.sin(roll) + y * halfH * Math.cos(roll);
  const down = Math.sin(pitch) - up * Math.cos(pitch);
  const depth = camera.altitudeM / down;
  const forward = Math.cos(pitch) + up * Math.sin(pitch);
  const north = depth * (forward * Math.cos(yaw) - right * Math.sin(yaw));
  const east = depth * (forward * Math.sin(yaw) + right * Math.cos(yaw));
  return {
    lat: camera.lat + north / METERS_PER_DEGREE,
    lon: normalizeLongitude(camera.lon + east / (METERS_PER_DEGREE * Math.cos(camera.lat * DEG_TO_RAD))),
  };
}

function cameraAtFrame(target: { lat: number; lon: number }, x: number, y: number, altitudeM = 100): GroundCamera {
  // For nadir yaw=0 roll=0, placing the drone at (-dx, -dy) puts `target` at normalized (x, y) in the frame.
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

function gazeSampleAt(tSec: number, camera: GroundCamera): GazeSample {
  return { tSec, polygon: projectGroundFootprint(camera)!, camera };
}

function shot(startSec: number, endSec: number, type: KinematicShot['type'] = 'smooth-glide', smoothness = 0.9): KinematicShot {
  return {
    type, startSec, endSec, durationSec: endSec - startSec, smoothness,
    exposureStable: true, meanSpeedMps: 5, meanYawRateDegPerSec: 0,
  };
}

it('retains real frame times, camera poses, samples at roughly one Hz, and omits missing attitudes or altitude', () => {
  const base = { lat: 46, lng: 14, altRel: 50, gimbalPitchDeg: -90, gimbalYawDeg: 0 };
  const samples = sampleGaze([
    { ...base, tSec: 0, gimbalPitchDeg: null },
    { ...base, tSec: 0.27 },
    { ...base, tSec: 1.02 },
    { ...base, tSec: 1.39, altRel: null },
    { ...base, tSec: 1.42 },
    { ...base, tSec: 5.25, gimbalYawDeg: null },
    { ...base, tSec: 5.39 },
  ]);
  expect(samples.map(({ tSec }) => tSec)).toEqual([0.27, 1.42, 5.39]);
  expect(samples[0]?.camera).toEqual({ lat: 46, lon: 14, altitudeM: 50, pitchDeg: -90, yawDeg: 0, rollDeg: 0 });
  expect(gazeBbox(samples)).toMatchObject({ minLat: expect.any(Number), maxLon: expect.any(Number) });
  expect(gazeBbox([])).toBeNull();
});

describe('measureContinuousPointShots', () => {
  const landmark = { lat: 46.6, lon: 14.26 };

  it('splits on missing samples (>1.5s), out-of-frame samples, telemetry breaks, and segment boundaries', () => {
    const inCenter = cameraAtFrame(landmark, 0, 0);
    const outOfFrame = cameraAtFrame(landmark, 2.5, 0);
    const gaze: GazeSample[] = [
      // Pass 1: t=1..4 continuous with slight 1.15s cadence jitter -> 1..4
      gazeSampleAt(1, inCenter),
      gazeSampleAt(2.15, inCenter),
      gazeSampleAt(3, inCenter),
      gazeSampleAt(4, inCenter),
      // Missing sample at 5 (gap 2s > 1.5s), then t=6..7 -> 6..7
      gazeSampleAt(6, inCenter),
      gazeSampleAt(7, inCenter),
      // Out-of-frame at 8, then single sample at 9 (zero-duration -> excluded), out at 10
      gazeSampleAt(8, outOfFrame),
      gazeSampleAt(9, inCenter),
      gazeSampleAt(10, outOfFrame),
      // Telemetry break between t=12 and t=13 (1s apart, <= 1.5s, but different track segments)
      gazeSampleAt(11, inCenter),
      gazeSampleAt(12, inCenter),
      gazeSampleAt(13, inCenter),
      gazeSampleAt(14, inCenter),
      // Straddles motion segment boundary at t=20: t=18..22 -> split into [18, 20] and [20, 22]
      gazeSampleAt(18, inCenter),
      gazeSampleAt(19, inCenter),
      gazeSampleAt(20, inCenter),
      gazeSampleAt(21, inCenter),
      gazeSampleAt(22, inCenter),
    ];
    const segments = [shot(0, 20, 'smooth-glide', 0.9), shot(20, 25, 'orbit', 0.75)];
    const trackSegments = [{ minTSec: 0, maxTSec: 12.2 }, { minTSec: 12.6, maxTSec: 25 }];

    expect(MAX_GAZE_CONTINUITY_GAP_SEC).toBe(1.5);
    const ranges = measureContinuousPointShots(gaze, segments, trackSegments, landmark);
    expect(ranges.map(({ startSec, endSec, durationSec, motionType }) => ({ startSec, endSec, durationSec, motionType }))).toEqual([
      { startSec: 1, endSec: 4, durationSec: 3, motionType: 'smooth-glide' },
      { startSec: 6, endSec: 7, durationSec: 1, motionType: 'smooth-glide' },
      { startSec: 11, endSec: 12, durationSec: 1, motionType: 'smooth-glide' },
      { startSec: 13, endSec: 14, durationSec: 1, motionType: 'smooth-glide' },
      { startSec: 18, endSec: 20, durationSec: 2, motionType: 'smooth-glide' },
      { startSec: 20, endSec: 22, durationSec: 2, motionType: 'orbit' },
    ]);
  });

  describe.each([
    { name: 'a gap between track segments', tracks: [[0, 4.2], [4.6, 10]], expected: [[0, 4], [5, 10]] },
    { name: 'overlapping track segments', tracks: [[0, 4.8], [4.2, 10]], expected: [[0, 4], [5, 10]] },
    { name: 'an overlap no sample pair straddles', tracks: [[0, 5.5], [4.5, 10]], expected: [[0, 10]] },
    { name: 'unsorted track segments with two breaks', tracks: [[6.6, 10], [0, 2.5], [2.7, 6.5]], expected: [[0, 2], [3, 6], [7, 10]] },
    { name: 'a break before the first sample', tracks: [[-5, -1], [0, 10]], expected: [[0, 10]] },
  ])('with $name', ({ tracks, expected }) => {
    it('splits only where consecutive samples straddle a telemetry break', () => {
      const inCenter = cameraAtFrame(landmark, 0, 0);
      const gaze = Array.from({ length: 11 }, (_, t) => gazeSampleAt(t, inCenter));
      const trackSegments = tracks.map(([minTSec, maxTSec]) => ({ minTSec, maxTSec }));
      const ranges = measureContinuousPointShots(gaze, [shot(0, 10)], trackSegments, landmark);
      expect(ranges.map(({ startSec, endSec }) => [startSec, endSec])).toEqual(expected);
    });
  });

  it('measures every segment of a long clip with unsorted inputs and periodic telemetry breaks', () => {
    const inCenter = cameraAtFrame(landmark, 0, 0);
    const gaze = Array.from({ length: 600 }, (_, t) => gazeSampleAt(599 - t, inCenter));
    const segments = Array.from({ length: 119 }, (_, k) => shot(5 * (118 - k), 5 * (119 - k), k % 2 ? 'orbit' : 'smooth-glide'));
    const trackSegments = Array.from({ length: 12 }, (_, m) => ({ minTSec: 50 * m, maxTSec: 50 * m + 49.4 }));

    const ranges = measureContinuousPointShots(gaze, segments, trackSegments, landmark);
    expect(ranges.map(({ startSec, endSec, motionType }) => [startSec, endSec, motionType])).toEqual(
      Array.from({ length: 119 }, (_, k) => [
        5 * k,
        (5 * k + 5) % 50 === 0 ? 5 * k + 4 : 5 * k + 5,
        (118 - k) % 2 ? 'orbit' : 'smooth-glide',
      ]),
    );
  });

  it('scores steady off-center shots as more stable than drifting centered shots and breaks closest ties earliest', () => {
    const steadyOffCenter: GazeSample[] = [0, 1, 2, 3].map((t) => gazeSampleAt(t, cameraAtFrame(landmark, 0.6, 0.4)));
    const driftingCentered: GazeSample[] = [-0.4, -0.2, 0.2, 0.4].map((x, idx) =>
      gazeSampleAt(idx + 10, cameraAtFrame(landmark, x, 0)),
    );
    const segments = [shot(0, 5, 'smooth-glide', 0.9), shot(10, 15, 'smooth-glide', 0.9)];

    const [steady, drifting] = measureContinuousPointShots(
      [...steadyOffCenter, ...driftingCentered], segments, [], landmark,
    );
    expect(steady.meanCenterDistancePct).toBeCloseTo(60, 1);
    expect(steady.framingStability).toBe(1);
    expect(steady.closestSampleTimeSec).toBe(0);

    expect(drifting.meanCenterDistancePct).toBeCloseTo(30, 1);
    expect(drifting.framingStability!).toBeLessThan(0.8);
    expect(steady.framingStability!).toBeGreaterThan(drifting.framingStability!);
    // t=11 (-0.2) and t=12 (+0.2) tie at 20%; earliest (11) wins.
    expect(drifting.closestSampleTimeSec).toBe(11);
    expect(steady.footprint).toEqual(steadyOffCenter[0].polygon);
    expect(drifting.footprint).toEqual(driftingCentered[1].polygon);
    expect(drifting.footprint).not.toEqual(steady.footprint);
  });

  it('falls back cleanly to footprintContains without framing metrics for legacy samples lacking camera pose', () => {
    const cam = { lat: 46.6, lon: 14.26, altitudeM: 100, pitchDeg: -90, yawDeg: 0 };
    const poly = projectGroundFootprint(cam)!;
    const legacy: GazeSample[] = [{ tSec: 2, polygon: poly }, { tSec: 3, polygon: poly }];

    expect(projectGazeSample(legacy[0], landmark)).toEqual({
      tSec: 2, inFrame: true, x: null, y: null, centerDistancePct: null,
    });
    expect(projectGazeSample(legacy[0], groundTargetAtFrame(cam, 2, 0))).toEqual({
      tSec: 2, inFrame: false, x: null, y: null, centerDistancePct: null,
    });
    expect(measureContinuousPointShots(legacy, [shot(0, 5)], [], landmark)).toEqual([{
      startSec: 2,
      endSec: 3,
      durationSec: 1,
      motionType: 'smooth-glide',
      smoothness: 0.9,
      meanCenterDistancePct: null,
      framingStability: null,
      closestSampleTimeSec: null,
      footprint: poly,
    }]);
  });
});
