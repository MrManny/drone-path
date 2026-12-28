import {
  footprintBbox,
  footprintContains,
  projectGroundFootprint,
  projectPointToFrame,
} from 'drone-path-core/ground-footprint';
import type { FrameProjection, GroundCamera, GroundFootprint } from 'drone-path-core/ground-footprint';
import type { Bbox, LatLon } from 'drone-path-core/geo';
import { roundTo } from 'drone-path-core/rounding';
import type { KinematicShot, ShotType } from 'drone-path-core/shot-segmentation';
import { mean, variance } from 'drone-path-core/stats';
import type { TrackRecord } from 'drone-path-core/track';

/**
 * Maximum elapsed time between consecutive 1 Hz gaze samples treated as continuous.
 * `sampleGaze` enforces >= 1.0 s spacing; 1.5 s tolerates frame-rate jitter (e.g. 24-60 fps or ~2 Hz)
 * while splitting whenever one or more 1-second samples are missing (>= 2.0 s gap).
 */
export const MAX_GAZE_CONTINUITY_GAP_SEC = 1.5;

export interface GazeSample {
  tSec: number;
  polygon: GroundFootprint;
  camera?: GroundCamera;
}

export interface PointFramingSample {
  tSec: number;
  inFrame: boolean;
  x: number | null;
  y: number | null;
  centerDistancePct: number | null;
}

export interface TrackSegmentBounds {
  minTSec: number;
  maxTSec: number;
}

export interface PointShotRange {
  startSec: number;
  endSec: number;
  durationSec: number;
  motionType: ShotType;
  smoothness: number;
  meanCenterDistancePct: number | null;
  framingStability: number | null;
  closestSampleTimeSec: number | null;
  footprint: GroundFootprint;
}

interface EvaluatedGazeSample {
  sample: GazeSample;
  inFrame: boolean;
  projection: FrameProjection | null;
}

export function sampleGaze(records: readonly TrackRecord[]): GazeSample[] {
  const samples: GazeSample[] = [];
  let nextSec = -Infinity;
  for (const { tSec, lat, lng, altRel, gimbalPitchDeg, gimbalYawDeg, gimbalRollDeg } of records) {
    if (!Number.isFinite(tSec) || tSec < nextSec || typeof lat !== 'number' || typeof lng !== 'number' || typeof altRel !== 'number'
      || typeof gimbalPitchDeg !== 'number' || typeof gimbalYawDeg !== 'number') continue;
    const camera: GroundCamera = {
      lat, lon: lng, altitudeM: altRel, pitchDeg: gimbalPitchDeg, yawDeg: gimbalYawDeg,
      rollDeg: gimbalRollDeg ?? 0,
    };
    const polygon = projectGroundFootprint(camera);
    if (polygon === null) continue;
    samples.push({ tSec, polygon, camera });
    nextSec = tSec + 1;
  }
  return samples;
}

export function gazeBbox(samples: readonly GazeSample[]): Bbox | null {
  if (samples.length === 0) return null;
  const bounds: Bbox = { minLat: 90, maxLat: -90, minLon: 180, maxLon: -180 };
  for (const { polygon } of samples) {
    const bbox = footprintBbox(polygon);
    bounds.minLat = Math.min(bounds.minLat, bbox.minLat);
    bounds.maxLat = Math.max(bounds.maxLat, bbox.maxLat);
    bounds.minLon = Math.min(bounds.minLon, bbox.minLon > bbox.maxLon ? -180 : bbox.minLon);
    bounds.maxLon = Math.max(bounds.maxLon, bbox.minLon > bbox.maxLon ? 180 : bbox.maxLon);
  }
  return bounds;
}

function evaluateGazeSample(sample: GazeSample, point: LatLon): EvaluatedGazeSample {
  if (sample.camera) {
    const projection = projectPointToFrame(sample.camera, point);
    return { sample, inFrame: projection?.inFrame === true, projection };
  }
  return {
    sample,
    inFrame: footprintContains(sample.polygon, point),
    projection: null,
  };
}

export function projectGazeSample(sample: GazeSample, point: LatLon): PointFramingSample {
  const { inFrame, projection } = evaluateGazeSample(sample, point);
  if (projection === null) {
    return { tSec: sample.tSec, inFrame, x: null, y: null, centerDistancePct: null };
  }
  return {
    tSec: sample.tSec,
    inFrame,
    x: roundTo(projection.x, 4),
    y: roundTo(projection.y, 4),
    centerDistancePct: roundTo(projection.centerDistancePct, 2),
  };
}

