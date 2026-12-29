import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { runTool } from './exec-tool.js';
import { probeVideo, translateMissingToolError } from './ffmpeg.js';
import type { VideoProbe } from './ffmpeg.js';
import type { FfmpegToolPaths } from './ffmpeg-tools.js';
import { timeAt } from './frametime.js';
import { roundTo } from './rounding.js';
import { buildSharpnessFilterGraph, scoreFrameSharpnessOutput } from './sharpness.js';
import type { FrameSharpness } from './sharpness.js';
import { loadTelemetrySnapshotLookup } from './telemetry-snapshot.js';
import type { SnapshotLookup, TelemetrySnapshot } from './telemetry-snapshot.js';

export type { TelemetrySnapshot } from './telemetry-snapshot.js';

export type KeyframeRequest =
  | { kind: 'time'; tSec: number }
  | { kind: 'frame'; frame: number };

export interface KeyframeRange {
  startSec: number;
  endSec: number;
  stepSec: number;
}

export const MAX_KEYFRAME_RANGE_FRAMES = 1000;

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
  at?: readonly KeyframeRequest[];
  range?: KeyframeRange;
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
// Steps under about one DJI GOP make per-frame seeks re-decode the same GOP prefix.
const DENSE_RANGE_MAX_STEP_SEC = 1;
// Bounds the ffmpeg outputs (and argv length) of one shared decode pass.
const MAX_FRAMES_PER_DECODE_PASS = 16;
const KEYFRAME_TAG_KEY = 'drone_path_keyframe';
const RANGE_TIME_DECIMALS = 9;
const RANGE_EPSILON = 1e-9;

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

function parseTimeNumber(token: string, errorLabel: string, nonNegativeLabel: string): number {
  const raw = token.endsWith('s') || token.endsWith('S') ? token.slice(0, -1) : token;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u.test(raw)) {
    throw new Error(`invalid ${errorLabel}: ${token}`);
  }
  const tSec = Number(raw);
  if (!Number.isFinite(tSec) || tSec < 0) {
    throw new Error(`${nonNegativeLabel} must be non-negative: ${token}`);
  }
  return tSec;
}

