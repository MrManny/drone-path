import { timeAt } from 'drone-path-core/frametime';
import { DEG_TO_RAD, EARTH_RADIUS_M } from 'drone-path-core/geo';
import type { LatLon } from 'drone-path-core/geo';
import { DEFAULT_CAMERA_FOV, projectGroundFootprint } from 'drone-path-core/ground-footprint';
import type { TrackRecord } from 'drone-path-core/track';
import type { CameraViewSample } from 'drone-path-engine/renderer/cameraview';

const MAX_CAMERA_GAP_SEC = 3;

interface CameraPoint {
  tSec: number;
  pitchDeg: number | null;
  yawDeg: number | null;
  rollDeg: number | null;
  altRel: number | null;
}

function finiteOrNull(value: number | null | undefined): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function lerpNullable(a: number | null, b: number | null, frac: number): number | null {
  if (a === null && b === null) return null;
  if (a === null) return b;
  if (b === null) return a;
  return a + (b - a) * frac;
}

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function lerpYawNullable(a: number | null, b: number | null, frac: number): number | null {
  if (a === null && b === null) return null;
  if (a === null) return normalizeDeg(b as number);
  if (b === null) return normalizeDeg(a);
  const delta = ((((b - a) % 360) + 540) % 360) - 180;
  return normalizeDeg(a + delta * frac);
}

function wrapLon(lon: number): number {
  return (((lon + 180) % 360) + 360) % 360 - 180;
}

function offsetLatLon(origin: LatLon, northM: number, eastM: number): LatLon | null {
  const cosLat = Math.cos(origin.lat * DEG_TO_RAD);
  if (cosLat <= 1e-9) return null;
  const lat = origin.lat + northM / (EARTH_RADIUS_M * DEG_TO_RAD);
  const deltaLon = eastM / (EARTH_RADIUS_M * DEG_TO_RAD * cosLat);
  if (!Number.isFinite(lat) || !Number.isFinite(deltaLon) || Math.abs(lat) >= 90 || Math.abs(deltaLon) >= 90) {
    return null;
  }
  return { lat, lon: wrapLon(origin.lon + deltaLon) };
}

function toCameraViewSample(
  lat: number | undefined,
  lon: number | undefined,
  pitchDeg: number | null,
  yawDeg: number | null,
  rollDeg: number | null,
  altRel: number | null,
): CameraViewSample | null {
  if (
    yawDeg === null ||
    typeof lat !== 'number' ||
    typeof lon !== 'number' ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    Math.abs(lat) >= 90 ||
    Math.abs(lon) > 180
  ) {
    return null;
  }

  if (pitchDeg !== null && altRel !== null) {
    const polygon = projectGroundFootprint(
      {
        lat,
        lon,
        altitudeM: altRel,
        pitchDeg,
        yawDeg,
        rollDeg: rollDeg ?? 0,
      },
      DEFAULT_CAMERA_FOV,
    );
    if (polygon && polygon.length === 4) {
      const pitch = -pitchDeg * DEG_TO_RAD;
      const yaw = yawDeg * DEG_TO_RAD;
      const forwardDistM = pitch >= Math.PI / 2 - 1e-6 ? 0 : altRel / Math.tan(pitch);
      const target =
        offsetLatLon({ lat, lon }, forwardDistM * Math.cos(yaw), forwardDistM * Math.sin(yaw)) ?? {
          lat: (polygon[0].lat + polygon[1].lat + polygon[2].lat + polygon[3].lat) / 4,
          lon: (polygon[0].lon + polygon[1].lon + polygon[2].lon + polygon[3].lon) / 4,
        };
      return {
        status: 'footprint',
        polygon: [polygon[0], polygon[1], polygon[2], polygon[3]],
        target,
        yawDeg,
        pitchDeg,
      };
    }
  }

  return pitchDeg !== null
    ? { status: 'direction', yawDeg, pitchDeg }
    : { status: 'direction', yawDeg };
}

