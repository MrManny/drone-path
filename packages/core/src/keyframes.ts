import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runTool } from './exec-tool.js';
import { probeVideo, translateMissingToolError } from './ffmpeg.js';
import type { VideoProbe } from './ffmpeg.js';
import type { FfmpegToolPaths } from './ffmpeg-tools.js';
import { timeAt } from './frametime.js';
import { buildSharpnessFilterGraph, scoreFrameSharpnessOutput } from './sharpness.js';
import type { FrameSharpness } from './sharpness.js';
import { loadTelemetrySamples } from './telemetry.js';
import type { SourceSamples } from './telemetry.js';
import { absoluteAltitudeM, computeTelemetryIfFixed } from './telemetry-math.js';
import type { Telemetry } from './telemetry-math.js';
import type { TrackRecord } from './track.js';

export type KeyframeRequest =
  | { kind: 'time'; tSec: number }
  | { kind: 'frame'; frame: number };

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

export interface ExtractedKeyframe {
  path: string;
  tSec: number;
  frame: number;
  width: number;
  height: number;
  telemetry: TelemetrySnapshot | null;
  sharpness?: FrameSharpness;
}

export interface ExtractKeyframesOptions {
  at: readonly KeyframeRequest[];
  maxWidth?: number;
  outDir?: string;
  /**
   * Optional hook that checks each planned output path before any frame is written;
   * throw to refuse. FFmpeg still writes to the planned path so the `.jpg` name decides the format.
   */
  validateOutPath?: (outPath: string) => void;
  sharpness?: boolean;
  /** When false, skip loading clip telemetry and set each keyframe's telemetry to null. Defaults to true. */
  includeTelemetry?: boolean;
  tools: FfmpegToolPaths;
  signal?: AbortSignal;
}

const MAX_EXTRACT_CONCURRENCY = 4;

interface ResolvedTarget {
  tSec: number;
  frame: number;
}

function parseFrameToken(raw: string, token: string): KeyframeRequest {
  if (!/^\d+$/u.test(raw)) {
    throw new Error(`invalid keyframe frame selector: ${token}`);
  }
  const frame = Number(raw);
  if (!Number.isSafeInteger(frame) || frame < 0) {
    throw new Error(`invalid keyframe frame selector: ${token}`);
  }
  return { kind: 'frame', frame };
}

function parseTimeToken(token: string): KeyframeRequest {
  const raw = token.endsWith('s') || token.endsWith('S') ? token.slice(0, -1) : token;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u.test(raw)) {
    throw new Error(`invalid keyframe timestamp: ${token}`);
  }
  const tSec = Number(raw);
  if (!Number.isFinite(tSec) || tSec < 0) {
    throw new Error(`keyframe timestamp must be non-negative: ${token}`);
  }
  return { kind: 'time', tSec };
}

export function parseKeyframeSpecs(spec: string): KeyframeRequest[] {
  if (typeof spec !== 'string' || spec.trim() === '') {
    throw new Error('keyframe spec must not be empty');
  }
  return spec.split(',').map((item) => {
    const token = item.trim();
    if (token === '') {
      throw new Error('keyframe spec must not contain empty items');
    }
    const frameMatch = /^(?:frame:|f)(.*)$/iu.exec(token);
    return frameMatch ? parseFrameToken(frameMatch[1], token) : parseTimeToken(token);
  });
}

function maxDurationOf(probe: VideoProbe): number {
  return Number.isFinite(probe.durationSec) && probe.durationSec >= 0
    ? probe.durationSec
    : timeAt(probe.frames, probe.fps.value);
}

function resolveTargets(
  requests: readonly KeyframeRequest[],
  probe: VideoProbe,
): ResolvedTarget[] {
  const maxDurationSec = maxDurationOf(probe);
  return requests.map((req) => {
    if (req.kind === 'time') {
      if (!Number.isFinite(req.tSec) || req.tSec < 0 || req.tSec > maxDurationSec) {
        throw new Error(
          `keyframe timestamp ${req.tSec}s is out of range [0, ${maxDurationSec}]`,
        );
      }
      const frame = Math.min(
        probe.frames - 1,
        Math.max(0, Math.round(req.tSec * probe.fps.value)),
      );
      return { tSec: req.tSec, frame };
    }
    if (!Number.isInteger(req.frame) || req.frame < 0 || req.frame >= probe.frames) {
      throw new Error(
        `keyframe frame ${req.frame} is out of range [0, ${probe.frames - 1}]`,
      );
    }
    return { tSec: timeAt(req.frame, probe.fps.value), frame: req.frame };
  });
}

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

