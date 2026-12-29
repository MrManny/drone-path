import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanupTmpDirs, probeFixture, tmpDir } from '../../../test/fixtures/core.js';
import * as execTool from '../src/exec-tool.js';
import * as ffmpeg from '../src/ffmpeg.js';
import type { FfmpegToolPaths } from '../src/ffmpeg-tools.js';
import {
  MAX_KEYFRAME_RANGE_FRAMES,
  expandKeyframeRange,
  extractKeyframes,
  parseKeyframeRange,
  parseKeyframeSpecs,
} from '../src/keyframes.js';
import { buildSharpnessFilterGraph } from '../src/sharpness.js';
import * as telemetry from '../src/telemetry.js';
import type { SourceSamples } from '../src/telemetry.js';

vi.mock('../src/exec-tool.js', { spy: true });
vi.mock('../src/ffmpeg.js', { spy: true });
vi.mock('../src/telemetry.js', { spy: true });

const tools: FfmpegToolPaths = { ffmpeg: '/opt/ff/ffmpeg', ffprobe: '/opt/ff/ffprobe' };

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanupTmpDirs();
});

describe('parseKeyframeSpecs', () => {
  it.for([
    ['0', [{ kind: 'time', tSec: 0 }]],
    ['2.5', [{ kind: 'time', tSec: 2.5 }]],
    ['12.5s', [{ kind: 'time', tSec: 12.5 }]],
    ['1.5S,f90,frame:120,FRAME:0', [
      { kind: 'time', tSec: 1.5 },
      { kind: 'frame', frame: 90 },
      { kind: 'frame', frame: 120 },
      { kind: 'frame', frame: 0 },
    ]],
    [' 2s , F42 ', [
      { kind: 'time', tSec: 2 },
      { kind: 'frame', frame: 42 },
    ]],
  ] as const)('parses valid keyframe spec %s', ([spec, expected]) => {
    expect(parseKeyframeSpecs(spec)).toEqual(expected);
  });

  it.for([
    '',
    '   ',
    '1,,2',
    ',1',
    '1,',
    '-1',
    '-0.5s',
    'NaN',
    'Infinity',
    'f-1',
    'f1.5',
    'frame:',
    'f',
    'foo',
    '12ms',
  ])('rejects invalid keyframe spec %j with a lowercase Error', (spec) => {
    expect(() => parseKeyframeSpecs(spec)).toThrow();
    try {
      parseKeyframeSpecs(spec);
    } catch (err) {
      expect(err).toBeInstanceOf(Error);
      const msg = (err as Error).message;
      expect(msg).toMatch(/^[a-z]/u);
    }
  });
});

describe('parseKeyframeRange', () => {
  it.for([
    ['0-10@1', { startSec: 0, endSec: 10, stepSec: 1 }],
    ['2.5s-12.5S@0.5s', { startSec: 2.5, endSec: 12.5, stepSec: 0.5 }],
    [' 1.5 - 4.5 @ 0.5 ', { startSec: 1.5, endSec: 4.5, stepSec: 0.5 }],
    ['5-5@1', { startSec: 5, endSec: 5, stepSec: 1 }],
    ['.5-1.5@.25', { startSec: 0.5, endSec: 1.5, stepSec: 0.25 }],
  ] as const)('parses valid keyframe range %s', ([spec, expected]) => {
    expect(parseKeyframeRange(spec)).toEqual(expected);
  });

  it.for([
    '',
    '   ',
    '0-10',
    '0-10@1@2',
    '0-10@',
    '@1',
    '10@1',
    '1-2-3@1',
    '1 2-5@1',
    '-1-5@1',
    '1--5@1',
    '0-10@0',
    '0-10@-1',
    '0-10@NaN',
    '0-10@Infinity',
    '10-5@1',
    '0-10@12ms',
  ])('rejects invalid keyframe range %j with a lowercase Error', (spec) => {
    expect(() => parseKeyframeRange(spec)).toThrow();
    try {
      parseKeyframeRange(spec);
    } catch (err) {
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toMatch(/^[a-z]/u);
    }
  });
});

