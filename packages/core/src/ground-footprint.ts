import { DEG_TO_RAD, isValidLatLon, METERS_PER_DEGREE, normalizeLongitude } from './geo.js';
import type { Bbox, LatLon } from './geo.js';
import { bboxIntersects } from './spatial.js';

const MIN_DOWN = Math.sin(5 * DEG_TO_RAD);
const EDGE_EPSILON = 1e-9;
const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;

export const DEFAULT_CAMERA_FOV = { horizontalDeg: 75, verticalDeg: 50 } as const;

export interface CameraFov {
  horizontalDeg: number;
  verticalDeg: number;
}

export interface GroundCamera extends LatLon {
  altitudeM: number;
  pitchDeg: number;
  yawDeg: number;
  rollDeg?: number;
}

export type GroundFootprint = LatLon[];

export interface FrameProjection {
  /** Normalized horizontal coordinate in the frame (-1 = left edge, 0 = center, +1 = right edge). */
  x: number;
  /** Normalized vertical coordinate in the frame (-1 = bottom edge, 0 = center, +1 = top edge). */
  y: number;
  /** Distance from frame center as a percentage of the distance to the frame edge in the same direction (0 = center, 100 = edge). */
  centerDistancePct: number;
  /** True when the point lies inside or on the boundary of the camera frame. */
  inFrame: boolean;
}

interface ParsedCameraModel {
  lat: number;
  lon: number;
  altitudeM: number;
  cosLat: number;
  sinPitch: number;
  cosPitch: number;
  sinYaw: number;
  cosYaw: number;
  sinRoll: number;
  cosRoll: number;
  halfWidth: number;
  halfHeight: number;
}

function parseCameraModel(camera: GroundCamera, fov: CameraFov): ParsedCameraModel | null {
  const { lat, lon, altitudeM, pitchDeg, yawDeg, rollDeg = 0 } = camera;
  const { horizontalDeg, verticalDeg } = fov;
  if (!isValidLatLon({ lat, lon })
    || ![altitudeM, pitchDeg, yawDeg, rollDeg, horizontalDeg, verticalDeg].every(Number.isFinite)
    || altitudeM <= 0 || pitchDeg >= 0 || pitchDeg < -90
    || horizontalDeg <= 0 || horizontalDeg >= 180 || verticalDeg <= 0 || verticalDeg >= 180) return null;

  const pitch = -pitchDeg * DEG_TO_RAD;
  const yaw = yawDeg * DEG_TO_RAD;
  const roll = rollDeg * DEG_TO_RAD;
  return {
    lat,
    lon,
    altitudeM,
    cosLat: Math.cos(lat * DEG_TO_RAD),
    sinPitch: pitchDeg === -90 ? 1 : Math.sin(pitch),
    cosPitch: pitchDeg === -90 ? 0 : Math.cos(pitch),
    sinYaw: Math.sin(yaw),
    cosYaw: Math.cos(yaw),
    sinRoll: Math.sin(roll),
    cosRoll: Math.cos(roll),
    halfWidth: Math.tan(horizontalDeg * DEG_TO_RAD / 2),
    halfHeight: Math.tan(verticalDeg * DEG_TO_RAD / 2),
  };
}

function clipFrameToHorizon(model: ParsedCameraModel): [number, number][] {
  const { sinPitch, cosPitch, sinRoll, cosRoll, halfWidth, halfHeight } = model;
  const margin = (x: number, y: number): number => {
    const up = x * halfWidth * sinRoll + y * halfHeight * cosRoll;
    return sinPitch - up * cosPitch - MIN_DOWN;
  };

  const clipped: [number, number][] = [];
  for (let i = 0; i < CORNERS.length; i += 1) {
    const [ax, ay] = CORNERS[i];
    const [bx, by] = CORNERS[(i + 1) % CORNERS.length];
    const ma = margin(ax, ay);
    const mb = margin(bx, by);
    if (ma >= 0) clipped.push([ax, ay]);
    if ((ma >= 0) !== (mb >= 0)) {
      const t = ma / (ma - mb);
      clipped.push([ax + t * (bx - ax), ay + t * (by - ay)]);
    }
  }
  return clipped;
}

