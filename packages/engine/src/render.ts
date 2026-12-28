import { spawn } from 'node:child_process';
import { once } from 'node:events';
import type { Writable } from 'node:stream';
import { Worker } from 'node:worker_threads';

import { ERR_RENDER_CANCELED } from 'drone-path-core/errors';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';
import type { CaptureFormat, Codec, EncodeSettings, Quality, MapStyle, RenderConfig } from './config.js';
import type { LogFn } from './logging.js';
import { renderCanceledError } from './render-cancellation.js';
import type { FrameMessage, RenderWorkerData } from './render-worker.js';
import type { SceneData } from './renderer/scene.js';

interface Encoder {
  stdin: Writable;
  stopped: Promise<string>;
  closed: Promise<number | null>;
  stderrText(): string;
  spawnError(): Error | null;
  kill(): void;
}

// x265's CRF scale sits ~5 points above x264's for the same perceived quality.
const CRF: Record<Codec, Record<Quality, number>> = {
  h264: { 'near-lossless': 16, high: 18, medium: 21, low: 26 },
  h265: { 'near-lossless': 20, high: 22, medium: 25, low: 30 },
};

function ffmpegFilterForStyle(style: MapStyle): string | null {
  return style === 'satellite' ? 'eq=saturation=1.06:contrast=1.03' : null;
}