describe('expandKeyframeRange', () => {
  it.for([
    [
      { startSec: 0, endSec: 1, stepSec: 0.2 },
      [0, 0.2, 0.4, 0.6, 0.8, 1],
    ],
    [
      { startSec: 0.1, endSec: 0.7, stepSec: 0.2 },
      [0.1, 0.3, 0.5, 0.7],
    ],
    [
      { startSec: 0, endSec: 0.6, stepSec: 0.2 },
      [0, 0.2, 0.4, 0.6],
    ],
    [
      { startSec: 0, endSec: 0.3, stepSec: 0.1 },
      [0, 0.1, 0.2, 0.3],
    ],
    [
      { startSec: 0, endSec: 0.59, stepSec: 0.2 },
      [0, 0.2, 0.4],
    ],
    [
      { startSec: 5, endSec: 5, stepSec: 1 },
      [5],
    ],
  ] as const)('expands %j cleanly without IEEE-754 drift', ([range, expectedTimes]) => {
    expect(expandKeyframeRange(range)).toEqual(
      expectedTimes.map((tSec) => ({ kind: 'time', tSec })),
    );
  });

  it('rejects huge frame counts and invalid range bounds', () => {
    expect(() =>
      expandKeyframeRange({ startSec: 0, endSec: MAX_KEYFRAME_RANGE_FRAMES, stepSec: 1 }),
    ).toThrow(/too many frames/);
    expect(() =>
      expandKeyframeRange({ startSec: 0, endSec: 10, stepSec: 0.0001 }),
    ).toThrow(/too many frames/);
    expect(() =>
      expandKeyframeRange({ startSec: -1, endSec: 5, stepSec: 1 }),
    ).toThrow(/non-negative/);
    expect(() =>
      expandKeyframeRange({ startSec: 5, endSec: 2, stepSec: 1 }),
    ).toThrow(/at or after start/);
    expect(() =>
      expandKeyframeRange({ startSec: 0, endSec: 5, stepSec: 0 }),
    ).toThrow(/positive/);
    expect(() =>
      expandKeyframeRange({ startSec: 0, endSec: 5, stepSec: Number.NaN }),
    ).toThrow(/positive/);
  });
});