function buildSnapshotLookup(
  loaded: SourceSamples | null,
  probe: VideoProbe,
): (tSec: number, frame: number) => TelemetrySnapshot | null {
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

function outputDimensions(
  probe: VideoProbe,
  maxWidth: number | undefined,
): { width: number; height: number; scaleArgs: string[] } {
  const scaled = maxWidth !== undefined && probe.width > 0 && maxWidth < probe.width;
  const width = scaled ? maxWidth : probe.width;
  if (probe.width <= 0 || probe.height <= 0) {
    return {
      width,
      height: 0,
      scaleArgs: scaled ? ['-vf', `scale=${width}:-2`] : [],
    };
  }
  if (!scaled) {
    return { width, height: probe.height, scaleArgs: [] };
  }
  // YUV420 JPEG encoders require even heights; compute the exact even height so
  // the reported dimensions match what ffmpeg writes.
  const rawHeight = (probe.height * width) / probe.width;
  const height = probe.height === 1 ? 1 : Math.max(2, Math.round(rawHeight / 2) * 2);
  return {
    width,
    height,
    scaleArgs: ['-vf', `scale=${width}:${height}`],
  };
}

function allocateOutPath(
  outDir: string,
  stem: string,
  frame: number,
  tSec: number,
  usedPaths: Set<string>,
): string {
  const ms = Math.round(tSec * 1000);
  const baseName = `${stem}_f${frame}_${ms}ms`;
  let candidate = path.join(outDir, `${baseName}.jpg`);
  let suffix = 2;
  while (usedPaths.has(candidate)) {
    candidate = path.join(outDir, `${baseName}_${suffix}.jpg`);
    suffix++;
  }
  usedPaths.add(candidate);
  return candidate;
}

interface ExtractedFrameRaw {
  path: string;
  tSec: number;
  frame: number;
  sharpness?: FrameSharpness;
}

interface ExtractSingleFrameParams {
  tSec: number;
  frame: number;
  outPath: string;
  scaleArgs: readonly string[];
  sharpnessArgs: readonly string[];
  sharpness: boolean;
  tools: FfmpegToolPaths;
  callerSignal?: AbortSignal;
  workerSignal: AbortSignal;
}

function extractPoolSize(taskCount: number): number {
  return Math.min(taskCount, Math.max(1, Math.min(MAX_EXTRACT_CONCURRENCY, os.availableParallelism())));
}

async function extractSingleFrame(
  videoPath: string,
  params: ExtractSingleFrameParams,
): Promise<ExtractedFrameRaw> {
  let output: { stdout: string; stderr: string };
  try {
    // Fast input seeking: -ss before -i avoids decoding preceding GOPs.
    output = await runTool(
      params.tools.ffmpeg,
      [
        '-v', 'error',
        '-y',
        '-ss', params.tSec.toFixed(3),
        '-i', videoPath,
        '-frames:v', '1',
        ...params.scaleArgs,
        params.outPath,
        ...params.sharpnessArgs,
      ],
      { signal: params.workerSignal },
    );
  } catch (e) {
    if (params.callerSignal?.aborted || params.workerSignal.aborted) throw e;
    const missing = translateMissingToolError('ffmpeg', params.tools.ffmpeg, e);
    if (missing) throw missing;
    throw new Error(`ffmpeg failed while extracting keyframe at ${params.tSec.toFixed(3)}s`, {
      cause: e,
    });
  }
  const result: ExtractedFrameRaw = {
    path: params.outPath,
    tSec: params.tSec,
    frame: params.frame,
  };
  if (params.sharpness) {
    result.sharpness = scoreFrameSharpnessOutput(output.stdout, output.stderr, params.tSec);
  }
  return result;
}

function entryExists(targetPath: string): boolean {
  try {
    fs.lstatSync(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function extractKeyframes(
  videoPath: string,
  options: ExtractKeyframesOptions,
): Promise<ExtractedKeyframe[]> {
  if (options.at.length === 0) {
    throw new Error('at least one keyframe target is required');
  }
  if (
    options.maxWidth !== undefined &&
    (!Number.isInteger(options.maxWidth) || options.maxWidth < 1)
  ) {
    throw new Error('max-width must be a positive integer');
  }
  options.signal?.throwIfAborted();

  const probe = await probeVideo(options.tools, videoPath, undefined, options.signal);
  const targets = resolveTargets(options.at, probe);
  const { width, height, scaleArgs } = outputDimensions(probe, options.maxWidth);

  const outDir = options.outDir ?? path.dirname(videoPath);
  const stem = path.basename(videoPath, path.extname(videoPath));
  const usedPaths = new Set<string>();
  // Validate every output up front so a refused path leaves no partial set of frames behind.
  const planned = targets.map(({ tSec, frame }) => {
    const outPath = allocateOutPath(outDir, stem, frame, tSec, usedPaths);
    options.validateOutPath?.(outPath);
    return { tSec, frame, outPath, existedBefore: entryExists(outPath) };
  });
  fs.mkdirSync(outDir, { recursive: true });

  // Extra ffmpeg output on the same seek: the decoded frame is shared, so the
  // JPEG and the sharpness score come from one process and one decode.
  const sharpnessArgs = options.sharpness
    ? ['-frames:v', '1', '-vf', buildSharpnessFilterGraph(), '-f', 'null', '-']
    : [];

  const poolController = new AbortController();
  const workerSignal = options.signal
    ? AbortSignal.any([options.signal, poolController.signal])
    : poolController.signal;
  let hasError = false;
  let firstError: unknown = null;
  const recordError = (err: unknown): void => {
    if (!hasError) {
      hasError = true;
      firstError = err;
      poolController.abort();
    }
  };

  let loaded: SourceSamples | null = null;
  const telemetryTask = options.includeTelemetry === false
    ? Promise.resolve()
    : loadTelemetrySamples(
        options.tools,
        videoPath,
        probe.durationSec,
        probe.camMeta,
        workerSignal,
      ).then(
        (samples) => {
          loaded = samples;
        },
        (err: unknown) => {
          recordError(err);
        },
      );

  const rawResults = new Array<ExtractedFrameRaw>(planned.length);
  const attemptedPaths = new Set<string>();
  let nextIndex = 0;

  const worker = async (): Promise<void> => {
    while (!hasError && !workerSignal.aborted) {
      const index = nextIndex++;
      if (index >= planned.length) return;
      const { tSec, frame, outPath } = planned[index];
      attemptedPaths.add(outPath);
      try {
        rawResults[index] = await extractSingleFrame(videoPath, {
          tSec,
          frame,
          outPath,
          scaleArgs,
          sharpnessArgs,
          sharpness: Boolean(options.sharpness),
          tools: options.tools,
          callerSignal: options.signal,
          workerSignal,
        });
      } catch (e) {
        recordError(e);
        return;
      }
    }
  };

  const poolSize = extractPoolSize(planned.length);
  await Promise.all([
    telemetryTask,
    ...Array.from({ length: poolSize }, () => worker()),
  ]);

  if (hasError || options.signal?.aborted) {
    for (const { outPath, existedBefore } of planned) {
      if (!existedBefore && attemptedPaths.has(outPath)) {
        try {
          fs.rmSync(outPath, { force: true });
        } catch {
          // Best-effort cleanup of newly written frames on failure or cancellation.
        }
      }
    }
  }

  if (hasError) {
    if (options.signal?.aborted) {
      throw options.signal.reason ?? firstError;
    }
    throw firstError;
  }
  options.signal?.throwIfAborted();

  const snapshotAt = buildSnapshotLookup(loaded, probe);
  return rawResults.map(({ path: outPath, tSec, frame, sharpness }) => {
    const entry: ExtractedKeyframe = {
      path: outPath,
      tSec,
      frame,
      width,
      height,
      telemetry: snapshotAt(tSec, frame),
    };
    if (sharpness !== undefined) {
      entry.sharpness = sharpness;
    }
    return entry;
  });
}
