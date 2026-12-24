import { codedError } from './errors.js';
import { bearingDeg, circularMeanDeg, haversineM, normalizeDeg, wrapLongitude } from './geo.js';
import type { Bbox, LatLon } from './geo.js';
import type { CamMetaMethod } from './cammeta-decode.js';
import { timeAt } from './frametime.js';
import type { TelemetryFrameInput } from './telemetry-json.js';

export type TelemetrySource = 'srt' | 'cammeta';
type TelemetryMethod = 'srt-cues' | CamMetaMethod;
export type HeadingMode = 'yaw' | 'cog';

// These key names are the window.__DATA wire format: never rename them.
export interface FrameChannels {
  lat: number[];
  lon: number[];
  alt: (number | null)[];
  speed: (number | null)[];
  headingDeg: number[];
}

interface FrameData {
  fix: LatLon | null;
  alt: number | null;
  speed: number | null;
  headingDeg: number;
}

export interface Telemetry {
  source: TelemetrySource;
  method: TelemetryMethod;
  headingMode: HeadingMode;
  sampleCount: number;
  fixCount: number;
  noLock: number;
  frames: FrameData[];
  bbox: Bbox;
  trackDistanceM: number;
}

export interface TelemetrySample {
  tSec: number;
  fix: LatLon | null;
  relAlt: number | null;
  absAlt: number | null;
  yawDeg: number | null;
}

export interface TelemetrySamples {
  samples: TelemetrySample[];
  source: TelemetrySource;
  method: TelemetryMethod;
  noLock: number;
}

type FramePosition = Pick<FrameData, 'fix' | 'alt'>;

type FixSample = TelemetrySample & { fix: LatLon };

export const MIN_TELEMETRY_FIXES = 2;

const MAX_INTERPOLATION_GAP_S = 3;
const SPEED_HALF_WINDOW_S = 0.375;
const HEADING_MIN_MOVE_M = 1.5;
const HEADING_HALF_WINDOW_S = 0.35;
const HEADING_MAX_BASELINE_S = 3;
const HEADING_MIN_SPEED_MPS = 0.5;
const HEADING_SPEED_SMOOTHING_SPAN = 5;
const HEADING_SMOOTHING_SPAN = 4;

function isFixSample(sample: TelemetrySample): sample is FixSample {
  return sample.fix !== null;
}

function altitudeOf(sample: TelemetrySample): number | null {
  return sample.relAlt ?? sample.absAlt ?? null;
}

function positionOfSample(sample: TelemetrySample): FramePosition {
  return { fix: sample.fix, alt: altitudeOf(sample) };
}

function interpolateAltitude(
  a: TelemetrySample,
  b: TelemetrySample,
  fraction: number,
): number | null {
  const altA = altitudeOf(a);
  const altB = altitudeOf(b);
  if (altA === null) return altB;
  if (altB === null) return altA;
  return altA + (altB - altA) * fraction;
}

function nearestFix(
  samples: TelemetrySample[],
  idx: number,
  direction: number,
): FixSample | null {
  let i = idx;
  while (i >= 0 && i < samples.length) {
    const sample = samples[i];
    if (isFixSample(sample)) return sample;
    i += direction;
  }
  return null;
}

function positionAt(
  samples: TelemetrySample[],
  t: number,
  maxGapSec = MAX_INTERPOLATION_GAP_S,
): FramePosition {
  const n = samples.length;
  if (n === 0) return { fix: null, alt: null };
  if (t <= samples[0].tSec) return positionOfSample(samples[0]);
  if (t >= samples[n - 1].tSec) return positionOfSample(samples[n - 1]);

  const lo = sampleIndexBefore(samples, t);
  const hi = lo + 1;
  const a = nearestFix(samples, lo, -1);
  const b = nearestFix(samples, hi, 1);
  if (a !== null && b === null) return positionOfSample(a);
  if (a === null && b !== null) return positionOfSample(b);
  if (a === null || b === null) return { fix: null, alt: null };

  const dt = b.tSec - a.tSec;
  const gapOk = dt > 0 && dt <= maxGapSec;
  const fraction = gapOk ? (t - a.tSec) / dt : 0;
  const longitudeDelta = wrapLongitude(b.fix.lon - a.fix.lon);
  return {
    fix: {
      lat: a.fix.lat + (b.fix.lat - a.fix.lat) * fraction,
      lon: wrapLongitude(a.fix.lon + longitudeDelta * fraction),
    },
    alt: interpolateAltitude(a, b, fraction),
  };
}