describe('extractKeyframes', () => {
  it('validates requests against duration and frame count before invoking ffmpeg', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'clip.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 90, durationSec: 3, width: 1920, height: 1080 }),
    );
    const runSpy = vi.mocked(execTool.runTool);

    await expect(
      extractKeyframes(videoPath, { at: [{ kind: 'time', tSec: 3.1 }], tools }),
    ).rejects.toThrow(/out of range/);
    await expect(
      extractKeyframes(videoPath, { at: [{ kind: 'frame', frame: 90 }], tools }),
    ).rejects.toThrow(/out of range/);
    await expect(
      extractKeyframes(videoPath, { at: [], tools }),
    ).rejects.toThrow(/at least one keyframe/);
    await expect(
      extractKeyframes(videoPath, { at: [{ kind: 'time', tSec: 1 }], maxWidth: 0, tools }),
    ).rejects.toThrow(/positive integer/);
    await expect(
      extractKeyframes(videoPath, {
        at: [{ kind: 'time', tSec: 1 }],
        range: { startSec: 0, endSec: 2, stepSec: 1 },
        tools,
      }),
    ).rejects.toThrow(/either at or range/);
    await expect(
      extractKeyframes(videoPath, {
        range: { startSec: 0, endSec: 3.5, stepSec: 2 },
        tools,
      }),
    ).rejects.toThrow(/out of range/);

    expect(runSpy).not.toHaveBeenCalled();
  });

  it('extracts uniformly sampled frames from a range option', async () => {
    const dir = tmpDir();
    const outDir = path.join(dir, 'frames');
    const videoPath = path.join(dir, 'clip.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({
        fps: { num: 30, den: 1, value: 30, str: '30' },
        frames: 90,
        durationSec: 3,
        width: 1280,
        height: 720,
      }),
    );
    vi.mocked(telemetry.loadTelemetrySamples).mockResolvedValue(null);
    vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      fs.writeFileSync(args[args.length - 1], 'jpeg');
      return { stdout: '', stderr: '' };
    });

    const results = await extractKeyframes(videoPath, {
      range: { startSec: 0, endSec: 1, stepSec: 0.5 },
      outDir,
      tools,
    });

    expect(results.map((r) => ({ tSec: r.tSec, frame: r.frame }))).toEqual([
      { tSec: 0, frame: 0 },
      { tSec: 0.5, frame: 15 },
      { tSec: 1, frame: 30 },
    ]);
  });

  it('uses fast input seeking (-ss before -i), scales preserving even aspect ratio, and attaches telemetry snapshots', async () => {
    const dir = tmpDir();
    const outDir = path.join(dir, 'frames');
    const videoPath = path.join(dir, 'DJI_0001.MP4');

    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({
        fps: { num: 30, den: 1, value: 30, str: '30' },
        frames: 300,
        durationSec: 10,
        width: 1920,
        height: 1080,
        camMeta: { index: 2, trackId: 3 },
      }),
    );

    const loaded: SourceSamples = {
      source: 'cammeta',
      method: 'dvtm-packets',
      noLock: 0,
      protoFile: null,
      gimbalDevice: null,
      samples: [
        { tSec: 0, fix: { lat: 46.6, lon: 14.2 }, relAlt: 10, absAlt: 310, yawDeg: 90 },
        { tSec: 3, fix: { lat: 46.601, lon: 14.201 }, relAlt: 15, absAlt: 315, yawDeg: 95 },
      ],
      frameValues: [],
      trackValues: [
        {
          tSec: 0,
          lat: 46.6,
          lng: 14.2,
          altRel: 10,
          altAbs: 310,
          yawDeg: 90,
          gimbalPitchDeg: -15,
          gimbalYawDeg: 5,
          iso: 100,
          shutterTime: 0.0025,
        },
        {
          tSec: 3,
          lat: 46.601,
          lng: 14.201,
          altRel: 15,
          altAbs: 315,
          yawDeg: 95,
          gimbalPitchDeg: -22.5,
          gimbalYawDeg: 12,
          iso: 200,
          shutterTime: 0.005,
        },
      ],
    };
    vi.mocked(telemetry.loadTelemetrySamples).mockResolvedValue(loaded);
    vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      const outPath = args[args.length - 1];
      fs.writeFileSync(outPath, 'jpeg');
      return { stdout: '', stderr: '' };
    });

    const results = await extractKeyframes(videoPath, {
      at: [
        { kind: 'time', tSec: 3 },
        { kind: 'frame', frame: 0 },
      ],
      maxWidth: 500,
      outDir,
      tools,
    });

    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({
      path: path.join(outDir, 'DJI_0001_f90_3000ms.jpg'),
      tSec: 3,
      frame: 90,
      width: 500,
      height: 282,
      telemetry: {
        lat: 46.601,
        lon: 14.201,
        altRelM: 15,
        altAbsM: 315,
        gimbalPitchDeg: -22.5,
        gimbalYawDeg: 12,
        iso: 200,
        shutterTime: 0.005,
      },
    });
    expect(results[0].telemetry?.speedMps).toBeTypeOf('number');
    expect(results[0].telemetry?.headingDeg).toBeTypeOf('number');

    expect(results[1]).toMatchObject({
      path: path.join(outDir, 'DJI_0001_f0_0ms.jpg'),
      tSec: 0,
      frame: 0,
      width: 500,
      height: 282,
    });

    const firstArgs = vi.mocked(execTool.runTool).mock.calls[0][1];
    expect(firstArgs.indexOf('-ss')).toBeLessThan(firstArgs.indexOf('-i'));
    expect(firstArgs).toContain('scale=500:282');
    expect(fs.existsSync(results[0].path)).toBe(true);
    expect(fs.existsSync(results[1].path)).toBe(true);
  });

  it('validates every planned output path before invoking ffmpeg', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'clip.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 90, durationSec: 3, width: 1280, height: 720 }),
    );
    vi.mocked(telemetry.loadTelemetrySamples).mockResolvedValue(null);
    vi.mocked(execTool.runTool).mockResolvedValue({ stdout: '', stderr: '' });
    const validated: string[] = [];

    await expect(
      extractKeyframes(videoPath, {
        at: [
          { kind: 'time', tSec: 1 },
          { kind: 'time', tSec: 2 },
        ],
        validateOutPath: (outPath) => {
          validated.push(outPath);
          if (validated.length === 2) throw new Error('refusing to overwrite');
        },
        tools,
      }),
    ).rejects.toThrow('refusing to overwrite');

    expect(validated).toEqual([
      path.join(dir, 'clip_f30_1000ms.jpg'),
      path.join(dir, 'clip_f60_2000ms.jpg'),
    ]);
    expect(execTool.runTool).not.toHaveBeenCalled();
  });

  it('writes keyframes to the planned .jpg paths even if validateOutPath resolves elsewhere', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'clip.mp4');
    const canonicalDir = path.join(dir, 'canonical');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 90, durationSec: 3, width: 1280, height: 720 }),
    );
    vi.mocked(telemetry.loadTelemetrySamples).mockResolvedValue(null);
    vi.mocked(execTool.runTool).mockResolvedValue({ stdout: '', stderr: '' });

    const results = await extractKeyframes(videoPath, {
      at: [{ kind: 'time', tSec: 1 }],
      validateOutPath: (outPath) => path.join(canonicalDir, path.basename(outPath, '.jpg') + '.png'),
      tools,
    });

    expect(results[0].path).toBe(path.join(dir, 'clip_f30_1000ms.jpg'));
    expect(vi.mocked(execTool.runTool).mock.calls[0][1]).toContain(results[0].path);
    expect(vi.mocked(execTool.runTool).mock.calls[0][1]).not.toContain(
      path.join(canonicalDir, 'clip_f30_1000ms.png'),
    );
  });

  it('avoids filename collisions when multiple targets round to the same frame or timestamp', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'clip.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 90, durationSec: 3, width: 1280, height: 720 }),
    );
    vi.mocked(telemetry.loadTelemetrySamples).mockResolvedValue(null);
    vi.mocked(execTool.runTool).mockResolvedValue({ stdout: '', stderr: '' });

    const results = await extractKeyframes(videoPath, {
      at: [
        { kind: 'time', tSec: 1.0 },
        { kind: 'time', tSec: 1.01 },
        { kind: 'frame', frame: 30 },
      ],
      tools,
    });

    const paths = results.map((r) => r.path);
    expect(new Set(paths).size).toBe(3);
    expect(paths[0]).toBe(path.join(dir, 'clip_f30_1000ms.jpg'));
    expect(paths[1]).toBe(path.join(dir, 'clip_f30_1010ms.jpg'));
    expect(paths[2]).toBe(path.join(dir, 'clip_f30_1000ms_2.jpg'));
    expect(results.every((r) => r.telemetry === null)).toBe(true);
  });

  it('populates TrackRecord fields when fewer than 2 GPS fixes are available', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'indoor.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 60, durationSec: 2, width: 1920, height: 1080 }),
    );
    vi.mocked(telemetry.loadTelemetrySamples).mockResolvedValue({
      source: 'cammeta',
      method: 'dvtm-packets',
      noLock: 1,
      protoFile: null,
      gimbalDevice: null,
      samples: [],
      frameValues: [],
      trackValues: [
        {
          tSec: 1,
          lat: null,
          lng: null,
          gimbalPitchDeg: -10,
          gimbalYawDeg: 3,
          iso: 400,
          shutterTime: 0.01,
        },
      ],
    });
    vi.mocked(execTool.runTool).mockResolvedValue({ stdout: '', stderr: '' });

    const [kf] = await extractKeyframes(videoPath, {
      at: [{ kind: 'time', tSec: 1 }],
      tools,
    });

    expect(kf.width).toBe(1920);
    expect(kf.height).toBe(1080);
    expect(kf.telemetry).toEqual({
      lat: null,
      lon: null,
      altRelM: null,
      altAbsM: null,
      speedMps: null,
      headingDeg: null,
      gimbalPitchDeg: -10,
      gimbalYawDeg: 3,
      iso: 400,
      shutterTime: 0.01,
    });
    expect('sharpness' in kf).toBe(false);
  });

  it('scores sharpness from the same ffmpeg run that writes each JPEG', async () => {
    const dir = tmpDir();
    const outDir = path.join(dir, 'frames');
    const videoPath = path.join(dir, 'clip.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 90, durationSec: 3, width: 1920, height: 1080 }),
    );
    vi.mocked(telemetry.loadTelemetrySamples).mockResolvedValue(null);
    const blurBySeek: Record<string, string> = { '1.000': '4', '2.000': '12' };
    const runSpy = vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      const seek = args[args.indexOf('-ss') + 1];
      return {
        stdout: [
          `frame:0    pts:0       pts_time:${seek}`,
          `lavfi.blur=${blurBySeek[seek]}`,
          'lavfi.signalstats.YAVG=12.75',
        ].join('\n'),
        stderr: '',
      };
    });

    const results = await extractKeyframes(videoPath, {
      at: [
        { kind: 'time', tSec: 1 },
        { kind: 'time', tSec: 2 },
      ],
      maxWidth: 640,
      outDir,
      sharpness: true,
      tools,
    });

    expect(runSpy).toHaveBeenCalledTimes(2);
    expect(runSpy.mock.calls[0]?.[1]).toEqual([
      '-v', 'error',
      '-y',
      '-ss', '1.000',
      '-i', videoPath,
      '-frames:v', '1',
      '-vf', 'scale=640:360',
      results[0].path,
      '-frames:v', '1',
      '-vf', buildSharpnessFilterGraph(),
      '-f', 'null',
      '-',
    ]);
    expect(results.map((kf) => kf.sharpness)).toEqual([
      {
        sharpnessScore: 50,
        edgeCoverage: 0.05,
        analyzer: { method: 'ffmpeg-blurdetect', version: '1' },
      },
      {
        sharpnessScore: 25,
        edgeCoverage: 0.05,
        analyzer: { method: 'ffmpeg-blurdetect', version: '1' },
      },
    ]);
  });

  it('rejects when sharpness is enabled but ffmpeg prints no blurdetect metadata', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'clip.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 90, durationSec: 3, width: 1920, height: 1080 }),
    );
    vi.mocked(telemetry.loadTelemetrySamples).mockResolvedValue(null);
    vi.mocked(execTool.runTool).mockResolvedValue({ stdout: '', stderr: '' });

    await expect(
      extractKeyframes(videoPath, { at: [{ kind: 'time', tSec: 1 }], sharpness: true, tools }),
    ).rejects.toThrow(/no frame metadata at 1\.000s/u);
  });

  it('bounds FFmpeg concurrency to min(4, availableParallelism) and preserves output ordering', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'clip.mp4');
    vi.spyOn(os, 'availableParallelism').mockReturnValue(8);
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 300, durationSec: 10, width: 1280, height: 720 }),
    );
    vi.mocked(telemetry.loadTelemetrySamples).mockResolvedValue(null);

    let inFlight = 0;
    let maxInFlight = 0;
    const resolvers = new Map<string, () => void>();
    vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      const seek = args[args.indexOf('-ss') + 1];
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise<void>((resolve) => {
        resolvers.set(seek, resolve);
      });
      inFlight--;
      return { stdout: '', stderr: '' };
    });

    const promise = extractKeyframes(videoPath, {
      at: [0, 1, 2, 3, 4, 5].map((tSec) => ({ kind: 'time' as const, tSec })),
      tools,
    });

    // Wait for initial batch to fill the pool (capped at 4 even with 8 CPUs).
    await vi.waitFor(() => expect(resolvers.size).toBe(4));
    expect(maxInFlight).toBe(4);

    // Resolve out of order (3s, 2s, 1s, 0s) and then finish 5s before 4s.
    resolvers.get('3.000')?.();
    resolvers.get('2.000')?.();
    await vi.waitFor(() => expect(resolvers.size).toBe(6));
    expect(maxInFlight).toBe(4);
    resolvers.get('5.000')?.();
    resolvers.get('1.000')?.();
    resolvers.get('4.000')?.();
    resolvers.get('0.000')?.();

    const results = await promise;
    expect(results.map((r) => r.tSec)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('respects lower availableParallelism when sizing the worker pool', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'clip.mp4');
    vi.spyOn(os, 'availableParallelism').mockReturnValue(2);
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 300, durationSec: 10, width: 1280, height: 720 }),
    );
    vi.mocked(telemetry.loadTelemetrySamples).mockResolvedValue(null);

    let inFlight = 0;
    let maxInFlight = 0;
    const resolvers: Array<() => void> = [];
    vi.mocked(execTool.runTool).mockImplementation(async () => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise<void>((resolve) => resolvers.push(resolve));
      inFlight--;
      return { stdout: '', stderr: '' };
    });

    const promise = extractKeyframes(videoPath, {
      at: [0, 1, 2, 3].map((tSec) => ({ kind: 'time' as const, tSec })),
      tools,
    });

    await vi.waitFor(() => expect(resolvers).toHaveLength(2));
    expect(maxInFlight).toBe(2);
    resolvers[0]();
    resolvers[1]();
    await vi.waitFor(() => expect(resolvers).toHaveLength(4));
    expect(maxInFlight).toBe(2);
    resolvers[2]();
    resolvers[3]();
    await promise;
    expect(maxInFlight).toBe(2);
  });

  it('cancels in-flight workers and skips queued frames when AbortSignal aborts', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'clip.mp4');
    vi.spyOn(os, 'availableParallelism').mockReturnValue(2);
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 300, durationSec: 10, width: 1280, height: 720 }),
    );
    vi.mocked(telemetry.loadTelemetrySamples).mockResolvedValue(null);

    const observedSignals: AbortSignal[] = [];
    const runSpy = vi.mocked(execTool.runTool).mockImplementation(async (_cmd, _args, opts) => {
      const signal = opts?.signal as AbortSignal;
      observedSignals.push(signal);
      return await new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason ?? new Error('aborted')), { once: true });
      });
    });

    const controller = new AbortController();
    const promise = extractKeyframes(videoPath, {
      at: [0, 1, 2, 3, 4].map((tSec) => ({ kind: 'time' as const, tSec })),
      tools,
      signal: controller.signal,
    });

    await vi.waitFor(() => expect(observedSignals).toHaveLength(2));
    const reason = new Error('user canceled');
    controller.abort(reason);

    await expect(promise).rejects.toBe(reason);
    expect(observedSignals.every((s) => s.aborted)).toBe(true);
    expect(runSpy).toHaveBeenCalledTimes(2);
  });

  it('skips loading telemetry when includeTelemetry is false', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'clip.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 90, durationSec: 3, width: 1280, height: 720 }),
    );
    const telemetrySpy = vi.mocked(telemetry.loadTelemetrySamples);
    vi.mocked(execTool.runTool).mockResolvedValue({ stdout: '', stderr: '' });

    const [kf] = await extractKeyframes(videoPath, {
      at: [{ kind: 'time', tSec: 1 }],
      includeTelemetry: false,
      tools,
    });

    expect(telemetrySpy).not.toHaveBeenCalled();
    expect(kf.telemetry).toBeNull();
  });

  it('overlaps telemetry loading with FFmpeg extraction when includeTelemetry is true', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'clip.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 90, durationSec: 3, width: 1280, height: 720 }),
    );

    let resolveTelemetry!: (value: SourceSamples | null) => void;
    let ffmpegStartedWhileTelemetryPending = false;
    let telemetryResolved = false;

    vi.mocked(telemetry.loadTelemetrySamples).mockImplementation(
      () => new Promise<SourceSamples | null>((resolve) => {
        resolveTelemetry = (val) => {
          telemetryResolved = true;
          resolve(val);
        };
      }),
    );
    vi.mocked(execTool.runTool).mockImplementation(async () => {
      ffmpegStartedWhileTelemetryPending = !telemetryResolved;
      return { stdout: '', stderr: '' };
    });

    const promise = extractKeyframes(videoPath, {
      at: [{ kind: 'time', tSec: 1 }],
      includeTelemetry: true,
      tools,
    });

    await vi.waitFor(() => expect(ffmpegStartedWhileTelemetryPending).toBe(true));
    resolveTelemetry({
      source: 'cammeta',
      method: 'dvtm-packets',
      noLock: 0,
      protoFile: null,
      gimbalDevice: null,
      samples: [],
      frameValues: [],
      trackValues: [{ tSec: 1, lat: 46.6, lng: 14.2, iso: 100 }],
    });

    const [kf] = await promise;
    expect(kf.telemetry?.lat).toBe(46.6);
    expect(kf.telemetry?.iso).toBe(100);
  });

  it('translates ffmpeg ENOENT into the install-hint error with the original cause', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'clip.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 90, durationSec: 3, width: 1280, height: 720 }),
    );
    vi.mocked(telemetry.loadTelemetrySamples).mockResolvedValue(null);
    const enoent = Object.assign(new Error('spawn /opt/ff/ffmpeg ENOENT'), { code: 'ENOENT' });
    vi.mocked(execTool.runTool).mockRejectedValue(enoent);

    const err = await extractKeyframes(videoPath, {
      at: [{ kind: 'time', tSec: 1 }],
      tools,
    }).then(
      () => null,
      (e: unknown) => e as Error,
    );

    expect(err?.message).toContain('ffmpeg is required but could not be run (/opt/ff/ffmpeg)');
    expect(err?.message).toContain('--ffmpeg/--ffprobe');
    expect(err?.cause).toBe(enoent);
  });

  it('removes newly written keyframes when overlapped telemetry loading fails', async () => {
    const dir = tmpDir();
    const outDir = path.join(dir, 'frames');
    const videoPath = path.join(dir, 'clip.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 90, durationSec: 3, width: 1280, height: 720 }),
    );

    let rejectTelemetry!: (err: Error) => void;
    let writtenPath = '';
    vi.mocked(telemetry.loadTelemetrySamples).mockImplementation(
      () => new Promise<SourceSamples | null>((_resolve, reject) => {
        rejectTelemetry = reject;
      }),
    );
    vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      writtenPath = args[args.length - 1];
      fs.writeFileSync(writtenPath, 'jpeg');
      return { stdout: '', stderr: '' };
    });

    const promise = extractKeyframes(videoPath, {
      at: [{ kind: 'time', tSec: 1 }],
      outDir,
      includeTelemetry: true,
      tools,
    });

    await vi.waitFor(() => expect(writtenPath).not.toBe(''));
    expect(fs.existsSync(writtenPath)).toBe(true);
    rejectTelemetry(new Error('corrupted cam meta'));

    await expect(promise).rejects.toThrow('corrupted cam meta');
    expect(fs.existsSync(writtenPath)).toBe(false);
  });

  it('does not delete unstarted planned outputs or pre-existing dangling symlinks on failure', async () => {
    const dir = tmpDir();
    const outDir = path.join(dir, 'frames');
    fs.mkdirSync(outDir, { recursive: true });
    const videoPath = path.join(dir, 'clip.mp4');
    const danglingPath = path.join(outDir, 'clip_f0_0ms.jpg');
    fs.symlinkSync(path.join(dir, 'missing-target.jpg'), danglingPath);
    const externalPath = path.join(outDir, 'clip_f60_2000ms.jpg');

    vi.spyOn(os, 'availableParallelism').mockReturnValue(1);
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 90, durationSec: 3, width: 1280, height: 720 }),
    );
    vi.mocked(telemetry.loadTelemetrySamples).mockResolvedValue(null);
    vi.mocked(execTool.runTool).mockImplementationOnce(async () => {
      // Simulate another run creating the later planned path before this run starts it.
      fs.writeFileSync(externalPath, 'other-run');
      throw new Error('ffmpeg failed');
    });

    await expect(
      extractKeyframes(videoPath, {
        at: [
          { kind: 'time', tSec: 0 },
          { kind: 'time', tSec: 2 },
        ],
        outDir,
        tools,
      }),
    ).rejects.toThrow(/ffmpeg failed/);

    expect(fs.lstatSync(danglingPath).isSymbolicLink()).toBe(true);
    expect(fs.existsSync(externalPath)).toBe(true);
  });
});