function spawnEncoder(
  ffmpeg: string,
  style: MapStyle,
  { width, height }: Pick<SceneData, 'width' | 'height'>,
  fpsStr: string,
  capture: CaptureFormat,
  encode: EncodeSettings,
  outPath: string,
): Encoder {
  // h265 gets hvc1: the ffmpeg-default hev1 tag is refused by QuickTime and some NLEs.
  const codecArgs =
    encode.codec === 'h265' ? ['-c:v', 'libx265', '-tag:v', 'hvc1'] : ['-c:v', 'libx264'];
  const vf = ffmpegFilterForStyle(style);
  const filterArgs = vf ? ['-vf', vf] : [];
  const inputArgs = capture === 'png'
    ? ['-f', 'image2pipe', '-c:v', 'png']
    : ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`];
  const ffmpegProcess = spawn(ffmpeg, [
    '-hide_banner', '-loglevel', 'error', '-y',
    ...inputArgs, '-framerate', fpsStr, '-i', '-',
    ...filterArgs,
    ...codecArgs,
    '-preset', encode.preset,
    '-crf', String(CRF[encode.codec][encode.quality]),
    '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-r', fpsStr,
    '-movflags', '+faststart+write_colr', outPath,
  ], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });

  let stderr = '';
  ffmpegProcess.stderr?.on('data', (d: Buffer) => {
    stderr += d.toString();
  });

  // Handle errors from both the FFmpeg process (ENOENT on spawn) and stdin
  // (EPIPE on early exit) so callers waiting on the encoder can stop.
  let procError: Error | null = null;
  const closed = new Promise<number | null>((resolve) => {
    ffmpegProcess.once('close', (code) => resolve(code));
    ffmpegProcess.once('error', (e: Error) => {
      procError = e;
      resolve(null);
    });
  });
  ffmpegProcess.on('error', () => {});
  const stopped = new Promise<string>((resolve) => {
    ffmpegProcess.stdin.on('error', (e: Error) => resolve(`ffmpeg stdin error: ${e.message}`));
    void closed.then((code) =>
      resolve(
        procError
          ? `ffmpeg process error: ${procError.message}`
          : `ffmpeg exited with code ${code}`,
      ),
    );
  });

  return {
    stdin: ffmpegProcess.stdin,
    stopped,
    closed,
    stderrText: () => stderr,
    spawnError: () => procError,
    kill: () => {
      ffmpegProcess.stdin.destroy();
      ffmpegProcess.kill();
    },
  };
}

export class OrderedFrameStream {
  private readonly pending = new Map<number, Buffer>();
  private nextIndex = 0;
  private flushing: Promise<void> | null = null;
  private waiters: Array<{ resolve: () => void; reject: (err: unknown) => void }> = [];
  private abortedError: unknown = null;
  private abortReject: ((err: unknown) => void) | null = null;
  private readonly abortPromise: Promise<never>;

  constructor(
    private readonly encoder: Pick<Encoder, 'stdin' | 'stopped' | 'stderrText'>,
    private readonly maxPending: number = 1,
  ) {
    this.abortPromise = new Promise<never>((_resolve, reject) => {
      this.abortReject = reject;
    });
    this.abortPromise.catch(() => {});
  }

  async submit(index: number, frame: Buffer): Promise<void> {
    if (this.abortedError !== null) throw this.abortedError;
    this.pending.set(index, frame);
    if (this.flushing) {
      await this.flushing;
    } else if (this.pending.has(this.nextIndex)) {
      await this.flushReady();
    }
    if (this.abortedError !== null) throw this.abortedError;
    while (this.pending.size >= this.maxPending || this.flushing !== null) {
      if (this.pending.has(this.nextIndex) && this.flushing === null) {
        await this.flushReady();
      } else if (this.flushing !== null) {
        await this.flushing;
      } else {
        await this.waitForSpace();
      }
      if (this.abortedError !== null) throw this.abortedError;
    }
  }

  flushReady(): Promise<void> {
    if (this.flushing) return this.flushing;
    if (this.abortedError !== null) return Promise.reject(this.abortedError);
    const run = this.drainReady().finally(() => {
      if (this.flushing === run) this.flushing = null;
      this.wakeWaiters();
    });
    this.flushing = run;
    return run;
  }

  abort(err: unknown): void {
    if (this.abortedError !== null) return;
    this.abortedError = err;
    this.pending.clear();
    this.abortReject?.(err);
    this.rejectWaiters(err);
  }

  end(): void {
    this.encoder.stdin.end();
  }

  private async drainReady(): Promise<void> {
    try {
      while (this.pending.has(this.nextIndex)) {
        if (this.abortedError !== null) throw this.abortedError;
        const frame = this.pending.get(this.nextIndex) as Buffer;
        this.pending.delete(this.nextIndex);
        if (!this.encoder.stdin.write(frame)) {
          const raceAc = new AbortController();
          try {
            const woke = await Promise.race([
              once(this.encoder.stdin, 'drain', { signal: raceAc.signal }).then(
                () => 'drain' as const,
              ),
              this.encoder.stopped,
              this.abortPromise,
            ]);
            if (woke !== 'drain') {
              const stderr = this.encoder.stderrText().trim();
              throw new Error(`${woke}${stderr ? `: ${stderr}` : ''}`);
            }
          } finally {
            raceAc.abort();
          }
        }
        this.nextIndex++;
      }
    } catch (e) {
      if (this.abortedError === null) {
        this.abortedError = e;
        this.pending.clear();
        this.rejectWaiters(e);
      }
      throw e;
    }
  }

  private waitForSpace(): Promise<void> {
    if (this.abortedError !== null) return Promise.reject(this.abortedError);
    return new Promise<void>((resolve, reject) => {
      this.waiters.push({ resolve, reject });
    });
  }

  private wakeWaiters(): void {
    if (this.abortedError !== null || this.flushing !== null || this.pending.size >= this.maxPending) {
      return;
    }
    const queued = this.waiters;
    this.waiters = [];
    for (const w of queued) w.resolve();
  }

  private rejectWaiters(err: unknown): void {
    const queued = this.waiters;
    this.waiters = [];
    for (const w of queued) w.reject(err);
  }
}

export interface CaptureProgress {
  done: number;
  total: number;
}

export interface RenderJobOptions
  extends Pick<
    RenderConfig,
    | 'tileCache'
    | 'workers'
    | 'capture'
    | 'codec'
    | 'quality'
    | 'preset'
  > {
  sceneData: SceneData;
  frames: number;
  fpsStr: string;
  outPath: string;
  log?: LogFn;
  browserPath?: string | null;
  tools: FfmpegToolPaths;
  signal?: AbortSignal;
  onCapture?: (progress: CaptureProgress) => void;
}

interface RenderProfile {
  evalMs: number;
  captureMs: number;
  emitMs: number;
}

async function finishEncode(
  encoder: Encoder,
  stream: OrderedFrameStream,
): Promise<void> {
  await stream.flushReady();
  stream.end();
  const code = await encoder.closed;
  const procError = encoder.spawnError();
  if (procError) {
    throw new Error(`ffmpeg process error: ${procError.message}`, { cause: procError });
  }
  if (code !== 0) {
    throw new Error(`ffmpeg exited with code ${code}: ${encoder.stderrText().trim()}`);
  }
}

async function captureFrame(worker: Worker, index: number, signal: AbortSignal): Promise<Buffer> {
  const response = once(worker, 'message', { signal });
  worker.postMessage(index);
  const [frame] = await response as [FrameMessage];
  return Buffer.from(frame.bytes);
}

async function runWorkers(
  opts: RenderJobOptions,
  stream: OrderedFrameStream,
  workerCount: number,
  timing: RenderProfile,
  stopped: Promise<never>,
): Promise<void> {
  const { sceneData, tileCache, capture, frames, log, onCapture } = opts;
  const data: RenderWorkerData = { sceneData, tileCache, capture };
  const workers: Worker[] = [];
  const stopRequests = new AbortController();
  let cursor = 0;
  let done = 0;
  let stopping = false;

  async function renderFrames(worker: Worker): Promise<void> {
    while (!stopping) {
      const index = cursor++;
      if (index >= frames) return;
      const start = performance.now();
      const frame = await captureFrame(worker, index, stopRequests.signal);
      timing.captureMs += performance.now() - start;

      const emitStart = performance.now();
      await stream.submit(index, frame);
      timing.emitMs += performance.now() - emitStart;
      done++;
      if (done % 100 === 0 || done === frames) {
        log?.(`frames: ${done}/${frames} captured`);
        onCapture?.({ done, total: frames });
      }
    }
  }

  try {
    for (let i = 0; i < workerCount; i++) {
      workers.push(new Worker(new URL('./render-worker.js', import.meta.url), { workerData: data }));
    }
    const jobs = workers.map((worker) => {
      const failed = new Promise<never>((_resolve, reject) => {
        worker.once('error', reject);
        worker.once('exit', (code) => reject(new Error(`render worker exited with code ${code}`)));
      });
      return Promise.race([renderFrames(worker), failed, stopped]);
    });
    await Promise.all(jobs);
  } catch (error) {
    stream.abort(error);
    throw error;
  } finally {
    stopping = true;
    stopRequests.abort();
    await Promise.all(workers.map((worker) => worker.terminate()));
  }
}

export async function renderVideo(opts: RenderJobOptions): Promise<{ profile: RenderProfile }> {
  const {
    sceneData, frames, fpsStr, workers, outPath, log = () => {}, browserPath,
    tools, capture = 'raw', codec = 'h264', quality = 'high', preset = 'medium', signal,
  } = opts;
  if (signal?.aborted) throw renderCanceledError();
  if (!Number.isInteger(frames) || frames < 1 || frames !== sceneData.lat.length) {
    throw new Error('render requires a positive frame count matching the scene');
  }
  if (browserPath !== null && browserPath !== undefined) {
    log('warning: --browser is deprecated and ignored');
  }

  const workerCount = Math.max(1, Math.min(workers, frames));
  const timing: RenderProfile = { evalMs: 0, captureMs: 0, emitMs: 0 };
  const encoder = spawnEncoder(
    tools.ffmpeg, sceneData.style, sceneData, fpsStr, capture, { codec, quality, preset }, outPath,
  );
  const stream = new OrderedFrameStream(encoder, workerCount);
  const stopped = encoder.stopped.then((message): never => {
    const stderr = encoder.stderrText().trim();
    throw new Error(`${message}${stderr ? `: ${stderr}` : ''}`, { cause: encoder.spawnError() ?? undefined });
  });
  void stopped.catch(() => {});
  const abortEncode = (): void => {
    stream.abort(renderCanceledError());
    encoder.kill();
  };
  signal?.addEventListener('abort', abortEncode, { once: true });
  try {
    await runWorkers({ ...opts, capture }, stream, workerCount, timing, stopped);
    if (signal?.aborted) throw renderCanceledError();
    await finishEncode(encoder, stream);
    if (signal?.aborted) throw renderCanceledError();
  } catch (error) {
    if (!signal?.aborted) encoder.kill();
    await encoder.closed;
    if (signal?.aborted && !(error instanceof Error && error.message === ERR_RENDER_CANCELED)) {
      throw renderCanceledError(error);
    }
    throw error;
  } finally {
    signal?.removeEventListener('abort', abortEncode);
  }

  log(`encoded: ${outPath}`);
  const profile = { ...timing, captureMs: Math.round(timing.captureMs), emitMs: Math.round(timing.emitMs) };
  log(`profile: capture=${(profile.captureMs / 1000).toFixed(1)}s ` +
    `encode-backpressure=${(profile.emitMs / 1000).toFixed(1)}s (summed over ${workerCount} workers)`);
  return { profile };
}