function parseTimeToken(token: string): KeyframeRequest {
  return {
    kind: 'time',
    tSec: parseTimeNumber(token, 'keyframe timestamp', 'keyframe timestamp'),
  };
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

/** Parses a `<start>-<end>@<stepSec>` range specification into numeric seconds. */
export function parseKeyframeRange(spec: string): KeyframeRange {
  if (typeof spec !== 'string' || spec.trim() === '') {
    throw new Error('keyframe range must not be empty');
  }
  const atParts = spec.split('@');
  if (atParts.length !== 2) {
    throw new Error(`invalid keyframe range: ${spec}`);
  }
  const [boundsRaw, stepRaw] = atParts;
  const boundsMatch = /^([+-]?[^-\s]+)\s*-\s*([+-]?[^-\s]+)$/u.exec(boundsRaw.trim());
  if (!boundsMatch) {
    throw new Error(`invalid keyframe range: ${spec}`);
  }
  const startSec = parseTimeNumber(
    boundsMatch[1],
    'keyframe range start',
    'keyframe range start',
  );
  const endSec = parseTimeNumber(
    boundsMatch[2],
    'keyframe range end',
    'keyframe range end',
  );
  const stepToken = stepRaw.trim();
  const stepSec = parseTimeNumber(stepToken, 'keyframe range step', 'keyframe range step');
  if (stepSec <= 0) {
    throw new Error(`keyframe range step must be positive: ${stepToken}`);
  }
  if (endSec < startSec) {
    throw new Error(
      `keyframe range end (${endSec}s) must be at or after start (${startSec}s)`,
    );
  }
  return { startSec, endSec, stepSec };
}

/** Expands `[startSec, endSec]` at `stepSec` intervals using an integer step index. */
export function expandKeyframeRange(range: KeyframeRange): KeyframeRequest[] {
  const { startSec, endSec, stepSec } = range;
  if (!Number.isFinite(startSec) || startSec < 0) {
    throw new Error(`keyframe range start must be non-negative: ${startSec}`);
  }
  if (!Number.isFinite(endSec) || endSec < 0) {
    throw new Error(`keyframe range end must be non-negative: ${endSec}`);
  }
  if (endSec < startSec) {
    throw new Error(
      `keyframe range end (${endSec}s) must be at or after start (${startSec}s)`,
    );
  }
  if (!Number.isFinite(stepSec) || stepSec <= 0) {
    throw new Error(`keyframe range step must be positive: ${stepSec}`);
  }

  const approxSteps = (endSec - startSec) / stepSec;
  if (!Number.isFinite(approxSteps) || approxSteps + 1 > MAX_KEYFRAME_RANGE_FRAMES + RANGE_EPSILON) {
    throw new Error(
      `keyframe range produces too many frames (maximum ${MAX_KEYFRAME_RANGE_FRAMES})`,
    );
  }

  const requests: KeyframeRequest[] = [];
  const limit = endSec + RANGE_EPSILON * Math.max(1, endSec, stepSec);
  for (let i = 0; ; i++) {
    const raw = startSec + i * stepSec;
    if (raw > limit) break;
    if (requests.length >= MAX_KEYFRAME_RANGE_FRAMES) {
      throw new Error(
        `keyframe range produces too many frames (maximum ${MAX_KEYFRAME_RANGE_FRAMES})`,
      );
    }
    const clamped = Math.min(raw, endSec);
    const tSec = clamped * 10 ** RANGE_TIME_DECIMALS <= Number.MAX_SAFE_INTEGER
      ? roundTo(clamped, RANGE_TIME_DECIMALS)
      : clamped;
    requests.push({ kind: 'time', tSec });
  }
  return requests;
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

function outputDimensions(
  probe: VideoProbe,
  maxWidth: number | undefined,
): { width: number; height: number; scaleFilter: string | null } {
  const scaled = maxWidth !== undefined && probe.width > 0 && maxWidth < probe.width;
  const width = scaled ? maxWidth : probe.width;
  if (probe.width <= 0 || probe.height <= 0) {
    return {
      width,
      height: 0,
      scaleFilter: scaled ? `scale=${width}:-2` : null,
    };
  }
  if (!scaled) {
    return { width, height: probe.height, scaleFilter: null };
  }
  // YUV420 JPEG encoders require even heights; compute the exact even height so
  // the reported dimensions match what ffmpeg writes.
  const rawHeight = (probe.height * width) / probe.width;
  const height = probe.height === 1 ? 1 : Math.max(2, Math.round(rawHeight / 2) * 2);
  return { width, height, scaleFilter: `scale=${width}:${height}` };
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
  scaleFilter: string | null;
  sharpnessArgs: readonly string[];
  sharpness: boolean;
  tools: FfmpegToolPaths;
  callerSignal?: AbortSignal;
  workerSignal: AbortSignal;
}

function extractPoolSize(taskCount: number): number {
  return Math.min(taskCount, Math.max(1, Math.min(MAX_EXTRACT_CONCURRENCY, os.availableParallelism())));
}

interface PlannedFrame {
  tSec: number;
  frame: number;
  outPath: string;
}

interface ExtractFramePassParams {
  frames: readonly PlannedFrame[];
  scaleFilter: string | null;
  sharpness: boolean;
  tools: FfmpegToolPaths;
  callerSignal?: AbortSignal;
  workerSignal: AbortSignal;
}

/**
 * Groups planned indices into per-process tasks: dense ranges share decode passes
 * split evenly across the worker pool; sparse ranges and `at` lists seek per frame.
 */
function planExtractTasks(count: number, range: KeyframeRange | undefined): number[][] {
  const perTask = range !== undefined && range.stepSec < DENSE_RANGE_MAX_STEP_SEC
    ? Math.min(MAX_FRAMES_PER_DECODE_PASS, Math.ceil(count / extractPoolSize(count)))
    : 1;
  const tasks: number[][] = [];
  for (let start = 0; start < count; start += perTask) {
    tasks.push(Array.from({ length: Math.min(perTask, count - start) }, (_, i) => start + i));
  }
  return tasks;
}

/**
 * Builds one ffmpeg invocation that decodes from the earliest target once and
 * gives every target its own branch, trimmed to the first frame at or after its
 * timestamp exactly like a per-frame `-ss` seek, with its own encoder and output.
 */
function buildFramePassArgs(
  videoPath: string,
  frames: readonly PlannedFrame[],
  scaleFilter: string | null,
  sharpnessFilter: string | null,
): string[] {
  const seekSec = Math.min(...frames.map((f) => f.tSec));
  const chains: string[] = [
    // `-vf` graphs default to bicubic scaling, but older ffmpeg uses bilinear in complex graphs.
    'sws_flags=bicubic',
    `[0:v]split=${frames.length}${frames.map((_, k) => `[r${k}]`).join('')}`,
  ];
  const outputArgs: string[] = [];
  frames.forEach(({ tSec, outPath }, k) => {
    const start = tSec.toFixed(3);
    // Rebase to the per-seek timestamp: the JPEG encoder's rate control depends on it.
    const pick = `[r${k}]trim=start=${start},trim=end_frame=1,setpts=PTS-round(${start}/TB)`;
    const scale = scaleFilter === null ? '' : `,${scaleFilter}`;
    if (sharpnessFilter === null) {
      chains.push(`${pick}${scale}[j${k}]`);
    } else {
      chains.push(
        `${pick},split=2[p${k}][q${k}]`,
        `[p${k}]null${scale}[j${k}]`,
        `[q${k}]metadata=mode=add:key=${KEYFRAME_TAG_KEY}:value=${k},${sharpnessFilter}[s${k}]`,
      );
    }
    outputArgs.push('-map', `[j${k}]`, '-frames:v', '1', outPath);
    if (sharpnessFilter !== null) {
      outputArgs.push('-map', `[s${k}]`, '-frames:v', '1', '-f', 'null', '-');
    }
  });
  return [
    '-v', 'error',
    '-y',
    '-copyts', '-start_at_zero',
    '-ss', seekSec.toFixed(3),
    '-i', videoPath,
    '-filter_complex', chains.join(';'),
    ...outputArgs,
  ];
}

/** Splits tagged `metadata=mode=print` output into one text block per pass branch. */
function splitTaggedFrameMetadata(output: string, count: number): string[] {
  const blocks = new Array<string>(count).fill('');
  const tagPattern = new RegExp(`^${KEYFRAME_TAG_KEY}=(\\d+)$`, 'mu');
  for (const block of output.split(/^(?=frame:\d+\s+pts:)/mu)) {
    const tag = tagPattern.exec(block);
    const index = tag ? Number(tag[1]) : -1;
    if (index >= 0 && index < count) blocks[index] += block;
  }
  return blocks;
}

/** Returns null when ffmpeg fails, so callers can retry per frame and pinpoint the failing target. */
async function extractFramePass(
  videoPath: string,
  params: ExtractFramePassParams,
): Promise<ExtractedFrameRaw[] | null> {
  const { frames } = params;
  const sharpnessFilter = params.sharpness ? buildSharpnessFilterGraph() : null;
  let output: { stdout: string; stderr: string };
  try {
    output = await runTool(
      params.tools.ffmpeg,
      buildFramePassArgs(videoPath, frames, params.scaleFilter, sharpnessFilter),
      { signal: params.workerSignal },
    );
  } catch (e) {
    if (params.callerSignal?.aborted || params.workerSignal.aborted) throw e;
    const missing = translateMissingToolError('ffmpeg', params.tools.ffmpeg, e);
    if (missing) throw missing;
    return null;
  }
  const stdoutBlocks = params.sharpness ? splitTaggedFrameMetadata(output.stdout, frames.length) : [];
  const stderrBlocks = params.sharpness ? splitTaggedFrameMetadata(output.stderr, frames.length) : [];
  return frames.map(({ tSec, frame, outPath }, k) => {
    const result: ExtractedFrameRaw = { path: outPath, tSec, frame };
    if (params.sharpness) {
      result.sharpness = scoreFrameSharpnessOutput(stdoutBlocks[k], stderrBlocks[k], tSec);
    }
    return result;
  });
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
        ...(params.scaleFilter === null ? [] : ['-vf', params.scaleFilter]),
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
  if (options.at !== undefined && options.range !== undefined) {
    throw new Error('specify either at or range, not both');
  }
  const requests = options.range !== undefined
    ? expandKeyframeRange(options.range)
    : options.at;
  if (!requests || requests.length === 0) {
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
  if (options.range !== undefined) {
    const maxDurationSec = maxDurationOf(probe);
    if (options.range.endSec > maxDurationSec) {
      throw new Error(
        `keyframe range end ${options.range.endSec}s is out of range [0, ${maxDurationSec}]`,
      );
    }
  }
  const targets = resolveTargets(requests, probe);
  const { width, height, scaleFilter } = outputDimensions(probe, options.maxWidth);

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

  let snapshotAt: SnapshotLookup = () => null;
  const telemetryTask = options.includeTelemetry === false
    ? Promise.resolve()
    : loadTelemetrySnapshotLookup(options.tools, videoPath, probe, workerSignal).then(
        (lookup) => {
          snapshotAt = lookup;
        },
        (err: unknown) => {
          recordError(err);
        },
      );

  const rawResults = new Array<ExtractedFrameRaw>(planned.length);
  const attemptedPaths = new Set<string>();

  const tasks = planExtractTasks(planned.length, options.range);
  let nextTask = 0;

  const runTask = async (indices: readonly number[]): Promise<void> => {
    const frames = indices.map((index) => planned[index]);
    for (const { outPath } of frames) attemptedPaths.add(outPath);
    const shared = frames.length > 1
      ? await extractFramePass(videoPath, {
        frames,
        scaleFilter,
        sharpness: Boolean(options.sharpness),
        tools: options.tools,
        callerSignal: options.signal,
        workerSignal,
      })
      : null;
    for (const [k, index] of indices.entries()) {
      if (shared !== null) {
        rawResults[index] = shared[k];
        continue;
      }
      if (workerSignal.aborted) return;
      const { tSec, frame, outPath } = frames[k];
      rawResults[index] = await extractSingleFrame(videoPath, {
        tSec,
        frame,
        outPath,
        scaleFilter,
        sharpnessArgs,
        sharpness: Boolean(options.sharpness),
        tools: options.tools,
        callerSignal: options.signal,
        workerSignal,
      });
    }
  };

  const worker = async (): Promise<void> => {
    while (!hasError && !workerSignal.aborted) {
      const task = tasks[nextTask++];
      if (task === undefined) return;
      try {
        await runTask(task);
      } catch (e) {
        recordError(e);
        return;
      }
    }
  };

  const poolSize = extractPoolSize(tasks.length);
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
