import { readdir, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

import PQueue from 'p-queue';
import { errorMessage, isNoTelemetryError } from 'drone-path-core/errors';
import { probeVideo } from 'drone-path-core/ffmpeg';
import type { VideoProbe } from 'drone-path-core/ffmpeg';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';
import type { Bbox } from 'drone-path-core/geo';
import { isPhoto } from 'drone-path-core/media';
import type { MediaType } from 'drone-path-core/media';
import { photoTelemetryMethod, photoTrackRecord, readPhotoTelemetry } from 'drone-path-core/photo-telemetry';
import type { PhotoTelemetry } from 'drone-path-core/photo-telemetry';
import type { TrackRecord } from 'drone-path-core/track';
import { segmentFlightShots } from 'drone-path-core/shot-segmentation';
import type { KinematicShot } from 'drone-path-core/shot-segmentation';
import { loadTelemetrySamples } from 'drone-path-core/telemetry';
import type { SourceSamples } from 'drone-path-core/telemetry';

import { sampleGaze } from './gaze.js';
import type { GazeSample } from './gaze.js';
import { summarizeTrack } from './scan-track.js';
import type { ScanPoint } from './scan-track.js';

export type ScanStatus = 'ok' | 'no-telemetry' | 'no-gps' | 'error';

export { isPhoto, mediaTypeOf } from 'drone-path-core/media';
export type { MediaType } from 'drone-path-core/media';

type ScanVideo = Pick<VideoProbe, 'fps' | 'frames' | 'width' | 'height'> & { durationSec: number | null };

export interface ScanPhotoMetadata {
  altAbs: number | null;
  altRel: number | null;
  gimbalYawDeg: number | null;
  gimbalPitchDeg: number | null;
  gimbalRollDeg?: number | null;
}

// The archived counterpart of photoTrackRecord, for photos whose file is offline.
export function scanPhotoTrackRecord(
  photo: ScanPhotoMetadata,
  point: Pick<TrackRecord, 'tSec' | 'lat' | 'lng'>,
): TrackRecord {
  return {
    ...point,
    altAbs: photo.altAbs,
    altRel: photo.altRel,
    gimbalYawDeg: photo.gimbalYawDeg,
    gimbalPitchDeg: photo.gimbalPitchDeg,
    gimbalRollDeg: photo.gimbalRollDeg ?? null,
  };
}

export interface ScanRecord {
  path: string;
  mediaType?: MediaType;
  size: number | null;
  mtimeMs: number | null;
  status: ScanStatus;
  video: ScanVideo | null;
  photo?: ScanPhotoMetadata | null;
  /** Original camera tag, with unverified accuracy and time zone. */
  cameraCreationTime: string | null;
  telemetry: {
    source: SourceSamples['source'] | 'xmp' | 'exif';
    method: SourceSamples['method'] | 'photo-xmp' | 'photo-exif';
    fixCount: number;
    noLock: number;
    trackDistanceM: number;
  } | null;
  bbox: Bbox | null;
  track: ScanPoint[][];
  error: string | null;
}

export type ScanTelemetry = NonNullable<ScanRecord['telemetry']>;

export interface ScanOptions {
  tools: FfmpegToolPaths;
  recurse?: boolean;
  concurrency?: number;
  signal?: AbortSignal;
  sidecarFor?: (file: string) => string | null | undefined;
  onRecord?: (record: ScanRecord) => void;
  onTrack?: (file: string, segments: ScanPoint[][]) => void;
  onGaze?: (file: string, samples: GazeSample[]) => void;
  onSegments?: (file: string, segments: KinematicShot[]) => void;
}

function isRecording(name: string): boolean {
  const lower = name.toLowerCase();
  return (lower.endsWith('.mp4') && !lower.endsWith('_map.mp4')) || isPhoto(lower);
}

export async function discoverRecordings(
  dirs: readonly string[], { recurse, signal }: Pick<ScanOptions, 'recurse' | 'signal'> = {},
): Promise<string[]> {
  const visited = new Set<string>();
  const found: string[] = [];
  const pending: string[] = [];
  for (const dir of dirs) {
    signal?.throwIfAborted();
    pending.push(await realpath(dir));
  }
  for (const dir of pending) {
    signal?.throwIfAborted();
    if (visited.has(dir)) continue;
    visited.add(dir);
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory() && recurse) pending.push(full);
      if (entry.isFile() && isRecording(entry.name)) found.push(full);
    }
  }
  return found.sort();
}

// The one photo-to-track mapping shared by archive scans and direct probes such as MCP clip_get_telemetry.
export function summarizePhotoTelemetry(photo: PhotoTelemetry, onTrack?: (segments: ScanPoint[][]) => void) {
  const sample = photoTrackRecord(photo);
  const { bbox, track, fixCount, trackDistanceM } = summarizeTrack([sample], onTrack);
  const telemetry: ScanTelemetry = {
    source: photo.source,
    method: photoTelemetryMethod(photo.source),
    fixCount,
    noLock: fixCount > 0 ? 0 : 1,
    trackDistanceM,
  };
  return { sample, bbox, track, telemetry };
}

