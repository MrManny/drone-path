import type { LatLon } from 'drone-path-core/geo';

export const CAMERA_VIEW_COLOR = '#7fa3c4';

export type CameraViewSample =
  | {
      status: 'footprint';
      polygon: [LatLon, LatLon, LatLon, LatLon];
      target: LatLon;
      yawDeg?: number;
      pitchDeg?: number;
    }
  | {
      status: 'direction';
      yawDeg: number;
      pitchDeg?: number;
    };

export type CameraViewStatus = 'footprint' | 'direction' | 'unavailable';

export type ResolvedCameraView =
  | {
      status: 'footprint';
      polygon: [LatLon, LatLon, LatLon, LatLon];
      sightline: [LatLon, LatLon];
    }
  | {
      status: 'direction';
      sightline: [LatLon, LatLon];
      chevron: [LatLon, LatLon, LatLon];
    }
  | {
      status: 'unavailable';
    };

const DEG_TO_RAD = Math.PI / 180;
// Must match drone-path-core/geo EARTH_RADIUS_M; renderer modules are served unbundled and cannot import it.
// The offsetLatLon parity battery in packages/engine/test/renderer/cameraview.test.ts pins this value bitwise.
const EARTH_RADIUS_M = 6371008.8;
const CHEVRON_BACK_ANGLE_DEG = 150;
const CHEVRON_WING_RATIO = 0.22;

export function unwrapLonNear(lon: number, referenceLon: number): number {
  const diff = lon - referenceLon;
  if (diff >= -180 && diff <= 180) return lon;
  return referenceLon + ((((diff % 360) + 540) % 360) - 180);
}

export function unwrapPointNear(point: LatLon, referenceLon: number): LatLon {
  return { lat: point.lat, lon: unwrapLonNear(point.lon, referenceLon) };
}

/**
 * Mirror of drone-path-core/geo `isValidLatLon`, tolerating null/undefined.
 * Exported for the drift-guard tests in
 * packages/engine/test/renderer/cameraview.test.ts.
 */
export function isValidLatLon(point: LatLon | null | undefined): point is LatLon {
  return (
    point !== null &&
    point !== undefined &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lon) &&
    Math.abs(point.lat) < 90 &&
    Math.abs(point.lon) <= 180
  );
}

/**
 * Mirror of drone-path-core/geo `offsetLatLon` that intentionally skips longitude
 * normalization so chevron and polygon longitudes stay continuous across the
 * antimeridian via `unwrapLonNear`. Exported for the drift-guard tests in
 * packages/engine/test/renderer/cameraview.test.ts.
 */
export function offsetLatLon(origin: LatLon, northM: number, eastM: number): LatLon | null {
  const cosLat = Math.cos(origin.lat * DEG_TO_RAD);
  if (cosLat <= 1e-9) return null;
  const lat = origin.lat + northM / (EARTH_RADIUS_M * DEG_TO_RAD);
  const deltaLon = eastM / (EARTH_RADIUS_M * DEG_TO_RAD * cosLat);
  if (!Number.isFinite(lat) || !Number.isFinite(deltaLon) || Math.abs(lat) >= 90 || Math.abs(deltaLon) >= 90) {
    return null;
  }
  return { lat, lon: origin.lon + deltaLon };
}

export function cameraViewStatusAt(
  drone: LatLon | null | undefined,
  sample: CameraViewSample | null | undefined,
): CameraViewStatus {
  if (!isValidLatLon(drone) || !sample) return 'unavailable';
  if (sample.status === 'footprint') {
    return isValidLatLon(sample.target) && sample.polygon.every(isValidLatLon)
      ? 'footprint'
      : 'unavailable';
  }
  return Number.isFinite(sample.yawDeg) ? 'direction' : 'unavailable';
}

export function resolveCameraView(
  drone: LatLon | null | undefined,
  sample: CameraViewSample | null | undefined,
  directionRayM: number,
): ResolvedCameraView {
  if (!isValidLatLon(drone) || !sample) {
    return { status: 'unavailable' };
  }
  if (sample.status === 'footprint') {
    if (!isValidLatLon(sample.target) || !sample.polygon.every(isValidLatLon)) {
      return { status: 'unavailable' };
    }
    return {
      status: 'footprint',
      polygon: [
        unwrapPointNear(sample.polygon[0], drone.lon),
        unwrapPointNear(sample.polygon[1], drone.lon),
        unwrapPointNear(sample.polygon[2], drone.lon),
        unwrapPointNear(sample.polygon[3], drone.lon),
      ],
      sightline: [drone, unwrapPointNear(sample.target, drone.lon)],
    };
  }
  if (!Number.isFinite(sample.yawDeg)) {
    return { status: 'unavailable' };
  }

  const rayM = Number.isFinite(directionRayM) && directionRayM > 0 ? directionRayM : 40;
  const yaw = sample.yawDeg * DEG_TO_RAD;
  const tip = offsetLatLon(drone, rayM * Math.cos(yaw), rayM * Math.sin(yaw));
  if (!tip) return { status: 'unavailable' };
  const wingM = rayM * CHEVRON_WING_RATIO;
  const leftRad = (sample.yawDeg + CHEVRON_BACK_ANGLE_DEG) * DEG_TO_RAD;
  const rightRad = (sample.yawDeg - CHEVRON_BACK_ANGLE_DEG) * DEG_TO_RAD;
  const left = offsetLatLon(tip, wingM * Math.cos(leftRad), wingM * Math.sin(leftRad)) ?? tip;
  const right = offsetLatLon(tip, wingM * Math.cos(rightRad), wingM * Math.sin(rightRad)) ?? tip;
  return {
    status: 'direction',
    sightline: [drone, tip],
    chevron: [left, tip, right],
  };
}
