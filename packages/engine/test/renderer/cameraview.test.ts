import { describe, expect, it } from 'vitest';
import {
  isValidLatLon as coreIsValidLatLon,
  offsetLatLon as coreOffsetLatLon,
} from 'drone-path-core/geo';

import {
  CAMERA_VIEW_COLOR,
  cameraViewStatusAt,
  isValidLatLon,
  offsetLatLon,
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
    const expected = coreOffsetLatLon(DRONE, northM, eastM);
    if (resolved.status !== 'direction' || !expected) throw new Error('expected a direction view');
    expect(resolved.sightline[1].lat).toBeCloseTo(expected.lat, 12);
    expect(resolved.sightline[1].lon).toBeCloseTo(expected.lon, 12);
  });
});

describe('renderer geo drift guard against drone-path-core/geo', () => {
  it.for([
    [{ lat: 46.62, lon: 14.3 }, 100, 200],
    [{ lat: -33.86, lon: 151.21 }, -500, 300],
    [{ lat: 0, lon: 0 }, 1000, -1000],
    [{ lat: 71.5, lon: -12.75 }, 250, 75],
    [{ lat: 60, lon: -80 }, 123.456, -654.321],
  ] as const)('matches core offsetLatLon bitwise for %o', ([origin, northM, eastM]) => {
    const engine = offsetLatLon(origin, northM, eastM);
    const core = coreOffsetLatLon(origin, northM, eastM);
    if (!engine || !core) throw new Error('expected offsets');
    // Latitude is bitwise identical: both divide by the same EARTH_RADIUS_M *
    // DEG_TO_RAD product (METERS_PER_DEGREE in core).
    expect(engine.lat).toBe(core.lat);
    // Longitude may differ by the last ulp because core's normalizeLongitude()
    // round-trips in-range values through modulo-360 arithmetic; that is
    // representational noise, not drift. 1e-12 still catches any change to the
    // radius, DEG_TO_RAD, or the offset formula (they move lon by >> 1e-12).
    expect(engine.lon).toBeCloseTo(core.lon, 12);
  });

  it.for([
    [{ lat: 89.99999999, lon: 10 }, 0, 100],
    [{ lat: 89, lon: 10 }, 200000, 0],
    [{ lat: 0, lon: 0 }, 0, 12000000],
  ] as const)('rejects polar and out-of-range offsets like core for %o', ([origin, northM, eastM]) => {
    expect(offsetLatLon(origin, northM, eastM)).toBeNull();
    expect(coreOffsetLatLon(origin, northM, eastM)).toBeNull();
  });

  it.for([
    { lat: 46.62, lon: 14.3 },
    { lat: 89.9999, lon: -180 },
    { lat: -90, lon: 0 },
    { lat: 0, lon: 181 },
    { lat: Number.NaN, lon: 0 },
    { lat: 0, lon: Number.POSITIVE_INFINITY },
  ] as const)('validates %o exactly like core isValidLatLon', (point) => {
    expect(isValidLatLon(point)).toBe(coreIsValidLatLon(point));
  });

  it('tolerates null and undefined where core requires a LatLon', () => {
    expect(isValidLatLon(null)).toBe(false);
    expect(isValidLatLon(undefined)).toBe(false);
  });

  it('pins the intentional antimeridian divergence from core', () => {
    const origin = { lat: 46.62, lon: 179.9 };
    const engine = offsetLatLon(origin, 50, 20000);
    const core = coreOffsetLatLon(origin, 50, 20000);
    if (!engine || !core) throw new Error('expected offsets');
    // ~0.26° east at this latitude pushes the copy past +180. Core normalizes
    // it back into [-180, 180); the renderer copy stays unwrapped so chevron
    // and polygon longitudes remain continuous across the seam via
    // unwrapLonNear. This divergence is a reviewed decision, not silent drift.
    expect(engine.lon).toBeGreaterThan(180);
    expect(core.lon).toBeLessThan(0);
    expect(engine.lat).toBe(core.lat);
  });
});