export function projectGroundFootprint(
  camera: GroundCamera, fov: CameraFov = DEFAULT_CAMERA_FOV,
): GroundFootprint | null {
  const model = parseCameraModel(camera, fov);
  if (!model) return null;
  const vertices = clipFrameToHorizon(model);
  if (vertices.length < 3) return null;
  const {
    lat, lon, altitudeM, cosLat, sinPitch, cosPitch, sinYaw, cosYaw, sinRoll, cosRoll, halfWidth, halfHeight,
  } = model;
  const polygon: GroundFootprint = [];
  const offsets: number[] = [];
  for (const [x, y] of vertices) {
    const right = x * halfWidth * cosRoll - y * halfHeight * sinRoll;
    const up = x * halfWidth * sinRoll + y * halfHeight * cosRoll;
    const down = sinPitch - up * cosPitch;
    if (down < MIN_DOWN - EDGE_EPSILON) return null;
    const depth = altitudeM / down;
    const forward = cosPitch + up * sinPitch;
    const north = depth * (forward * cosYaw - right * sinYaw);
    const east = depth * (forward * sinYaw + right * cosYaw);
    const vertexLat = lat + north / METERS_PER_DEGREE;
    const deltaLon = east / (METERS_PER_DEGREE * cosLat);
    if (Math.abs(vertexLat) >= 90 || Math.abs(deltaLon) >= 90) return null;
    offsets.push(deltaLon);
    polygon.push({ lat: vertexLat, lon: normalizeLongitude(lon + deltaLon) });
  }
  return Math.max(...offsets) - Math.min(...offsets) >= 180 ? null : polygon;
}

/**
 * Projects a ground point into normalized 2D camera frame coordinates using the pinhole perspective model.
 * Returns `null` when the camera parameters are invalid, the point is outside the flat-earth hemisphere,
 * or the point lies on or behind the camera image plane.
 */
export function projectPointToFrame(
  camera: GroundCamera, point: LatLon, fov: CameraFov = DEFAULT_CAMERA_FOV,
): FrameProjection | null {
  const model = parseCameraModel(camera, fov);
  if (!model) return null;
  if (!isValidLatLon(point)) return null;

  const deltaLon = normalizeLongitude(point.lon - model.lon);
  if (Math.abs(deltaLon) >= 90) return null;

  const north = (point.lat - model.lat) * METERS_PER_DEGREE;
  const east = deltaLon * METERS_PER_DEGREE * model.cosLat;
  const hForward = north * model.cosYaw + east * model.sinYaw;
  const hRight = -north * model.sinYaw + east * model.cosYaw;
  const hDown = model.altitudeM;

  const depthCam = hForward * model.cosPitch + hDown * model.sinPitch;
  if (depthCam <= 0) return null;
  const depthUp = hForward * model.sinPitch - hDown * model.cosPitch;

  const rightNorm = hRight / depthCam;
  const upNorm = depthUp / depthCam;
  const rawX = (rightNorm * model.cosRoll + upNorm * model.sinRoll) / model.halfWidth;
  const rawY = (-rightNorm * model.sinRoll + upNorm * model.cosRoll) / model.halfHeight;

  const maxAbs = Math.max(Math.abs(rawX), Math.abs(rawY));
  const inFrame = maxAbs <= 1 + EDGE_EPSILON;
  const clampEdge = (value: number) => (inFrame && Math.abs(value) > 1 ? Math.sign(value) : value === 0 ? 0 : value);
  const x = clampEdge(rawX);
  const y = clampEdge(rawY);
  const centerDistancePct = (inFrame && maxAbs > 1 ? 1 : maxAbs) * 100;

  return { x, y, centerDistancePct, inFrame };
}

export function footprintBbox(polygon: readonly LatLon[]): Bbox {
  const reference = polygon[0].lon;
  const latitudes = polygon.map(({ lat }) => lat);
  const longitudes = polygon.map(({ lon }) => normalizeLongitude(lon - reference));
  return {
    minLat: Math.min(...latitudes), maxLat: Math.max(...latitudes),
    minLon: polygon[longitudes.indexOf(Math.min(...longitudes))].lon,
    maxLon: polygon[longitudes.indexOf(Math.max(...longitudes))].lon,
  };
}

export function footprintContains(polygon: GroundFootprint, point: LatLon): boolean {
  const bbox = footprintBbox(polygon);
  const lon = point.lon === 180 ? -180 : point.lon;
  if (!bboxIntersects(bbox, { minLat: point.lat, maxLat: point.lat, minLon: lon, maxLon: lon })) return false;
  const reference = polygon[0].lon;
  const x = normalizeLongitude(point.lon - reference);
  const crosses = polygon.map((a, index) => {
    const b = polygon[(index + 1) % polygon.length];
    const ax = normalizeLongitude(a.lon - reference);
    const bx = normalizeLongitude(b.lon - reference);
    return (bx - ax) * (point.lat - a.lat) - (b.lat - a.lat) * (x - ax);
  });
  return crosses.every((value) => value >= -1e-14) || crosses.every((value) => value <= 1e-14);
}
