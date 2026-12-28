import path from 'node:path';
import type * as childProcessModule from 'node:child_process';
import type * as workerThreadsModule from 'node:worker_threads';

import { afterEach, beforeEach, vi } from 'vitest';

import type { RenderJobOptions } from 'drone-path-engine/render';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';
import { TILE_SOURCES } from 'drone-path-engine/tilesources';
import { cleanupTmpDirs, tmpDir } from './core.js';

const mocks = vi.hoisted(() => ({
  exitCode: 0,
  frameFailAt: 0,
  captures: 0,
  onCapture: null as ((n: number) => void) | null,
  evaluatedFrames: [] as number[],
  writtenFrames: [] as string[],
  terminatedWorkers: 0,
  spawnCmds: [] as string[],
  spawnArgs: [] as string[][],
  spawnOpts: [] as Array<childProcessModule.SpawnOptions | undefined>,
  spawnError: null as Error | null,
  killed: 0,
  killedWithStdinDestroyed: 0,
  closeDelayMs: 0,
}));

export { mocks };

vi.mock('node:child_process', async (importOriginal) => {
  const actual = await importOriginal<typeof childProcessModule>();
  const { EventEmitter } = await import('node:events');
  const { PassThrough } = await import('node:stream');
  return {
    ...actual,
    spawn: (cmd: string, args: string[], opts?: childProcessModule.SpawnOptions) => {
      mocks.spawnCmds.push(cmd);
      mocks.spawnArgs.push(args);
      mocks.spawnOpts.push(opts);
      const proc = new EventEmitter() as InstanceType<typeof EventEmitter> & {
        stdin: InstanceType<typeof PassThrough>;
        stderr: InstanceType<typeof PassThrough>;
        kill: () => void;
      };
      proc.stdin = new PassThrough();
      proc.stdin.on('data', (chunk: Buffer) => mocks.writtenFrames.push(chunk.toString()));
      proc.stderr = new PassThrough();
      let closed = false;
      const emitClose = (code: number | null): void => {
        if (closed) return;
        closed = true;
        proc.emit('close', code);
      };
      proc.kill = () => {
        mocks.killed++;
        if (proc.stdin.destroyed) mocks.killedWithStdinDestroyed++;
        if (mocks.closeDelayMs > 0) {
          setTimeout(() => emitClose(null), mocks.closeDelayMs);
        } else {
          queueMicrotask(() => emitClose(null));
        }
      };
      proc.stdin.on('finish', () => emitClose(mocks.exitCode));
      if (mocks.spawnError) {
        const err = mocks.spawnError;
        queueMicrotask(() => proc.emit('error', err));
      }
      return proc;
    },
  };
});

vi.mock('node:worker_threads', async (importOriginal) => {
  const actual = await importOriginal<typeof workerThreadsModule>();
  const { EventEmitter } = await import('node:events');
  return {
    ...actual,
    Worker: class extends EventEmitter {
      private pending: ReturnType<typeof setTimeout> | undefined;

      postMessage(frame: number) {
        mocks.evaluatedFrames.push(frame);
        this.pending = setTimeout(() => {
          mocks.captures++;
          mocks.onCapture?.(mocks.captures);
          if (mocks.captures === mocks.frameFailAt) {
            this.emit('error', new Error('frame render failed'));
            return;
          }
          this.emit('message', { bytes: new TextEncoder().encode(`frame-${frame}`).buffer });
        }, frame % 2 === 0 ? 3 : 0);
      }

      async terminate() {
        clearTimeout(this.pending);
        mocks.terminatedWorkers++;
        return 1;
      }
    },
  };
});

beforeEach(() => {
  mocks.exitCode = 0;
  mocks.frameFailAt = 0;
  mocks.captures = 0;
  mocks.onCapture = null;
  mocks.evaluatedFrames = [];
  mocks.writtenFrames = [];
  mocks.terminatedWorkers = 0;
  mocks.spawnCmds = [];
  mocks.spawnArgs = [];
  mocks.spawnOpts = [];
  mocks.spawnError = null;
  mocks.killed = 0;
  mocks.killedWithStdinDestroyed = 0;
  mocks.closeDelayMs = 0;
});

afterEach(cleanupTmpDirs);

export const TOOLS: FfmpegToolPaths = { ffmpeg: '/opt/ff/ffmpeg', ffprobe: '/opt/ff/ffprobe' };

export function renderOpts(
  { style = 'satellite', width = 320, height = 240, frames = 5, ...overrides }:
    Partial<RenderJobOptions & Pick<RenderJobOptions['sceneData'], 'style' | 'width' | 'height'>> = {},
): RenderJobOptions {
  return {
    sceneData: {
      style, width, height, view: 'follow', zoom: 1, trailColor: null,
      center: { lat: 1, lon: 1 }, tileSource: TILE_SOURCES[style], tileUrl: '',
      attribution: '', lat: Array(frames).fill(1), lon: Array(frames).fill(1),
      headingDeg: [], alt: [], speed: [], trailLat: [], trailLon: [], trailFrame: [],
      hud: { heading: false, alt: false, speed: false },
    },
    tileCache: tmpDir(),
    frames,
    fpsStr: '30',
    workers: 2,
    outPath: path.join(tmpDir(), 'out.mp4'),
    tools: TOOLS,
    capture: 'raw',
    codec: 'h264',
    quality: 'high',
    preset: 'veryfast',
    ...overrides,
  };
}