function collectCameraPoints(records: readonly TrackRecord[]): CameraPoint[] {
  const points: CameraPoint[] = [];
  for (const record of records) {
    if (!Number.isFinite(record.tSec)) continue;
    const yawDeg = finiteOrNull(record.gimbalYawDeg);
    if (yawDeg === null) continue;
    points.push({
      tSec: record.tSec,
      pitchDeg: finiteOrNull(record.gimbalPitchDeg),
      yawDeg,
      rollDeg: finiteOrNull(record.gimbalRollDeg),
      altRel: finiteOrNull(record.altRel),
    });
  }
  points.sort((a, b) => a.tSec - b.tSec);
  return points;
}

function collectGpsTimes(records: readonly TrackRecord[]): number[] {
  const times: number[] = [];
  for (const record of records) {
    if (!Number.isFinite(record.tSec)) continue;
    const lat = finiteOrNull(record.lat);
    const lng = finiteOrNull(record.lng);
    if (lat === null || lng === null || Math.abs(lat) >= 90 || Math.abs(lng) > 180) continue;
    times.push(record.tSec);
  }
  times.sort((a, b) => a - b);
  return times;
}

function hasFreshGps(gpsTimes: readonly number[], cursor: number, t: number): boolean {
  const left = gpsTimes[cursor];
  const right = cursor + 1 < gpsTimes.length ? gpsTimes[cursor + 1] : null;
  if (t <= left) return left - t <= MAX_CAMERA_GAP_SEC;
  if (right === null) return t - left <= MAX_CAMERA_GAP_SEC;
  return right - left <= MAX_CAMERA_GAP_SEC;
}

export function reviewCamera(
  records: readonly TrackRecord[],
  lat: readonly number[],
  lon: readonly number[],
  frames: number,
  fps: number,
): (CameraViewSample | null)[] | undefined {
  if (frames <= 0 || !Number.isFinite(fps) || fps <= 0) return undefined;
  const points = collectCameraPoints(records);
  if (points.length === 0) return undefined;
  const gpsTimes = collectGpsTimes(records);
  if (gpsTimes.length === 0) return undefined;

  const out: (CameraViewSample | null)[] = new Array(frames).fill(null);
  let cursor = 0;
  let gpsCursor = 0;
  let hasAny = false;

  for (let i = 0; i < frames; i++) {
    const t = timeAt(i, fps);
    while (gpsCursor + 1 < gpsTimes.length && gpsTimes[gpsCursor + 1] <= t) {
      gpsCursor++;
    }
    if (!hasFreshGps(gpsTimes, gpsCursor, t)) continue;

    while (cursor + 1 < points.length && points[cursor + 1].tSec <= t) {
      cursor++;
    }
    const left = points[cursor];
    const right = cursor + 1 < points.length ? points[cursor + 1] : null;

    let sample: CameraViewSample | null = null;
    if (t <= left.tSec) {
      if (left.tSec - t <= MAX_CAMERA_GAP_SEC) {
        sample = toCameraViewSample(
          lat[i],
          lon[i],
          left.pitchDeg,
          left.yawDeg !== null ? normalizeDeg(left.yawDeg) : null,
          left.rollDeg,
          left.altRel,
        );
      }
    } else if (!right) {
      if (t - left.tSec <= MAX_CAMERA_GAP_SEC) {
        sample = toCameraViewSample(
          lat[i],
          lon[i],
          left.pitchDeg,
          left.yawDeg !== null ? normalizeDeg(left.yawDeg) : null,
          left.rollDeg,
          left.altRel,
        );
      }
    } else if (right.tSec - left.tSec <= MAX_CAMERA_GAP_SEC) {
      const span = right.tSec - left.tSec;
      const frac = span > 0 ? (t - left.tSec) / span : 0;
      sample = toCameraViewSample(
        lat[i],
        lon[i],
        lerpNullable(left.pitchDeg, right.pitchDeg, frac),
        lerpYawNullable(left.yawDeg, right.yawDeg, frac),
        lerpNullable(left.rollDeg, right.rollDeg, frac),
        lerpNullable(left.altRel, right.altRel, frac),
      );
    }

    if (sample !== null) {
      out[i] = sample;
      hasAny = true;
    }
  }

  return hasAny ? out : undefined;
}
