import { DEG_TO_RAD, METERS_PER_DEGREE, normalizeLongitude } from 'drone-path-core/geo';
import type { LatLon } from 'drone-path-core/geo';
import { DEFAULT_CAMERA_FOV } from 'drone-path-core/ground-footprint';
import type { TrackRecord } from 'drone-path-core/track';

import { dvtmCameraPacket } from './cammeta-mp4.js';
import type { CamMetaPacketSpec, DvtmCameraPacketSpec } from './cammeta-mp4.js';
import type { RouteWaypoint } from './locations.js';

export const PIER_CLIP_DURATION_SEC = 40;
export const FLYBY_CLIP_DURATION_SEC = 6;

const REL_ALT_M = 50;
const ABS_ALT_M = 450;
const HALF_HEIGHT_M = REL_ALT_M * Math.tan((DEFAULT_CAMERA_FOV.verticalDeg * DEG_TO_RAD) / 2);

export interface PierSample {
  tSec: number;
  lat: number;
  lon: number;
  relAltM: number;
  absAltM: number;
  gimbal?: {
    pitchDeg: number;
    rollDeg: number;
    yawDeg: number;
  };
}

function offsetFrom(origin: LatLon, northM: number, eastM: number): LatLon {
  const cosLat = Math.cos(origin.lat * DEG_TO_RAD);
  return {
    lat: origin.lat + northM / METERS_PER_DEGREE,
    lon: normalizeLongitude(origin.lon + eastM / (METERS_PER_DEGREE * cosLat)),
  };
}

export interface PierFixtureOptions {
  missingCameraAtSec?: readonly number[];
}

/**
 * Builds 1 Hz telemetry for `pier.mp4` (40 s) around `target`:
 * - 10..13 s: smooth glide at 5.0 m/s with `target` at ~40% mean distance from frame center.
 * - 30..36 s: smooth glide at 1.4 m/s with `target` at ~10% mean distance from frame center.
 * Outside those passes the camera faces south (`yawDeg: 180`, `pitchDeg: -40..-45`), away from `target`.
 */
export function buildPierSamples(target: LatLon, options: PierFixtureOptions = {}): PierSample[] {
  const missing = new Set(options.missingCameraAtSec ?? []);
  const pass1NorthM = -0.4 * HALF_HEIGHT_M;
  const pass2NorthM = -0.098 * HALF_HEIGHT_M;
  const samples: PierSample[] = [];

  for (let tSec = 0; tSec <= PIER_CLIP_DURATION_SEC; tSec += 1) {
    let eastM: number;
    let northM: number;
    let pitchDeg: number;
    let yawDeg: number;

    if (tSec <= 15) {
      eastM = (tSec - 11.5) * 5;
      northM = pass1NorthM;
      if (tSec >= 10 && tSec <= 13) {
        pitchDeg = -90;
        yawDeg = 0;
      } else if (tSec === 9 || tSec === 14) {
        pitchDeg = -45;
        yawDeg = 180;
      } else {
        pitchDeg = -40;
        yawDeg = 180;
      }
    } else if (tSec <= 27) {
      const f = (tSec - 15) / 12;
      eastM = 17.5 + (-8.4 - 17.5) * f;
      northM = pass1NorthM + (pass2NorthM - pass1NorthM) * f;
      pitchDeg = -40;
      yawDeg = 180;
    } else {
      eastM = (tSec - 33) * 1.4;
      northM = pass2NorthM;
      if (tSec >= 30 && tSec <= 36) {
        pitchDeg = -90;
        yawDeg = 0;
      } else if (tSec === 29 || tSec === 37) {
        pitchDeg = -45;
        yawDeg = 180;
      } else {
        pitchDeg = -40;
        yawDeg = 180;
      }
    }

    const pos = offsetFrom(target, northM, eastM);
    samples.push({
      tSec,
      lat: pos.lat,
      lon: pos.lon,
      relAltM: REL_ALT_M,
      absAltM: ABS_ALT_M,
      ...(missing.has(tSec) ? {} : { gimbal: { pitchDeg, rollDeg: 0, yawDeg } }),
    });
  }

  return samples;
}

/**
 * Builds 1 Hz telemetry for `flyby.mp4` (6 s): passes directly over `target` at t = 3 s
 * while pitched forward north (`pitchDeg: -35, yawDeg: 0`), so `target` stays behind the camera view.
 */
export function buildFlybySamples(target: LatLon): PierSample[] {
  const samples: PierSample[] = [];
  for (let tSec = 0; tSec <= FLYBY_CLIP_DURATION_SEC; tSec += 1) {
    const pos = offsetFrom(target, 0, (tSec - 3) * 10);
    samples.push({
      tSec,
      lat: pos.lat,
      lon: pos.lon,
      relAltM: REL_ALT_M,
      absAltM: ABS_ALT_M,
      gimbal: { pitchDeg: -35, rollDeg: 0, yawDeg: 0 },
    });
  }
  return samples;
}

export function samplesToTrackRecords(samples: readonly PierSample[]): TrackRecord[] {
  return samples.map((sample) => ({
    tSec: sample.tSec,
    lat: sample.lat,
    lng: sample.lon,
    altRel: sample.relAltM,
    altAbs: sample.absAltM,
    ...(sample.gimbal
      ? {
          gimbalPitchDeg: sample.gimbal.pitchDeg,
          gimbalRollDeg: sample.gimbal.rollDeg,
          gimbalYawDeg: sample.gimbal.yawDeg,
        }
      : {}),
  }));
}

export function samplesToWaypoints(samples: readonly PierSample[]): RouteWaypoint[] {
  return samples.map((sample) => ({
    lat: sample.lat,
    lon: sample.lon,
    tSec: sample.tSec,
    altAbs: sample.absAltM,
  }));
}

export function samplesToCamMetaPackets(samples: readonly PierSample[]): CamMetaPacketSpec[] {
  return samples.map((sample) => {
    const packetSpec: DvtmCameraPacketSpec = {
      lat: sample.lat,
      lon: sample.lon,
      relAltM: sample.relAltM,
      absAltM: sample.absAltM,
      faiDeg: 0,
      ...(sample.gimbal ? { gimbal: sample.gimbal } : {}),
    };
    return { tSec: sample.tSec, payload: dvtmCameraPacket(packetSpec) };
  });
}