describe('extractKeyframes dense range passes', () => {
  const writeJpegOutputs = (args: readonly string[]): void => {
    for (const arg of args) {
      if (arg.endsWith('.jpg')) fs.writeFileSync(arg, 'jpeg');
    }
  };

  const mockClip = (parallelism: number): string => {
    vi.spyOn(os, 'availableParallelism').mockReturnValue(parallelism);
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 300, durationSec: 10, width: 1280, height: 720 }),
    );
    vi.mocked(telemetry.loadTelemetrySamples).mockResolvedValue(null);
    return path.join(tmpDir(), 'clip.mp4');
  };

  const jpegOutputs = (args: readonly string[]): string[] => args.filter((a) => a.endsWith('.jpg'));

  it('decodes each worker chunk of a sub-second range in one ffmpeg pass', async () => {
    const videoPath = mockClip(4);
    const runSpy = vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      writeJpegOutputs(args);
      return { stdout: '', stderr: '' };
    });

    const results = await extractKeyframes(videoPath, {
      range: { startSec: 1, endSec: 2.9, stepSec: 0.1 },
      maxWidth: 640,
      tools,
    });

    expect(results).toHaveLength(20);
    expect(runSpy).toHaveBeenCalledTimes(4);
    const calls = runSpy.mock.calls.map((call) => call[1]);
    expect(calls.flatMap(jpegOutputs)).toEqual(results.map((r) => r.path));
    expect(results.every((r) => fs.existsSync(r.path))).toBe(true);
    expect(calls.map((args) => args[args.indexOf('-ss') + 1])).toEqual([
      '1.000', '1.500', '2.000', '2.500',
    ]);
    const first = calls[0];
    expect(first.slice(0, first.indexOf('-filter_complex'))).toEqual([
      '-v', 'error',
      '-y',
      '-copyts', '-start_at_zero',
      '-ss', '1.000',
      '-i', videoPath,
    ]);
    expect(first[first.indexOf('-filter_complex') + 1].split(';')).toEqual([
      'sws_flags=bicubic',
      '[0:v]split=5[r0][r1][r2][r3][r4]',
      ...['1.000', '1.100', '1.200', '1.300', '1.400'].map((t, k) =>
        `[r${k}]trim=start=${t},trim=end_frame=1,setpts=PTS-round(${t}/TB),scale=640:360[j${k}]`),
    ]);
    expect(first.slice(first.indexOf('-filter_complex') + 2)).toEqual(
      results.slice(0, 5).flatMap((r, k) => ['-map', `[j${k}]`, '-frames:v', '1', r.path]),
    );
    expect(results.map((r) => r.frame)).toEqual(
      Array.from({ length: 20 }, (_, i) => 30 + i * 3),
    );
  });

  it('caps the frames decoded by one ffmpeg pass', async () => {
    const videoPath = mockClip(1);
    const runSpy = vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      writeJpegOutputs(args);
      return { stdout: '', stderr: '' };
    });

    const results = await extractKeyframes(videoPath, {
      range: { startSec: 0, endSec: 3.3, stepSec: 0.1 },
      tools,
    });

    expect(results).toHaveLength(34);
    expect(runSpy.mock.calls.map((call) => jpegOutputs(call[1]).length)).toEqual([16, 16, 2]);
  });

  it.for([
    ['a range stepping at least one second', { range: { startSec: 0, endSec: 3, stepSec: 1 } }],
    ['explicit at requests', { at: [0, 0.1, 0.2, 0.3].map((tSec) => ({ kind: 'time' as const, tSec })) }],
  ] as const)('keeps one seeking ffmpeg per frame for %s', async ([, request]) => {
    const videoPath = mockClip(4);
    const runSpy = vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      writeJpegOutputs(args);
      return { stdout: '', stderr: '' };
    });

    const results = await extractKeyframes(videoPath, { ...request, tools });

    expect(runSpy).toHaveBeenCalledTimes(4);
    for (const [k, call] of runSpy.mock.calls.entries()) {
      expect(call[1]).toEqual([
        '-v', 'error',
        '-y',
        '-ss', results[k].tSec.toFixed(3),
        '-i', videoPath,
        '-frames:v', '1',
        results[k].path,
      ]);
    }
  });

  it('routes tagged sharpness metadata from the shared pass to each frame', async () => {
    const videoPath = mockClip(1);
    const blurByTag = ['4', '12', '8'];
    const runSpy = vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      writeJpegOutputs(args);
      const block = (tag: number, ptsTime: string): string => [
        `frame:0    pts:0       pts_time:${ptsTime}`,
        `drone_path_keyframe=${tag}`,
        `lavfi.blur=${blurByTag[tag]}`,
        'lavfi.signalstats.YAVG=12.75',
      ].join('\n');
      return { stdout: [block(2, '0.2'), block(0, '0'), block(1, '0.1')].join('\n'), stderr: '' };
    });

    const results = await extractKeyframes(videoPath, {
      range: { startSec: 0, endSec: 0.2, stepSec: 0.1 },
      sharpness: true,
      tools,
    });

    expect(runSpy).toHaveBeenCalledTimes(1);
    const args = runSpy.mock.calls[0][1];
    const graph = args[args.indexOf('-filter_complex') + 1].split(';');
    expect(graph).toContain(
      `[q1]metadata=mode=add:key=drone_path_keyframe:value=1,${buildSharpnessFilterGraph()}[s1]`,
    );
    expect(args.slice(args.indexOf(results[1].path) - 4, args.indexOf(results[1].path) + 8)).toEqual([
      '-map', '[j1]', '-frames:v', '1', results[1].path,
      '-map', '[s1]', '-frames:v', '1', '-f', 'null', '-',
    ]);
    expect(results.map((kf) => kf.sharpness?.sharpnessScore)).toEqual([50, 25, 33.33]);
  });

  it('retries a failed shared pass per frame to report the failing target', async () => {
    const videoPath = mockClip(1);
    const runSpy = vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      if (args.includes('-filter_complex') || args.includes('0.200')) {
        throw new Error('ffmpeg exited with code 1');
      }
      writeJpegOutputs(args);
      return { stdout: '', stderr: '' };
    });

    await expect(extractKeyframes(videoPath, {
      range: { startSec: 0, endSec: 0.3, stepSec: 0.1 },
      tools,
    })).rejects.toThrow('ffmpeg failed while extracting keyframe at 0.200s');

    expect(runSpy.mock.calls.map((call) => call[1][call[1].indexOf('-ss') + 1])).toEqual([
      '0.000', '0.000', '0.100', '0.200',
    ]);
    expect(fs.readdirSync(path.dirname(videoPath))).toEqual([]);
  });
});