function sampleIndexBefore(samples: TelemetrySample[], t: number): number {
  let lo = 0;
  let hi = samples.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].tSec <= t) lo = mid;
    else hi = mid;
  }
  return lo;
}

function nearestSampleIndex(samples: TelemetrySample[], t: number): number {
  const lo = sampleIndexBefore(samples, t);
  const hi = Math.min(lo + 1, samples.length - 1);
  return t - samples[lo].tSec <= samples[hi].tSec - t ? lo : hi;
}

function computeTrackStats(
  fixes: FixSample[],
): { bbox: Bbox; trackDistanceM: number; distanceByFix: number[] } {
  const bbox: Bbox = {
    minLat: Infinity,
    maxLat: -Infinity,
    minLon: Infinity,
    maxLon: -Infinity,
  };
  let trackDistanceM = 0;
  const distanceByFix: number[] = [];
  let prev: LatLon | null = null;
  for (const { fix } of fixes) {
    bbox.minLat = Math.min(bbox.minLat, fix.lat);
    bbox.maxLat = Math.max(bbox.maxLat, fix.lat);
    bbox.minLon = Math.min(bbox.minLon, fix.lon);
    bbox.maxLon = Math.max(bbox.maxLon, fix.lon);
    if (prev !== null) {
      trackDistanceM += haversineM(prev, fix);
    }
    distanceByFix.push(trackDistanceM);
    prev = fix;
  }
  return { bbox, trackDistanceM, distanceByFix };
}

function mapWindow<T>(
  length: number,
  span: number,
  combine: (lo: number, hi: number) => T,
): T[] {
  const out: T[] = new Array(length);
  for (let k = 0; k < length; k++) {
    out[k] = combine(Math.max(0, k - span), Math.min(length - 1, k + span));
  }
  return out;
}

function trackDistanceAt(fixes: FixSample[], distanceByFix: number[], time: number): number {
  const last = fixes.length - 1;
  if (time <= fixes[0].tSec) return 0;
  if (time >= fixes[last].tSec) return distanceByFix[last];

  const lo = sampleIndexBefore(fixes, time);
  const hi = lo + 1;
  const fraction = (time - fixes[lo].tSec) / (fixes[hi].tSec - fixes[lo].tSec);
  return distanceByFix[lo] + (distanceByFix[hi] - distanceByFix[lo]) * fraction;
}

function horizontalSpeedAt(fixes: FixSample[], distanceByFix: number[], time: number): number {
  const firstTime = fixes[0].tSec;
  const lastTime = fixes[fixes.length - 1].tSec;
  const center = Math.max(firstTime, Math.min(lastTime, time));
  const start = Math.max(firstTime, center - SPEED_HALF_WINDOW_S);
  const end = Math.min(lastTime, center + SPEED_HALF_WINDOW_S);
  if (end - start <= 0.001) return 0;

  // Use distance along the track so a turn within the window does not reduce the estimate.
  const distance = trackDistanceAt(fixes, distanceByFix, end) - trackDistanceAt(fixes, distanceByFix, start);
  return distance / (end - start);
}