async function scanPhotoRecording(
  file: string,
  { signal, onTrack, onGaze }: Pick<ScanOptions, 'signal' | 'onTrack' | 'onGaze'>,
): Promise<ScanRecord> {
  signal?.throwIfAborted();
  const record: ScanRecord = {
    path: file, mediaType: 'photo', size: null, mtimeMs: null, status: 'error', video: null,
    cameraCreationTime: null, telemetry: null, bbox: null, track: [], error: null,
  };
  try {
    const stats = await stat(file);
    if (!stats.isFile()) throw new Error('photo is no longer a regular file');
    record.size = stats.size;
    record.mtimeMs = stats.mtimeMs;
    signal?.throwIfAborted();

    const photo = await readPhotoTelemetry(file);
    signal?.throwIfAborted();
    record.cameraCreationTime = photo.createdAt;
    record.photo = {
      altAbs: photo.altAbs,
      altRel: photo.altRel,
      gimbalYawDeg: photo.gimbalYawDeg,
      gimbalPitchDeg: photo.gimbalPitchDeg,
      gimbalRollDeg: photo.gimbalRollDeg,
    };
    const { sample, bbox, track, telemetry } = summarizePhotoTelemetry(
      photo, onTrack && ((segments) => onTrack(file, segments)),
    );
    record.bbox = bbox;
    record.track = track;
    record.telemetry = telemetry;
    if (onGaze) {
      const gaze = sampleGaze([sample]);
      if (gaze.length > 0) onGaze(file, gaze);
    }
    record.status = telemetry.fixCount > 0 ? 'ok' : 'no-gps';
  } catch (error) {
    signal?.throwIfAborted();
    if (isNoTelemetryError(error)) {
      record.status = 'no-telemetry';
    } else {
      record.error = errorMessage(error);
    }
  }
  return record;
}

export async function scanRecording(
  file: string, { tools, signal, sidecarFor, onTrack, onGaze, onSegments }:
    Pick<ScanOptions, 'tools' | 'signal' | 'sidecarFor' | 'onTrack' | 'onGaze' | 'onSegments'>,
): Promise<ScanRecord> {
  if (isPhoto(file)) {
    return scanPhotoRecording(file, { signal, onTrack, onGaze });
  }
  signal?.throwIfAborted();
  const record: ScanRecord = {
    path: file, mediaType: 'video', size: null, mtimeMs: null, status: 'error', video: null,
    cameraCreationTime: null, telemetry: null, bbox: null, track: [], error: null,
  };
  try {
    const stats = await stat(file);
    if (!stats.isFile()) throw new Error('recording is no longer a regular file');
    record.size = stats.size;
    record.mtimeMs = stats.mtimeMs;
    signal?.throwIfAborted();
    const { fps, frames, width, height, durationSec, creationTime, camMeta } =
      await probeVideo(tools, file, undefined, signal);
    record.video = { fps, frames, width, height, durationSec: Number.isFinite(durationSec) ? durationSec : null };
    record.cameraCreationTime = creationTime ?? null;

    const loaded = await loadTelemetrySamples(tools, file, durationSec, camMeta, signal, sidecarFor?.(file));
    signal?.throwIfAborted();
    if (!loaded) {
      record.status = 'no-telemetry';
      return record;
    }
    if (loaded.trackValues.length === 0) {
      throw new Error('cam meta stream contains no readable telemetry samples');
    }

    const { bbox, track, fixCount, trackDistanceM } = summarizeTrack(
      loaded.trackValues, onTrack && ((segments) => onTrack(file, segments)),
    );
    record.bbox = bbox;
    record.track = track;
    record.telemetry = { source: loaded.source, method: loaded.method, fixCount, noLock: loaded.noLock, trackDistanceM };
    if (onGaze && loaded.method === 'dvtm-packets') onGaze(file, sampleGaze(loaded.trackValues));
    if (onSegments && fixCount > 0) onSegments(file, segmentFlightShots(loaded.trackValues));
    record.status = fixCount > 0 ? 'ok' : 'no-gps';
  } catch (error) {
    signal?.throwIfAborted();
    record.error = errorMessage(error);
  }
  return record;
}

export async function scanRecordings(files: readonly string[], options: ScanOptions): Promise<ScanRecord[]> {
  const queue = new PQueue({ concurrency: options.concurrency ?? 4 });
  // Wait for active tasks to release their file handles and child processes after abort.
  const results = await Promise.allSettled(files.map((file) => queue.add(async () => {
    const record = await scanRecording(file, options);
    options.onRecord?.(record);
    return record;
  })));
  options.signal?.throwIfAborted();
  return results.map((result) => {
    if (result.status === 'rejected') throw result.reason;
    return result.value;
  });
}
