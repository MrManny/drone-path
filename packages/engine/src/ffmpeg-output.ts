import fs from 'node:fs';

import { codedError } from 'drone-path-core/errors';
import { runTool } from 'drone-path-core/exec-tool';
import { ffprobeJson, firstVideoStream } from 'drone-path-core/ffmpeg';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';
import { parseRate } from 'drone-path-core/frametime';
import { renderCanceledError } from './render-cancellation.js';

interface OutputVerifyResult {
  frames: number;
  fps: string | null;
  ok: boolean;
}

const RATE_PROBE_MAX_BUFFER = 1 << 20;

export async function verifyOutput(
  tools: FfmpegToolPaths,
  outPath: string,
  frames: number,
  fpsValue: number,
): Promise<OutputVerifyResult> {
  const j = await ffprobeJson(tools, outPath, [
    '-select_streams', 'v:0',
    '-show_entries', 'stream=nb_frames,r_frame_rate',
    '-of', 'json',
  ]);
  const stream = firstVideoStream(j);
  const gotFrames = Number.parseInt(stream.nb_frames ?? '', 10);
  const rate = parseRate(stream.r_frame_rate ?? '0/0');
  const gotValue = rate ? (rate.den ? rate.num / rate.den : rate.num) : null;
  return {
    frames: gotFrames,
    fps: stream.r_frame_rate ?? null,
    ok:
      gotFrames === frames &&
      gotValue !== null &&
      Math.abs(gotValue - fpsValue) < 1e-6,
  };
}

async function probeRateFrames(
  ffprobe: string,
  file: string,
  signal?: AbortSignal,
): Promise<string> {
  if (signal?.aborted) throw renderCanceledError();
  const { stdout } = await runTool(
    ffprobe,
    [
      '-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=avg_frame_rate,nb_frames',
      '-of', 'csv=p=0', '--', file,
    ],
    { maxBuffer: RATE_PROBE_MAX_BUFFER, signal },
  );
  return stdout.trim();
}

const FFPROBE_UNAVAILABLE = 'FFPROBE_UNAVAILABLE';

function processErrorCode(err: unknown): unknown {
  return (err as { code?: unknown } | null)?.code;
}

// ffprobe ran but rejected the file (non-zero exit), as opposed to failing to start.
function isFileRejected(err: unknown): boolean {
  return typeof processErrorCode(err) === 'number';
}

// Spawn errors (string codes) and signal kills (null code) mean no clip can be probed.
function isProbeProcessFailure(err: unknown): boolean {
  const code = processErrorCode(err);
  return code === null || (typeof code === 'string' && code !== 'ABORT_ERR');
}

function probeFailure(message: string, err: unknown): Error {
  return isProbeProcessFailure(err)
    ? codedError(message, { code: FFPROBE_UNAVAILABLE, cause: err })
    : new Error(message, { cause: err });
}

// True for `outputMatchesSource` failures where ffprobe itself could not run.
export function isProbeUnavailable(err: unknown): boolean {
  return processErrorCode(err) === FFPROBE_UNAVAILABLE;
}

async function probeOutputRateFrames(
  ffprobe: string,
  out: string,
  signal?: AbortSignal,
): Promise<string | null> {
  try {
    return await probeRateFrames(ffprobe, out, signal);
  } catch (err) {
    if (signal?.aborted) throw renderCanceledError(err);
    // A truncated or corrupt output from an interrupted render still means "render it again".
    if (isFileRejected(err)) return null;
    throw probeFailure(`cannot probe existing output ${out}`, err);
  }
}

export async function outputMatchesSource(
  tools: FfmpegToolPaths,
  src: string,
  out: string,
  signal?: AbortSignal,
): Promise<boolean> {
  if (signal?.aborted) throw renderCanceledError();
  if (!fs.existsSync(out)) return false;
  let srcProbe: string;
  try {
    srcProbe = await probeRateFrames(tools.ffprobe, src, signal);
  } catch (err) {
    if (signal?.aborted) throw renderCanceledError(err);
    throw probeFailure(`cannot probe source ${src}`, err);
  }
  const outProbe = await probeOutputRateFrames(tools.ffprobe, out, signal);
  if (outProbe === null) return false;
  const [srcRate, srcFrames] = srcProbe.split(',');
  const [outRate, outFrames] = outProbe.split(',');
  return Number(outFrames) > 0 && srcRate === outRate && srcFrames === outFrames;
}