function computeHeadingSpeedByFix(fixes: FixSample[]): number[] {
  if (fixes.length === 2) {
    const dt = fixes[1].tSec - fixes[0].tSec;
    const speed = dt > 0.001 ? haversineM(fixes[0].fix, fixes[1].fix) / dt : 0;
    return [speed, speed];
  }

  const rawSpeed: (number | null)[] = new Array(fixes.length).fill(null);
  for (let k = 1; k < fixes.length - 1; k++) {
    const dt = fixes[k + 1].tSec - fixes[k - 1].tSec;
    if (dt > 0.001) {
      rawSpeed[k] = haversineM(fixes[k - 1].fix, fixes[k + 1].fix) / dt;
    }
  }
  rawSpeed[0] = rawSpeed[1] ?? 0;
  rawSpeed[fixes.length - 1] = rawSpeed[fixes.length - 2] ?? 0;

  return mapWindow(fixes.length, HEADING_SPEED_SMOOTHING_SPAN, (lo, hi) => {
    let sum = 0;
    let count = 0;
    for (let j = lo; j <= hi; j++) {
      const v = rawSpeed[j];
      if (v !== null) {
        sum += v;
        count++;
      }
    }
    return count ? sum / count : 0;
  });
}

interface HeadingResult {
  headingByFix: number[];
  headingMode: HeadingMode;
}

function computeHeadingByFix(
  fixes: FixSample[],
): HeadingResult {
  const hasYaw = fixes.some((fix) => fix.yawDeg !== null);
  const headingMode: HeadingMode = hasYaw ? 'yaw' : 'cog';

  const rawHeading: (number | null)[] = new Array(fixes.length).fill(null);
  if (hasYaw) {
    fillYawHeadings(fixes, rawHeading);
  } else {
    // Keep the movement threshold tied to the existing short baseline for course over ground.
    fillCourseOverGroundHeadings(fixes, computeHeadingSpeedByFix(fixes), rawHeading);
  }
  fillHeadingGaps(rawHeading);

  const defaultHeading = rawHeading[0] ?? firstKnownHeading(rawHeading) ?? 0;
  const headingByFix = mapWindow(fixes.length, HEADING_SMOOTHING_SPAN, (lo, hi) => {
    const window: number[] = [];
    for (let j = lo; j <= hi; j++) {
      window.push(rawHeading[j] ?? defaultHeading);
    }
    return circularMeanDeg(window);
  });
  return { headingByFix, headingMode };
}

function fillYawHeadings(
  fixes: FixSample[],
  rawHeading: (number | null)[],
): void {
  for (let k = 0; k < fixes.length; k++) {
    const yaw = fixes[k].yawDeg;
    if (yaw !== null && Number.isFinite(yaw)) rawHeading[k] = normalizeDeg(yaw);
  }
}

function fillCourseOverGroundHeadings(
  fixes: FixSample[],
  speedByFix: number[],
  rawHeading: (number | null)[],
): void {
  for (let k = 0; k < fixes.length; k++) {
    const tk = fixes[k].tSec;
    if ((speedByFix[k] ?? 0) < HEADING_MIN_SPEED_MPS) continue;
    let ka = k;
    let kb = k;
    let displacement = 0;
    for (const half of [HEADING_HALF_WINDOW_S, HEADING_MAX_BASELINE_S]) {
      ka = k;
      kb = k;
      while (ka > 0 && fixes[ka].tSec > tk - half) ka--;
      while (kb < fixes.length - 1 && fixes[kb].tSec < tk + half) kb++;
      displacement = haversineM(fixes[ka].fix, fixes[kb].fix);
      if (displacement >= HEADING_MIN_MOVE_M) break;
    }
    if (displacement >= HEADING_MIN_MOVE_M) {
      rawHeading[k] = bearingDeg(fixes[ka].fix, fixes[kb].fix);
    }
  }
}

