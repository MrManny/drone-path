export const CAMERA_VIEW_COLOR = '#7fa3c4';

export interface CameraViewLatLon {
  lat: number;
  lon: number;
}

export type CameraViewSample =
  | {
      status: 'footprint';
      polygon: [CameraViewLatLon, CameraViewLatLon, CameraViewLatLon, CameraViewLatLon];
      target: CameraViewLatLon;
    }
  | {
      status: 'direction';
      yawDeg: number;
    };

export type CameraViewStatus = 'footprint' | 'direction' | 'unavailable';

export type ResolvedCameraView =
  | {
      status: 'footprint';
      polygon: [CameraViewLatLon, CameraViewLatLon, CameraViewLatLon, CameraViewLatLon];
      sightline: [CameraViewLatLon, CameraViewLatLon];
    }
  | {
      status: 'direction';
      sightline: [CameraViewLatLon, CameraViewLatLon];
      chevron: [CameraViewLatLon, CameraViewLatLon, CameraViewLatLon];
    }
  | {
      status: 'unavailable';
    };

const DEG_TO_RAD = Math.PI / 180;
const EARTH_RADIUS_M = 6_371_000;
const CHEVRON_BACK_ANGLE_DEG = 150;
const CHEVRON_WING_RATIO = 0.22;

function wrapLon(lon: number): number {
  return (((lon + 180) % 360) + 360) % 360 - 180;
}

function isValidLatLon(point: CameraViewLatLon | null | undefined): point is CameraViewLatLon {
  return (
    point !== null &&
    point !== undefined &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lon) &&
    Math.abs(point.lat) < 90 &&
    Math.abs(point.lon) <= 180
  );
}

function offsetLatLon(origin: CameraViewLatLon, northM: number, eastM: number): CameraViewLatLon | null {
  const cosLat = Math.cos(origin.lat * DEG_TO_RAD);
  if (cosLat <= 1e-9) return null;
  const lat = origin.lat + northM / (EARTH_RADIUS_M * DEG_TO_RAD);
  const deltaLon = eastM / (EARTH_RADIUS_M * DEG_TO_RAD * cosLat);
  if (!Number.isFinite(lat) || !Number.isFinite(deltaLon) || Math.abs(lat) >= 90 || Math.abs(deltaLon) >= 90) {
    return null;
  }
  return { lat, lon: wrapLon(origin.lon + deltaLon) };
}

export function cameraViewStatusAt(
  drone: CameraViewLatLon | null | undefined,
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
  drone: CameraViewLatLon | null | undefined,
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
      polygon: sample.polygon,
      sightline: [drone, sample.target],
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
