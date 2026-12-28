import { describe, expect, it } from 'vitest';

import { DEG_TO_RAD, EARTH_RADIUS_M, METERS_PER_DEGREE, haversineM, normalizeLongitude } from '../src/geo.js';
import { footprintContains, projectGroundFootprint, projectPointToFrame } from '../src/ground-footprint.js';
import type { CameraFov, GroundCamera } from '../src/ground-footprint.js';

const position = { lat: 46, lon: 14, altitudeM: 100, pitchDeg: -90, yawDeg: 0 };
const fov = { horizontalDeg: 90, verticalDeg: 90 };
const toDegrees = 180 / (Math.PI * EARTH_RADIUS_M);

function forwardGroundPoint(camera: GroundCamera, x: number, y: number, cameraFov: CameraFov) {
  const pitch = -camera.pitchDeg * DEG_TO_RAD;
  const yaw = camera.yawDeg * DEG_TO_RAD;
  const roll = (camera.rollDeg ?? 0) * DEG_TO_RAD;
  const halfW = Math.tan(cameraFov.horizontalDeg * DEG_TO_RAD / 2);
  const halfH = Math.tan(cameraFov.verticalDeg * DEG_TO_RAD / 2);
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

it('projects a 90-degree nadir view to a square twice as wide as the altitude', () => {
  const polygon = projectGroundFootprint(position, fov)!;
  expect(polygon).toHaveLength(4);
  expect(footprintContains(polygon, position)).toBe(true);
  expect(footprintContains(polygon, polygon[0])).toBe(true);
  for (const point of polygon) expect(haversineM(position, point)).toBeCloseTo(Math.sqrt(2) * 100, 1);
});

it.each([[0, 100, 0], [90, 0, 100], [-90, 0, -100], [180, -100, 0]])(
  'projects an oblique view along NED yaw %s',
  (yawDeg, north, east) => {
    const polygon = projectGroundFootprint({ ...position, yawDeg, pitchDeg: -45 })!;
    const point = { lat: position.lat + north * toDegrees, lon: position.lon + east * toDegrees / Math.cos(46 * Math.PI / 180) };
    expect(footprintContains(polygon, point)).toBe(true);
    expect(footprintContains(polygon, { lat: 2 * position.lat - point.lat, lon: 2 * position.lon - point.lon })).toBe(false);
  },
);

it.each([
  { pitchDeg: 1 }, { pitchDeg: 0 }, { altitudeM: -1 }, { altitudeM: NaN }, { yawDeg: NaN },
])('omits an invalid or above-horizon footprint: %j', (change) => {
  expect(projectGroundFootprint({ ...position, ...change })).toBeNull();
});

it.each([-11, -14, -26])(
  'produces a valid horizon-clipped ground footprint for oblique pitch %s°',
  (pitchDeg) => {
    const oblique: GroundCamera = { ...position, pitchDeg, yawDeg: 45 };
    const polygon = projectGroundFootprint(oblique);
    expect(polygon).not.toBeNull();
    expect(polygon!.length).toBeGreaterThanOrEqual(3);
    // Lower-frame ground point should lie inside the clipped footprint.
    const lowerPoint = forwardGroundPoint(oblique, 0, -0.5, { horizontalDeg: 75, verticalDeg: 50 });
    expect(footprintContains(polygon!, lowerPoint)).toBe(true);
    // Clipped vertices stay bounded (<= ~1.5 km at 100 m altitude with 5° horizon clip).
    for (const vertex of polygon!) {
      expect(haversineM(position, vertex)).toBeLessThan(2000);
    }
  },
);

it('produces a valid horizon-clipped polygon when oblique camera is rolled', () => {
  const rolled: GroundCamera = { ...position, pitchDeg: -14, yawDeg: 0, rollDeg: 15 };
  const polygon = projectGroundFootprint(rolled);
  expect(polygon).not.toBeNull();
  expect(polygon!.length).toBeGreaterThanOrEqual(3);
});

it('contains points on both sides of the antimeridian', () => {
  const polygon = projectGroundFootprint({ ...position, lon: 179.9999 })!;
  expect(footprintContains(polygon, { lat: 46, lon: 180 })).toBe(true);
  expect(footprintContains(polygon, { lat: 46, lon: -179.9999 })).toBe(true);
  expect(footprintContains(polygon, { lat: 46, lon: 0 })).toBe(false);
});

describe('projectPointToFrame', () => {
  it('measures center at 0%, edges and corners at 100%, and directional percentage in between', () => {
    const polygon = projectGroundFootprint(position, fov)!;
    expect(projectPointToFrame(position, position, fov)).toEqual({
      x: 0, y: 0, centerDistancePct: 0, inFrame: true,
    });

    const expectedCorners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (const [index, corner] of polygon.entries()) {
      const projected = projectPointToFrame(position, corner, fov)!;
      expect(projected.inFrame).toBe(true);
      expect(projected.x).toBeCloseTo(expectedCorners[index][0], 10);
      expect(projected.y).toBeCloseTo(expectedCorners[index][1], 10);
      expect(projected.centerDistancePct).toBeCloseTo(100, 8);
    }

    const interior = forwardGroundPoint(position, 0.6, -0.3, fov);
    const projectedInterior = projectPointToFrame(position, interior, fov)!;
    expect(projectedInterior.inFrame).toBe(true);
    expect(projectedInterior.x).toBeCloseTo(0.6, 9);
    expect(projectedInterior.y).toBeCloseTo(-0.3, 9);
    expect(projectedInterior.centerDistancePct).toBeCloseTo(60, 8);

    const outside = forwardGroundPoint(position, 1.5, 0, fov);
    const projectedOutside = projectPointToFrame(position, outside, fov)!;
    expect(projectedOutside.inFrame).toBe(false);
    expect(projectedOutside.x).toBeCloseTo(1.5, 9);
    expect(projectedOutside.centerDistancePct).toBeCloseTo(150, 8);
  });

  it('accounts for oblique perspective foreshortening, yaw, roll, and asymmetric FOV', () => {
    const oblique: GroundCamera = { lat: 46.5, lon: 14.2, altitudeM: 120, pitchDeg: -45, yawDeg: 35, rollDeg: 12 };
    const asymmetricFov: CameraFov = { horizontalDeg: 75, verticalDeg: 50 };
    const polygon = projectGroundFootprint(oblique, asymmetricFov)!;

    for (const [x, y] of [[0, 0], [0.5, 0], [0, 0.5], [-0.4, 0.7], [1, -0.5], [-1, 1], [1.2, 0.2]]) {
      const target = forwardGroundPoint(oblique, x, y, asymmetricFov);
      const projected = projectPointToFrame(oblique, target, asymmetricFov)!;
      expect(projected.x).toBeCloseTo(x, 9);
      expect(projected.y).toBeCloseTo(y, 9);
      expect(projected.centerDistancePct).toBeCloseTo(Math.max(Math.abs(x), Math.abs(y)) * 100, 8);
      expect(projected.inFrame).toBe(footprintContains(polygon, target));
    }

    // Halfway along the ground from center to far edge is > 50% up in frame due to perspective foreshortening.
    const noRoll: GroundCamera = { lat: 46, lon: 14, altitudeM: 100, pitchDeg: -45, yawDeg: 0, rollDeg: 0 };
    const centerGround = forwardGroundPoint(noRoll, 0, 0, asymmetricFov);
    const topEdgeGround = forwardGroundPoint(noRoll, 0, 1, asymmetricFov);
    const groundMidpoint = {
      lat: (centerGround.lat + topEdgeGround.lat) / 2,
      lon: (centerGround.lon + topEdgeGround.lon) / 2,
    };
    const midpointProj = projectPointToFrame(noRoll, groundMidpoint, asymmetricFov)!;
    expect(midpointProj.inFrame).toBe(true);
    expect(midpointProj.y).toBeGreaterThan(0.6);
    expect(midpointProj.centerDistancePct).toBeGreaterThan(60);
  });

  it('handles the antimeridian and rejects behind-camera or invalid inputs', () => {
    const edgeCam: GroundCamera = { ...position, lon: 179.9999 };
    expect(projectPointToFrame(edgeCam, { lat: 46, lon: -179.9999 }, fov)?.inFrame).toBe(true);
    expect(projectPointToFrame(edgeCam, { lat: 46, lon: 0 }, fov)).toBeNull();

    const oblique: GroundCamera = { ...position, pitchDeg: -45, yawDeg: 0 };
    const behind = { lat: 46 - 200 * toDegrees, lon: 14 };
    expect(projectPointToFrame(oblique, behind, fov)).toBeNull();
    expect(projectPointToFrame({ ...position, pitchDeg: 0 }, position, fov)).toBeNull();
    expect(projectPointToFrame(position, { lat: 90, lon: 14 }, fov)).toBeNull();
  });
});