function hasTelemetryBreakBetween(
  tPrev: number, tCurr: number, trackSegments: readonly TrackSegmentBounds[],
): boolean {
  for (let i = 0; i < trackSegments.length - 1; i++) {
    const endPrev = trackSegments[i].maxTSec;
    const startNext = trackSegments[i + 1].minTSec;
    if (endPrev < startNext) {
      if (tPrev <= endPrev && tCurr >= startNext) return true;
    } else if (tPrev < startNext && tCurr > endPrev) {
      return true;
    }
  }
  return false;
}

function summarizePointShotRun(run: readonly EvaluatedGazeSample[], segment: KinematicShot): PointShotRange | null {
  if (run.length < 2) return null;
  const startSec = run[0].sample.tSec;
  const endSec = run[run.length - 1].sample.tSec;
  const rawDuration = endSec - startSec;
  if (rawDuration <= 0) return null;
  const durationSec = roundTo(rawDuration, 3);
  if (durationSec <= 0) return null;

  let meanCenterDistancePct: number | null = null;
  let framingStability: number | null = null;
  let closestSampleTimeSec: number | null = null;
  let representative = run[Math.floor(run.length / 2)];

  if (run.every((entry) => entry.projection !== null)) {
    const projections = run.map((entry) => entry.projection!);
    meanCenterDistancePct = roundTo(mean(projections.map((p) => p.centerDistancePct)), 2);
    const var2D = variance(projections.map((p) => p.x)) + variance(projections.map((p) => p.y));
    // Variance of 2D normalized frame position keeps steady off-center shots near 1.0.
    framingStability = roundTo(Math.min(1, Math.max(0, Math.exp(-4 * var2D))), 3);

    let best = run[0];
    for (let i = 1; i < run.length; i++) {
      if (run[i].projection!.centerDistancePct < best.projection!.centerDistancePct - 1e-12) {
        best = run[i];
      }
    }
    closestSampleTimeSec = best.sample.tSec;
    representative = best;
  }

  return {
    startSec,
    endSec,
    durationSec,
    motionType: segment.type,
    smoothness: segment.smoothness,
    meanCenterDistancePct,
    framingStability,
    closestSampleTimeSec,
    footprint: representative.sample.polygon,
  };
}

function measureSingleSamplePointShot(sample: GazeSample, point: LatLon): PointShotRange[] {
  const { inFrame, projection } = evaluateGazeSample(sample, point);
  if (!inFrame) return [];
  return [{
    startSec: sample.tSec,
    endSec: sample.tSec,
    durationSec: 0,
    motionType: 'hover',
    smoothness: 1,
    meanCenterDistancePct: projection === null ? null : roundTo(projection.centerDistancePct, 2),
    framingStability: projection === null ? null : 1,
    closestSampleTimeSec: projection === null ? null : sample.tSec,
    footprint: sample.polygon,
  }];
}

/**
 * Groups consecutive gaze samples where `point` is in frame, splitting at out-of-frame samples,
 * missing-sample gaps exceeding {@link MAX_GAZE_CONTINUITY_GAP_SEC}, telemetry breaks, and motion segment boundaries.
 */
export function measureContinuousPointShots(
  gaze: readonly GazeSample[],
  segments: readonly KinematicShot[],
  trackSegments: readonly TrackSegmentBounds[],
  point: LatLon,
): PointShotRange[] {
  if (gaze.length === 1) {
    return segments.length === 0 ? measureSingleSamplePointShot(gaze[0], point) : [];
  }
  if (gaze.length < 2 || segments.length === 0) return [];
  const sortedGaze = [...gaze].sort((a, b) => a.tSec - b.tSec);
  const sortedSegments = [...segments].sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
  const sortedTrack = [...trackSegments].sort((a, b) => a.minTSec - b.minTSec || a.maxTSec - b.maxTSec);
  const evaluated = sortedGaze.map((sample) => evaluateGazeSample(sample, point));

  const ranges: PointShotRange[] = [];
  for (const segment of sortedSegments) {
    let run: EvaluatedGazeSample[] = [];
    const flush = () => {
      const range = summarizePointShotRun(run, segment);
      if (range) ranges.push(range);
      run = [];
    };

    for (const entry of evaluated) {
      const roundedT = roundTo(entry.sample.tSec, 3);
      if (roundedT < segment.startSec) continue;
      if (roundedT > segment.endSec) break;
      if (!entry.inFrame) {
        flush();
        continue;
      }
      const prev = run.at(-1);
      if (prev) {
        const dt = entry.sample.tSec - prev.sample.tSec;
        if (dt > MAX_GAZE_CONTINUITY_GAP_SEC || hasTelemetryBreakBetween(prev.sample.tSec, entry.sample.tSec, sortedTrack)) {
          flush();
        }
      }
      run.push(entry);
    }
    flush();
  }
  return ranges;
}