function fillHeadingGaps(rawHeading: (number | null)[]): void {
  let last: number | null = null;
  for (let k = 0; k < rawHeading.length; k++) {
    if (rawHeading[k] !== null) last = rawHeading[k];
    else rawHeading[k] = last;
  }
  const fallback = firstKnownHeading(rawHeading) ?? 0;
  for (let k = 0; k < rawHeading.length; k++) {
    rawHeading[k] ??= fallback;
  }
}

function firstKnownHeading(rawHeading: (number | null)[]): number | null {
  for (const heading of rawHeading) {
    if (heading !== null) return heading;
  }
  return null;
}

function buildFrameData(
  samples: TelemetrySample[],
  fixes: FixSample[],
  frames: number,
  fpsValue: number,
  distanceByFix: number[],
  headingByFix: number[],
): FrameData[] {
  const frameData: FrameData[] = [];
  for (let frame = 0; frame < frames; frame++) {
    const t = timeAt(frame, fpsValue);
    const pos = positionAt(samples, t);
    // Look up the nearest valid fix so mid-flight no-lock cues do not reset heading.
    const fi = nearestSampleIndex(fixes, t);
    frameData.push({
      fix: pos.fix,
      alt: pos.alt,
      speed: Math.round(horizontalSpeedAt(fixes, distanceByFix, t) * 10) / 10,
      headingDeg: Math.round(headingByFix[fi] * 10) / 10,
    });
  }
  return frameData;
}

function bridgeMissingFramePositions(frameData: FrameData[]): void {
  const first = frameData.find((d) => d.fix !== null);
  const last = frameData.findLast((d) => d.fix !== null);
  if (!first || !last) return;
  let lead = 0;
  while (lead < frameData.length && frameData[lead].fix === null) {
    frameData[lead].fix = first.fix;
    lead++;
  }
  let trail = frameData.length - 1;
  while (trail >= lead && frameData[trail].fix === null) {
    frameData[trail].fix = last.fix;
    trail--;
  }
}

export function computeTelemetry(
  loaded: TelemetrySamples,
  timing: { frames: number; fpsValue: number },
): Telemetry {
  const { samples, source, method, noLock } = loaded;
  const fixes = samples.filter(isFixSample);
  if (fixes.length < MIN_TELEMETRY_FIXES) {
    throw codedError(`telemetry has fewer than ${MIN_TELEMETRY_FIXES} GPS fixes`, {
      code: 'NO_TELEMETRY',
    });
  }

  const { bbox, trackDistanceM, distanceByFix } = computeTrackStats(fixes);
  const { headingByFix, headingMode } = computeHeadingByFix(fixes);

  const frameData = buildFrameData(
    samples,
    fixes,
    timing.frames,
    timing.fpsValue,
    distanceByFix,
    headingByFix,
  );
  bridgeMissingFramePositions(frameData);

  return {
    source,
    method,
    headingMode,
    sampleCount: samples.length,
    fixCount: fixes.length,
    noLock,
    frames: frameData,
    bbox,
    trackDistanceM,
  };
}

export function countTelemetryFixes(samples: readonly TelemetrySample[]): number {
  return samples.filter(isFixSample).length;
}

// Null when the samples carry too few GPS fixes to derive a track.
export function computeTelemetryIfFixed(
  loaded: TelemetrySamples,
  timing: { frames: number; fpsValue: number },
): Telemetry | null {
  return countTelemetryFixes(loaded.samples) >= MIN_TELEMETRY_FIXES
    ? computeTelemetry(loaded, timing)
    : null;
}

// Prefers the recorded absolute altitude, falling back to the GPS altitude;
// non-finite values count as unknown.
export function absoluteAltitudeM(
  record: Pick<TelemetryFrameInput, 'altAbs' | 'gpsAltMm'>,
): number | null {
  const { altAbs, gpsAltMm } = record;
  if (typeof altAbs === 'number' && Number.isFinite(altAbs)) return altAbs;
  if (typeof gpsAltMm === 'number' && Number.isFinite(gpsAltMm)) return gpsAltMm / 1000;
  return null;
}
