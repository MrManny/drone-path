import { describe, expect, it } from 'vitest';
import { offsetLatLon } from 'drone-path-core/geo';

import {
  CAMERA_VIEW_COLOR,
  cameraViewStatusAt,
  resolveCameraView,
  unwrapLonNear,
} from '../../src/renderer/cameraview.js';
import type { CameraViewSample } from '../../src/renderer/cameraview.js';

const DRONE = { lat: 46.62, lon: 14.3 };

const FOOTPRINT_SAMPLE: CameraViewSample = {
  status: 'footprint',
  polygon: [
    { lat: 46.6203, lon: 14.3005 },
    { lat: 46.6197, lon: 14.3005 },
    { lat: 46.6199, lon: 14.3001 },
    { lat: 46.6201, lon: 14.3001 },
  ],
  target: { lat: 46.62, lon: 14.3003 },
};

describe('cameraview', () => {
  it.for([
    [-179, 179, 181],
    [179, -179, -181],
    [180, 0, 180],
    [-180, 0, -180],
    [-179, 539, 541],
  ])('unwraps %s near %s to %s', ([lon, referenceLon, expected]) => {
    expect(unwrapLonNear(lon, referenceLon)).toBe(expected);
  });

  it('uses the approved info-blue token color', () => {
    expect(CAMERA_VIEW_COLOR).toBe('#7fa3c4');
  });

  it('resolves a footprint polygon and sightline anchored at the drone', () => {
    const resolved = resolveCameraView(DRONE, FOOTPRINT_SAMPLE, 50);
    expect(resolved.status).toBe('footprint');
    if (resolved.status !== 'footprint') throw new Error('expected footprint');
    expect(resolved.polygon).toEqual(FOOTPRINT_SAMPLE.polygon);
    expect(resolved.sightline[0]).toEqual(DRONE);
    expect(resolved.sightline[1]).toEqual(FOOTPRINT_SAMPLE.target);
    expect(cameraViewStatusAt(DRONE, FOOTPRINT_SAMPLE)).toBe('footprint');
  });

  it('resolves a direction ray and chevron for direction-only samples', () => {
    const sample: CameraViewSample = { status: 'direction', yawDeg: 0 };
    const resolved = resolveCameraView(DRONE, sample, 80);
    expect(resolved.status).toBe('direction');
    if (resolved.status !== 'direction') throw new Error('expected direction');
    expect(resolved.sightline[0]).toEqual(DRONE);
    expect(resolved.sightline[1].lat).toBeGreaterThan(DRONE.lat);
    expect(resolved.sightline[1].lon).toBeCloseTo(DRONE.lon, 5);
    expect(resolved.chevron).toHaveLength(3);
    expect(resolved.chevron[1]).toEqual(resolved.sightline[1]);
    expect(cameraViewStatusAt(DRONE, sample)).toBe('direction');
  });

  it('reports unavailable when orientation or drone position is missing', () => {
    expect(cameraViewStatusAt(DRONE, null)).toBe('unavailable');
    expect(resolveCameraView(DRONE, null, 50)).toEqual({ status: 'unavailable' });
    expect(cameraViewStatusAt({ lat: Number.NaN, lon: 14.3 }, FOOTPRINT_SAMPLE)).toBe(
      'unavailable',
    );
    expect(
      resolveCameraView(DRONE, { status: 'direction', yawDeg: Number.NaN }, 50),
    ).toEqual({ status: 'unavailable' });
  });

  it('keeps polygon, sightline, and direction longitudes continuous across the antimeridian', () => {
    const nearSeam = { lat: 46.62, lon: 179.9995 };
    const crossingFootprint: CameraViewSample = {
      status: 'footprint',
      polygon: [
        { lat: 46.6203, lon: -179.9995 },
        { lat: 46.6197, lon: -179.9995 },
        { lat: 46.6199, lon: 179.9998 },
        { lat: 46.6201, lon: 179.9998 },
      ],
      target: { lat: 46.62, lon: -179.9997 },
    };
    const fp = resolveCameraView(nearSeam, crossingFootprint, 80);
    expect(fp.status).toBe('footprint');
    if (fp.status !== 'footprint') throw new Error('expected footprint');
    for (const pt of [...fp.polygon, fp.sightline[1]]) {
      expect(Math.abs(pt.lon - nearSeam.lon)).toBeLessThan(0.01);
    }

    const dir = resolveCameraView(nearSeam, { status: 'direction', yawDeg: 90 }, 150);
    expect(dir.status).toBe('direction');
    if (dir.status !== 'direction') throw new Error('expected direction');
    for (const pt of [dir.sightline[1], ...dir.chevron]) {
      expect(pt.lon).toBeGreaterThan(180);
      expect(Math.abs(pt.lon - nearSeam.lon)).toBeLessThan(0.01);
    }
  });

  it.for([
    [0, 1000, 0],
    [90, 0, 1000],
  ] as const)('offsets the direction tip with core geo constants at yaw %s', ([yawDeg, northM, eastM]) => {
    const resolved = resolveCameraView(DRONE, { status: 'direction', yawDeg }, 1000);
    const expected = offsetLatLon(DRONE, northM, eastM);
    if (resolved.status !== 'direction' || !expected) throw new Error('expected a direction view');
    expect(resolved.sightline[1].lat).toBeCloseTo(expected.lat, 12);
    expect(resolved.sightline[1].lon).toBeCloseTo(expected.lon, 12);
  });
});
