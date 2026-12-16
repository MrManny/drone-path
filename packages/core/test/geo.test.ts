import { describe, expect, it } from 'vitest';

import {
  bearingDeg,
  circularMeanDeg,
  clampLatitude,
  haversineM,
  isGpsFix,
  isValidLatLon,
  METERS_PER_DEGREE,
  normalizeLongitude,
  offsetLatLon,
  project,
  unproject,
  unwrapLongitude,
  wrapLongitudeAnyTurn,
} from '../src/geo.js';
import { GPS_FIX_CASES } from '../../../test/fixtures/core.js';

describe('isGpsFix', () => {
  it.for(GPS_FIX_CASES)('$name -> $fix', ({ coords: [lat, lon], fix }) => {
    expect(isGpsFix(lat, lon)).toBe(fix);
  });
});

describe('isValidLatLon', () => {
  it.for([
    { point: { lat: 46.6, lon: 14.2 }, valid: true },
    { point: { lat: 0, lon: 0 }, valid: true },
    { point: { lat: -89.9, lon: 180 }, valid: true },
    { point: { lat: 89.9, lon: -180 }, valid: true },
    { point: { lat: 90, lon: 0 }, valid: false },
    { point: { lat: -90, lon: 0 }, valid: false },
    { point: { lat: 0, lon: 180.1 }, valid: false },
    { point: { lat: 0, lon: -180.1 }, valid: false },
    { point: { lat: Number.NaN, lon: 0 }, valid: false },
    { point: { lat: 0, lon: Number.POSITIVE_INFINITY }, valid: false },
  ])('$point.lat, $point.lon -> $valid', ({ point, valid }) => {
    expect(isValidLatLon(point)).toBe(valid);
  });
});

describe('haversineM', () => {
  it('measures 0.01 degrees of latitude as ~1112 m', () => {
    const d = haversineM({ lat: 46.6, lon: 14.2 }, { lat: 46.61, lon: 14.2 });
    expect(d).toBeGreaterThan(1110);
    expect(d).toBeLessThan(1114);
  });

  it('returns 0 for identical points', () => {
    expect(haversineM({ lat: 46.6, lon: 14.2 }, { lat: 46.6, lon: 14.2 })).toBe(0);
  });
});

describe('bearingDeg', () => {
  it('points north for a northward leg', () => {
    const b = bearingDeg({ lat: 46.6, lon: 14.2 }, { lat: 46.61, lon: 14.2 });
    expect(Math.min(b, 360 - b)).toBeLessThan(1e-6);
  });

  it('points east for an eastward leg on the equator', () => {
    const b = bearingDeg({ lat: 0, lon: 0 }, { lat: 0, lon: 0.01 });
    expect(b).toBeCloseTo(90, 6);
  });
});

describe('circularMeanDeg', () => {
  it('averages across the north wrap', () => {
    const m = circularMeanDeg([350, 10]);
    expect(Math.min(m, 360 - m)).toBeLessThan(1e-6);
  });
});

describe('project/unproject', () => {
  it('round-trips a WGS84 coordinate', () => {
    const p = project(14.262388, 46.61307, 15);
    const u = unproject(p.x, p.y, 15);
    expect(u.lat).toBeCloseTo(46.61307, 8);
    expect(u.lon).toBeCloseTo(14.262388, 8);
  });
});

describe('METERS_PER_DEGREE', () => {
  it('is one degree of arc on the mean Earth sphere', () => {
    expect(METERS_PER_DEGREE).toBeCloseTo(111195.08, 2);
  });
});

describe('normalizeLongitude', () => {
  it.for([
    { lon: 14.2, expected: 14.2 },
    { lon: -180, expected: -180 },
    { lon: 180, expected: -180 },
    { lon: 190, expected: -170 },
    { lon: -190, expected: 170 },
    { lon: 900, expected: -180 },
    { lon: -545, expected: 175 },
  ])('$lon -> $expected', ({ lon, expected }) => {
    expect(normalizeLongitude(lon)).toBeCloseTo(expected, 9);
  });
});

describe('wrapLongitudeAnyTurn', () => {
  it.for([
    [0, 0],
    [180, 180],
    [-180, -180],
    [190, -170],
    [-190, 170],
    [540, 180],
    [-540, -180],
    [725, 5],
    [Number.NaN, 0],
    [Number.POSITIVE_INFINITY, 0],
  ])('wraps %s to %s', ([lon, expected]) => {
    expect(wrapLongitudeAnyTurn(lon)).toBe(expected);
  });
});

describe('clampLatitude', () => {
  it.for([
    [45, 45],
    [90, 90],
    [91, 90],
    [-95, -90],
  ])('clamps %s to %s', ([lat, expected]) => {
    expect(clampLatitude(lat)).toBe(expected);
  });
});

describe('unwrapLongitude', () => {
  it.for([
    { lon: 14.2, reference: 14.1, expected: 14.2 },
    { lon: -179.5, reference: 179.5, expected: 180.5 },
    { lon: 179.5, reference: -179.5, expected: -180.5 },
    { lon: 10, reference: 730, expected: 730 },
  ])('$lon near $reference -> $expected', ({ lon, reference, expected }) => {
    expect(unwrapLongitude(lon, reference)).toBeCloseTo(expected, 9);
  });
});

describe('offsetLatLon', () => {
  it('moves one degree north and east on the equator', () => {
    const point = offsetLatLon({ lat: 0, lon: 0 }, METERS_PER_DEGREE, METERS_PER_DEGREE);
    expect(point?.lat).toBeCloseTo(1, 9);
    expect(point?.lon).toBeCloseTo(1, 9);
  });

  it('normalizes longitude across the antimeridian', () => {
    const point = offsetLatLon({ lat: 0, lon: 179.5 }, 0, METERS_PER_DEGREE);
    expect(point?.lon).toBeCloseTo(-179.5, 9);
  });

  it.for([
    { name: 'at the pole', origin: { lat: 90, lon: 0 }, northM: 0, eastM: 1 },
    { name: 'past the pole', origin: { lat: 89.9, lon: 0 }, northM: 20_000, eastM: 0 },
    { name: 'a quarter turn east', origin: { lat: 0, lon: 0 }, northM: 0, eastM: 90 * METERS_PER_DEGREE },
    { name: 'a non-finite offset', origin: { lat: 0, lon: 0 }, northM: Number.NaN, eastM: 0 },
  ])('returns null $name', ({ origin, northM, eastM }) => {
    expect(offsetLatLon(origin, northM, eastM)).toBeNull();
  });
});
