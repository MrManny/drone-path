import type { VideoProbe } from './ffmpeg.js';
import type { FfmpegToolPaths } from './ffmpeg-tools.js';
import { loadTelemetrySamples } from './telemetry.js';
import type { SourceSamples } from './telemetry.js';
import { absoluteAltitudeM, computeTelemetryIfFixed } from './telemetry-math.js';
import type { Telemetry } from './telemetry-math.js';
import type { TrackRecord } from './track.js';

export interface TelemetrySnapshot {
  lat: number | null;
  lon: number | null;
  altRelM: number | null;
  altAbsM: number | null;
  speedMps: number | null;
  headingDeg: number | null;
  gimbalPitchDeg: number | null;
  gimbalYawDeg: number | null;
  iso: number | null;
  shutterTime: number | null;
}

export type SnapshotLookup = (tSec: number, frame: number) => TelemetrySnapshot | null;

function nearestTrackRecord(
  records: readonly TrackRecord[],
  tSec: number,
): TrackRecord | null {
  if (records.length === 0) return null;
  let lo = 0;
  let hi = records.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (records[mid].tSec <= tSec) lo = mid;
    else hi = mid;
  }
  return Math.abs(tSec - records[lo].tSec) <= Math.abs(records[hi].tSec - tSec)
    ? records[lo]
    : records[hi];
}

function hasAnySnapshotValue(snapshot: TelemetrySnapshot): boolean {
  return (
    snapshot.lat !== null ||
    snapshot.lon !== null ||
    snapshot.altRelM !== null ||
    snapshot.altAbsM !== null ||
    snapshot.speedMps !== null ||
    snapshot.headingDeg !== null ||
    snapshot.gimbalPitchDeg !== null ||
    snapshot.gimbalYawDeg !== null ||
    snapshot.iso !== null ||
    snapshot.shutterTime !== null
  );
}

/** Builds a nearest-record telemetry snapshot lookup for a probed recording. */
export function buildSnapshotLookup(
  loaded: SourceSamples | null,
  probe: VideoProbe,
): SnapshotLookup {
  if (!loaded || loaded.trackValues.length === 0) {
    return () => null;
  }
  const telemetry: Telemetry | null = computeTelemetryIfFixed(loaded, {
    frames: probe.frames,
    fpsValue: probe.fps.value,
  });

  return (tSec: number, frame: number): TelemetrySnapshot | null => {
    const record = nearestTrackRecord(loaded.trackValues, tSec);
    const frameData = telemetry?.frames[frame];
    const snapshot: TelemetrySnapshot = {
      lat: frameData?.fix?.lat ?? record?.lat ?? null,
      lon: frameData?.fix?.lon ?? record?.lng ?? null,
      altRelM: record?.altRel ?? null,
      altAbsM: record ? absoluteAltitudeM(record) : null,
      speedMps: frameData?.speed ?? null,
      headingDeg: frameData?.headingDeg ?? record?.yawDeg ?? null,
      gimbalPitchDeg: record?.gimbalPitchDeg ?? null,
      gimbalYawDeg: record?.gimbalYawDeg ?? null,
      iso: record?.iso ?? null,
      shutterTime: record?.shutterTime ?? null,
    };
    return hasAnySnapshotValue(snapshot) ? snapshot : null;
  };
}

/** Loads clip telemetry once and returns a nearest-snapshot lookup function. */
export async function loadTelemetrySnapshotLookup(
  tools: FfmpegToolPaths,
  videoPath: string,
  probe: VideoProbe,
  signal?: AbortSignal,
): Promise<SnapshotLookup> {
  const loaded = await loadTelemetrySamples(
    tools,
    videoPath,
    probe.durationSec,
    probe.camMeta,
    signal,
  );
  return buildSnapshotLookup(loaded, probe);
}
