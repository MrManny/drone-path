// The flight track model the pure serializers consume: vertices at decoded
// GPS fixes, telemetry gaps breaking the line, absolute/GPS altitude, and a
// time only where the source carries trustworthy UTC. Built from the same
// per-source-frame records as the telemetry JSON document, so the CLI and the
// desktop app export byte-identical tracks for the same records.

import type { TelemetryFrameInput } from './telemetry-json.js';
import { absoluteAltitudeM } from './telemetry-math.js';

export interface TrackVertex {
  lat: number;
  lon: number;
  /** Absolute/GPS altitude in meters above mean sea level; null when unknown. */
  altM: number | null;
  /** Epoch milliseconds, trustworthy UTC only; null when unknown. */
  timeMs: number | null;
}

export interface TrackWaypoint {
  lat: number;
  lon: number;
  /** Absolute/GPS altitude in meters above mean sea level; null when unknown. */
  altM: number | null;
  /** Relative altitude in meters above takeoff/ground; null when unknown. */
  altRelM?: number | null;
  /** Timestamp string (ISO-8601 or camera creation time); null when unknown. */
  time?: string | null;
  /** Epoch milliseconds, trustworthy UTC only; null when unknown. */
  timeMs?: number | null;
  /** Optional display name (e.g. filename). */
  name?: string | null;
  /** Gimbal yaw angle in degrees; null when unknown. */
  gimbalYawDeg?: number | null;
  /** Gimbal pitch angle in degrees; null when unknown. */
  gimbalPitchDeg?: number | null;
}

export type TrackSegment = TrackVertex[];

// The one rendering of a vertex's timeMs shared by the GPX, GeoJSON and KML
// serializers: UTC ISO-8601, never a relative or zone-less clock.
export function isoUtc(timeMs: number): string {
  return new Date(timeMs).toISOString();
}

// Time policy: a vertex carries a time only where the source provides
// trustworthy UTC. Neither telemetry source does, measured against real
// footage: the DVTM gimbal device timestamp is milliseconds since power-up
// (34229 ms at clip start, spanning the clip - not an epoch), and the .SRT cue
// wall-clock has no time zone. A relative or zone-less clock is never exported
// as UTC, so no times appear anywhere today. A future source with real UTC
// epoch milliseconds turns on times here and nowhere else.
function timeOf(row: TelemetryFrameInput): number | null {
  void row;
  return null;
}

function vertexOf(row: TelemetryFrameInput): TrackVertex {
  return {
    lat: row.lat as number,
    lon: row.lng as number,
    altM: absoluteAltitudeM(row),
    timeMs: timeOf(row),
  };
}

/**
 * Splits decoded records into track segments: one vertex per record with a
 * GPS fix, a new segment after every run of records without one. Nothing is
 * interpolated or bridged across a gap.
 */
export function buildTrack(rows: readonly TelemetryFrameInput[]): TrackSegment[] {
  const segments: TrackSegment[] = [];
  let current: TrackSegment = [];
  for (const row of rows) {
    const fixed =
      row.lat !== null && row.lat !== undefined && row.lng !== null && row.lng !== undefined;
    if (!fixed) {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
      continue;
    }
    current.push(vertexOf(row));
  }
  if (current.length > 0) segments.push(current);
  return segments;
}

// The track stream carries the source time of every record alongside the
// recording's frame rate and frame count.
export interface TrackRecord extends TelemetryFrameInput {
  /** Source time in seconds from the start of the recording. */
  tSec: number;
}

export interface TrackStream {
  records: readonly TrackRecord[];
  /** Frame rate of the recording. */
  fpsValue: number;
  /** Frame count of the recording. */
  frameCount: number;
}
