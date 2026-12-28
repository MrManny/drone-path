import { describe, expect, it } from 'vitest';

import type { TrackRecord } from 'drone-path-core/track';
import { reviewCamera } from '../src/reviewcamera.js';

function rec(tSec: number, overrides: Partial<TrackRecord> = {}): TrackRecord {
  return {
    tSec,
    lat: 46.62,
    lng: 14.3,
    ...overrides,
  };
}

describe('reviewCamera', () => {
  it('returns undefined when records have no gimbal yaw (e.g. SRT-only)', () => {
    const records = [
      rec(0, { altRel: 50 }),
      rec(1, { altRel: 55 }),
    ];
    expect(reviewCamera(records, [46.62, 46.62], [14.3, 14.3], 2, 1)).toBeUndefined();
  });

  it('projects a downward footprint and interpolates gimbal yaw across 360/0 boundary', () => {
    const records = [
      rec(0, { gimbalPitchDeg: -45, gimbalYawDeg: 350, gimbalRollDeg: 0, altRel: 60 }),
      rec(2, { gimbalPitchDeg: -45, gimbalYawDeg: 10, gimbalRollDeg: 0, altRel: 60 }),
    ];
    const lat = [46.62, 46.62, 46.62];
    const lon = [14.3, 14.3, 14.3];
    const samples = reviewCamera(records, lat, lon, 3, 1);
    expect(samples).toBeDefined();
    expect(samples).toHaveLength(3);
    const mid = samples?.[1];
    expect(mid?.status).toBe('footprint');
    if (mid?.status !== 'footprint') throw new Error('expected footprint');
    // Shortest-arc midpoint between 350 and 10 is due north (0 deg): target lat > drone lat, lon ~ drone lon
    expect(mid.target.lat).toBeGreaterThan(46.62);
    expect(mid.target.lon).toBeCloseTo(14.3, 4);
    expect(mid.polygon).toHaveLength(4);
    expect(mid.yawDeg).toBeCloseTo(0, 6);
    expect(mid.pitchDeg).toBeCloseTo(-45, 6);
  });

  it('falls back to direction-only when pitch is at/above horizon or altitude is missing', () => {
    const records = [
      rec(0, { gimbalPitchDeg: 0, gimbalYawDeg: 90, altRel: 60 }),
      rec(1, { gimbalPitchDeg: -45, gimbalYawDeg: 180 }),
      rec(2, { gimbalYawDeg: 270 }),
    ];
    const samples = reviewCamera(records, [46.62, 46.62, 46.62], [14.3, 14.3, 14.3], 3, 1);
    expect(samples?.[0]).toEqual({ status: 'direction', yawDeg: 90, pitchDeg: 0 });
    expect(samples?.[1]).toEqual({ status: 'direction', yawDeg: 180, pitchDeg: -45 });
    expect(samples?.[2]).toEqual({ status: 'direction', yawDeg: 270 });
  });

  it('leaves frames null across gaps longer than 3 seconds', () => {
    const records = [
      rec(0, { gimbalPitchDeg: -45, gimbalYawDeg: 90, altRel: 50 }),
      rec(10, { gimbalPitchDeg: -45, gimbalYawDeg: 90, altRel: 50 }),
    ];
    const lat = new Array(11).fill(46.62);
    const lon = new Array(11).fill(14.3);
    const samples = reviewCamera(records, lat, lon, 11, 1);
    expect(samples?.[0]?.status).toBe('footprint');
    expect(samples?.[5]).toBeNull();
    expect(samples?.[10]?.status).toBe('footprint');
  });

  it('leaves frames null across GPS gaps longer than 3 seconds even when gimbal telemetry continues', () => {
    const records = [
      rec(0, { lat: 46.62, lng: 14.3, gimbalPitchDeg: -45, gimbalYawDeg: 90, altRel: 50 }),
      rec(2, { lat: null, lng: null, gimbalPitchDeg: -45, gimbalYawDeg: 95, altRel: 50 }),
      rec(5, { lat: null, lng: null, gimbalPitchDeg: -45, gimbalYawDeg: 100, altRel: 50 }),
      rec(8, { lat: null, lng: null, gimbalPitchDeg: -45, gimbalYawDeg: 105, altRel: 50 }),
      rec(10, { lat: 46.63, lng: 14.31, gimbalPitchDeg: -45, gimbalYawDeg: 110, altRel: 50 }),
    ];
    const lat = new Array(11).fill(46.62);
    const lon = new Array(11).fill(14.3);
    const samples = reviewCamera(records, lat, lon, 11, 1);
    expect(samples?.[0]?.status).toBe('footprint');
    expect(samples?.[5]).toBeNull();
    expect(samples?.[10]?.status).toBe('footprint');
  });
});
