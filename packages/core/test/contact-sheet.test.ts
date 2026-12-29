import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanupTmpDirs, probeFixture, tmpDir } from '../../../test/fixtures/core.js';
import {
  buildContactSheetFfmpegArgs,
  defaultContactSheetPath,
  extractContactSheet,
  formatTimestampLabel,
  parseContactSheetTime,
  planContactSheetTiles,
} from '../src/contact-sheet.js';
import * as execTool from '../src/exec-tool.js';
import * as ffmpeg from '../src/ffmpeg.js';
import type { FfmpegToolPaths } from '../src/ffmpeg-tools.js';
import * as telemetry from '../src/telemetry.js';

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

describe('parseContactSheetTime', () => {
  it.for([
    ['0', 0],
    ['2.5', 2.5],
    ['12.5s', 12.5],
    [' 4.25S ', 4.25],
    ['.5', 0.5],
  ] as const)('parses valid time token %s', ([token, expected]) => {
    expect(parseContactSheetTime(token)).toBe(expected);
  });

  it.for([
    '',
    '   ',
    '-1',
    '-0.5s',
    'NaN',
    'Infinity',
    'foo',
    '12ms',
    'f10',
  ])('rejects invalid time token %j with a lowercase Error', (token) => {
    expect(() => parseContactSheetTime(token, 'from timestamp')).toThrow();
    try {
      parseContactSheetTime(token, 'from timestamp');
    } catch (err) {
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toMatch(/^[a-z]/u);
    }
  });
});

describe('formatTimestampLabel', () => {
  it.for([
    [0, '00:00.0'],
    [12.5, '00:12.5'],
    [59.96, '01:00.0'],
    [65.24, '01:05.2'],
    [3661.4, '1:01:01.4'],
  ] as const)('formats %ss as %s', ([sec, expected]) => {
    expect(formatTimestampLabel(sec)).toBe(expected);
  });
});

describe('defaultContactSheetPath', () => {
  it('uses <stem>_sheet.jpg for full clip and <stem>_sheet_<from>-<to>.jpg for a range', () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'DJI_0042.MP4');
    expect(defaultContactSheetPath(videoPath)).toBe(path.join(dir, 'DJI_0042_sheet.jpg'));
    expect(defaultContactSheetPath(videoPath, { fromSec: 10, toSec: 25.5 })).toBe(
      path.join(dir, 'DJI_0042_sheet_10-25.5.jpg'),
    );
  });
});

describe('planContactSheetTiles', () => {
  it('samples cols*rows evenly spaced midpoints in row-major order', () => {
    const probe = probeFixture({
      fps: { num: 30, den: 1, value: 30, str: '30' },
      frames: 360,
      durationSec: 12,
      width: 1920,
      height: 1080,
    });
    const tiles = planContactSheetTiles(probe, 3, 2, 0, 12);
    expect(tiles).toEqual([
      { index: 0, row: 0, col: 0, tSec: 1, frame: 30 },
      { index: 1, row: 0, col: 1, tSec: 3, frame: 90 },
      { index: 2, row: 0, col: 2, tSec: 5, frame: 150 },
      { index: 3, row: 1, col: 0, tSec: 7, frame: 210 },
      { index: 4, row: 1, col: 1, tSec: 9, frame: 270 },
      { index: 5, row: 1, col: 2, tSec: 11, frame: 330 },
    ]);
  });

  it('clamps short clips to the last valid frame and aligns tSec with the reported frame', () => {
    const probe = probeFixture({
      fps: { num: 30, den: 1, value: 30, str: '30' },
      frames: 15,
      durationSec: 0.5,
      width: 1920,
      height: 1080,
    });
    const tiles = planContactSheetTiles(probe, 4, 3, 0, 0.5);
    expect(tiles).toHaveLength(12);
    // Final frame is index 14 (14/30 = 0.46667s); tSec must not seek past it.
    const last = tiles[11];
    expect(last.frame).toBe(14);
    expect(last.tSec).toBe(0.466);
    // Every tile's tSec must sit at or just before its reported frame's PTS so
    // ffmpeg -ss selects that exact frame rather than the following one.
    for (const tile of tiles) {
      const framePts = tile.frame / 30;
      const prevFramePts = (tile.frame - 1) / 30;
      expect(tile.tSec).toBeLessThanOrEqual(framePts);
      if (tile.frame > 0) {
        expect(tile.tSec).toBeGreaterThan(prevFramePts);
      }
    }
  });
});

describe('buildContactSheetFfmpegArgs', () => {
  it('uses fast input seeking (-ss before -i), scale + xstack, and optional drawtext', () => {
    const tiles = [
      { index: 0, row: 0, col: 0, tSec: 2.5, frame: 75 },
      { index: 1, row: 0, col: 1, tSec: 7.5, frame: 225 },
      { index: 2, row: 1, col: 0, tSec: 12.5, frame: 375 },
      { index: 3, row: 1, col: 1, tSec: 17.5, frame: 525 },
    ];
    const withTs = buildContactSheetFfmpegArgs({
      videoPath: '/clips/flight.mp4',
      outPath: '/out/flight_sheet.jpg',
      tiles,
      tileWidth: 480,
      tileHeight: 270,
      timestamps: true,
    });

    // Each tile must pass -ss immediately before -i
    const inputPairs: Array<[string, string]> = [];
    for (let i = 0; i < withTs.length; i++) {
      if (withTs[i] === '-ss') {
        expect(withTs[i + 2]).toBe('-i');
        inputPairs.push([withTs[i + 1], withTs[i + 3]]);
      }
    }
    expect(inputPairs).toEqual([
      ['2.500', '/clips/flight.mp4'],
      ['7.500', '/clips/flight.mp4'],
      ['12.500', '/clips/flight.mp4'],
      ['17.500', '/clips/flight.mp4'],
    ]);

    const fcIdx = withTs.indexOf('-filter_complex');
    expect(fcIdx).toBeGreaterThan(-1);
    const fc = withTs[fcIdx + 1];
    expect(fc).toContain('scale=480:270');
    expect(fc).toContain("drawtext=text='00\\:02.5'");
    expect(fc).toContain("drawtext=text='00\\:12.5'");
    expect(fc).toContain('xstack=inputs=4:layout=0_0|480_0|0_270|480_270[out]');
    expect(withTs.slice(-9)).toEqual([
      '-map',
      '[out]',
      '-frames:v',
      '1',
      '-q:v',
      '3',
      '-f',
      'mjpeg',
      '/out/flight_sheet.jpg',
    ]);

    const withoutTs = buildContactSheetFfmpegArgs({
      videoPath: '/clips/flight.mp4',
      outPath: '/out/flight_sheet.jpg',
      tiles,
      tileWidth: 480,
      tileHeight: 270,
      timestamps: false,
    });
    const fcNoTs = withoutTs[withoutTs.indexOf('-filter_complex') + 1];
    expect(fcNoTs).not.toContain('drawtext');
    expect(fcNoTs).toContain('xstack=inputs=4:layout=0_0|480_0|0_270|480_270[out]');
  });

  it('omits xstack when generating a 1x1 single-tile contact sheet', () => {
    const args = buildContactSheetFfmpegArgs({
      videoPath: '/clips/flight.mp4',
      outPath: '/out/flight_sheet.jpg',
      tiles: [{ index: 0, row: 0, col: 0, tSec: 5, frame: 150 }],
      tileWidth: 320,
      tileHeight: 180,
      timestamps: false,
    });
    const fc = args[args.indexOf('-filter_complex') + 1];
    expect(fc).not.toContain('xstack');
    expect(args).toContain('[t0]');
  });
});

describe('extractContactSheet', () => {
  it('generates a full-clip contact sheet with defaults and structured metadata', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'DJI_0001.MP4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({
        fps: { num: 30, den: 1, value: 30, str: '30' },
        frames: 720,
        durationSec: 24,
        width: 3840,
        height: 2160,
      }),
    );
    const runSpy = vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      const target = args[args.length - 1];
      fs.writeFileSync(target, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
      return { stdout: '', stderr: '' };
    });

    const result = await extractContactSheet(videoPath, { tools });

    expect(result.videoPath).toBe(videoPath);
    expect(result.path).toBe(path.join(dir, 'DJI_0001_sheet.jpg'));
    expect(result.width).toBe(480 * 4);
    expect(result.height).toBe(270 * 3);
    expect(result.cols).toBe(4);
    expect(result.rows).toBe(3);
    expect(result.fromSec).toBe(0);
    expect(result.toSec).toBe(24);
    expect(result.tiles).toHaveLength(12);
    expect(result.tiles[0]).toEqual({ index: 0, row: 0, col: 0, tSec: 1, frame: 30 });
    expect(result.tiles[11]).toEqual({ index: 11, row: 2, col: 3, tSec: 23, frame: 690 });
    expect(runSpy).toHaveBeenCalledTimes(1);
    expect(runSpy).toHaveBeenCalledWith(
      '/opt/ff/ffmpeg',
      expect.arrayContaining(['-ss', '1.000', '-i', videoPath, '-filter_complex', result.path]),
      expect.any(Object),
    );
  });

  it('supports a [fromSec, toSec] section, custom grid, disabled timestamps, and custom outPath', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'clip.mp4');
    const outPath = path.join(dir, 'nested', 'custom.jpg');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({
        fps: { num: 30, den: 1, value: 30, str: '30' },
        frames: 900,
        durationSec: 30,
        width: 1920,
        height: 1080,
      }),
    );
    const runSpy = vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      const target = args[args.length - 1];
      fs.writeFileSync(target, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
      return { stdout: '', stderr: '' };
    });

    const result = await extractContactSheet(videoPath, {
      fromSec: 10,
      toSec: 20,
      cols: 2,
      rows: 2,
      tileWidth: 320,
      timestamps: false,
      outPath,
      tools,
    });

    expect(fs.existsSync(path.dirname(outPath))).toBe(true);
    expect(result).toEqual({
      videoPath,
      path: outPath,
      width: 640,
      height: 360,
      cols: 2,
      rows: 2,
      fromSec: 10,
      toSec: 20,
      tiles: [
        { index: 0, row: 0, col: 0, tSec: 11.266, frame: 338 },
        { index: 1, row: 0, col: 1, tSec: 13.766, frame: 413 },
        { index: 2, row: 1, col: 0, tSec: 16.266, frame: 488 },
        { index: 3, row: 1, col: 1, tSec: 18.766, frame: 563 },
      ],
    });
    const ffArgs = runSpy.mock.calls[0][1];
    expect(ffArgs[ffArgs.indexOf('-filter_complex') + 1]).not.toContain('drawtext');
  });

  it('names default range output with <from>-<to>', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'clip.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 600, durationSec: 20, width: 1920, height: 1080 }),
    );
    vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      const target = args[args.length - 1];
      fs.writeFileSync(target, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
      return { stdout: '', stderr: '' };
    });

    const result = await extractContactSheet(videoPath, { fromSec: 5, toSec: 15.5, tools });
    expect(result.path).toBe(path.join(dir, 'clip_sheet_5-15.5.jpg'));
  });

  it('computes portrait tile dimensions for 90-degree rotation-tagged video', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'portrait.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({
        frames: 300,
        durationSec: 10,
        width: 1920,
        height: 1080,
        rotationDeg: 90,
      }),
    );
    const runSpy = vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      const target = args[args.length - 1];
      fs.writeFileSync(target, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
      return { stdout: '', stderr: '' };
    });

    const result = await extractContactSheet(videoPath, {
      cols: 2,
      rows: 2,
      tileWidth: 270,
      tools,
    });
    expect(result.width).toBe(540);
    expect(result.height).toBe(960);
    const ffArgs = runSpy.mock.calls[0][1];
    expect(ffArgs[ffArgs.indexOf('-filter_complex') + 1]).toContain('scale=270:480');
  });

  it('throws when ffmpeg exits cleanly without writing an output JPEG', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'short.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 15, durationSec: 0.5, width: 1920, height: 1080 }),
    );
    vi.mocked(execTool.runTool).mockResolvedValueOnce({ stdout: '', stderr: '' });

    await expect(extractContactSheet(videoPath, { tools })).rejects.toThrow(
      /did not produce a contact sheet/,
    );
  });

  it('validates grid sizes, tile width, and range before invoking ffmpeg', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'clip.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 300, durationSec: 10, width: 1920, height: 1080 }),
    );
    const runSpy = vi.mocked(execTool.runTool);

    await expect(extractContactSheet(videoPath, { cols: 0, tools })).rejects.toThrow(/cols/);
    await expect(extractContactSheet(videoPath, { rows: 0, tools })).rejects.toThrow(/rows/);
    await expect(extractContactSheet(videoPath, { cols: 15, rows: 10, tools })).rejects.toThrow(/exceeds maximum/);
    await expect(extractContactSheet(videoPath, { tileWidth: 0, tools })).rejects.toThrow(/positive integer/);
    await expect(extractContactSheet(videoPath, { fromSec: -1, tools })).rejects.toThrow(/non-negative/);
    await expect(extractContactSheet(videoPath, { toSec: -0.5, tools })).rejects.toThrow(/non-negative/);
    await expect(extractContactSheet(videoPath, { fromSec: 8, toSec: 4, tools })).rejects.toThrow(/must be less than/);
    await expect(extractContactSheet(videoPath, { fromSec: 5, toSec: 5, tools })).rejects.toThrow(/must be less than/);
    await expect(extractContactSheet(videoPath, { fromSec: 12, tools })).rejects.toThrow(/out of range/);
    await expect(extractContactSheet(videoPath, { toSec: 12, tools })).rejects.toThrow(/out of range/);
    await expect(extractContactSheet(videoPath, { fromSec: 10, tools })).rejects.toThrow(/must be less than/);

    expect(runSpy).not.toHaveBeenCalled();
  });

  it('wraps ffmpeg execution failures with cause and respects abort signals', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'clip.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 300, durationSec: 10, width: 1920, height: 1080 }),
    );
    const rootCause = new Error('boom');
    vi.mocked(execTool.runTool).mockRejectedValueOnce(rootCause);

    await expect(extractContactSheet(videoPath, { tools })).rejects.toThrow(
      expect.objectContaining({
        message: expect.stringContaining('ffmpeg failed while generating contact sheet'),
        cause: rootCause,
      }),
    );

    const controller = new AbortController();
    controller.abort(new Error('canceled'));
    await expect(
      extractContactSheet(videoPath, { tools, signal: controller.signal }),
    ).rejects.toThrow('canceled');
  });

  it('skips telemetry loading and omits tile telemetry when includeTelemetry is false or omitted', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'clip.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 300, durationSec: 10, width: 1280, height: 720 }),
    );
    const telemetrySpy = vi.mocked(telemetry.loadTelemetrySamples);
    vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      fs.writeFileSync(args[args.length - 1], Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
      return { stdout: '', stderr: '' };
    });

    const result = await extractContactSheet(videoPath, {
      cols: 2,
      rows: 1,
      includeTelemetry: false,
      tools,
    });

    expect(telemetrySpy).not.toHaveBeenCalled();
    expect(result.tiles.every((tile) => !('telemetry' in tile))).toBe(true);
  });

  it('loads telemetry once and attaches nearest snapshot per tile when includeTelemetry is true', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'DJI_0001.MP4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({
        fps: { num: 30, den: 1, value: 30, str: '30' },
        frames: 120,
        durationSec: 4,
        width: 1920,
        height: 1080,
        camMeta: { index: 2, trackId: 3 },
      }),
    );
    const telemetrySpy = vi.mocked(telemetry.loadTelemetrySamples).mockResolvedValue({
      source: 'cammeta',
      method: 'dvtm-packets',
      noLock: 0,
      protoFile: null,
      gimbalDevice: null,
      samples: [
        { tSec: 1, fix: { lat: 46.6, lon: 14.2 }, relAlt: 20, absAlt: 320, yawDeg: 90 },
        { tSec: 3, fix: { lat: 46.601, lon: 14.201 }, relAlt: 25, absAlt: 325, yawDeg: 100 },
      ],
      frameValues: [],
      trackValues: [
        {
          tSec: 1,
          lat: 46.6,
          lng: 14.2,
          altRel: 20,
          altAbs: 320,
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
          altRel: 25,
          altAbs: 325,
          yawDeg: 100,
          gimbalPitchDeg: -30,
          gimbalYawDeg: 15,
          iso: 200,
          shutterTime: 0.005,
        },
      ],
    });
    vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      fs.writeFileSync(args[args.length - 1], Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
      return { stdout: '', stderr: '' };
    });

    const result = await extractContactSheet(videoPath, {
      cols: 2,
      rows: 1,
      includeTelemetry: true,
      tools,
    });

    expect(telemetrySpy).toHaveBeenCalledTimes(1);
    expect(result.tiles[0].telemetry).toMatchObject({
      lat: 46.6,
      lon: 14.2,
      altRelM: 20,
      altAbsM: 320,
      gimbalPitchDeg: -15,
      gimbalYawDeg: 5,
      iso: 100,
      shutterTime: 0.0025,
    });
    expect(result.tiles[0].telemetry?.speedMps).toBeTypeOf('number');
    expect(result.tiles[1].telemetry).toMatchObject({
      lat: 46.601,
      lon: 14.201,
      altRelM: 25,
      altAbsM: 325,
      gimbalPitchDeg: -30,
      gimbalYawDeg: 15,
      iso: 200,
      shutterTime: 0.005,
    });
  });

  it('attaches SRT sidecar telemetry with null gimbal fields when DVTM is absent', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'srt_clip.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({
        fps: { num: 30, den: 1, value: 30, str: '30' },
        frames: 120,
        durationSec: 4,
        width: 1280,
        height: 720,
      }),
    );
    vi.mocked(telemetry.loadTelemetrySamples).mockResolvedValue({
      source: 'srt',
      method: 'srt-cues',
      noLock: 0,
      protoFile: null,
      gimbalDevice: null,
      samples: [
        { tSec: 1, fix: { lat: 46.5, lon: 14.1 }, relAlt: 12, absAlt: 512, yawDeg: null },
        { tSec: 3, fix: { lat: 46.501, lon: 14.101 }, relAlt: 14, absAlt: 514, yawDeg: null },
      ],
      frameValues: [],
      trackValues: [
        { tSec: 1, lat: 46.5, lng: 14.1, altRel: 12, altAbs: 512, iso: 100, shutterTime: 0.004 },
        { tSec: 3, lat: 46.501, lng: 14.101, altRel: 14, altAbs: 514, iso: 200, shutterTime: 0.008 },
      ],
    });
    vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      fs.writeFileSync(args[args.length - 1], Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
      return { stdout: '', stderr: '' };
    });

    const result = await extractContactSheet(videoPath, {
      cols: 2,
      rows: 1,
      includeTelemetry: true,
      tools,
    });

    expect(result.tiles[0].telemetry).toMatchObject({
      lat: 46.5,
      lon: 14.1,
      altRelM: 12,
      altAbsM: 512,
      gimbalPitchDeg: null,
      gimbalYawDeg: null,
      iso: 100,
      shutterTime: 0.004,
    });
    expect(result.tiles[1].telemetry).toMatchObject({
      lat: 46.501,
      lon: 14.101,
      altRelM: 14,
      altAbsM: 514,
      gimbalPitchDeg: null,
      gimbalYawDeg: null,
      iso: 200,
      shutterTime: 0.008,
    });
  });

  it('attaches null telemetry on each tile when clip has no telemetry', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'plain.mp4');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 120, durationSec: 4, width: 1280, height: 720 }),
    );
    vi.mocked(telemetry.loadTelemetrySamples).mockResolvedValue(null);
    vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      fs.writeFileSync(args[args.length - 1], Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
      return { stdout: '', stderr: '' };
    });

    const result = await extractContactSheet(videoPath, {
      cols: 2,
      rows: 1,
      includeTelemetry: true,
      tools,
    });

    expect(result.tiles.map((t) => t.telemetry)).toEqual([null, null]);
  });

  it('cleans up newly created sheet file if overlapped telemetry loading fails, without deleting pre-existing files', async () => {
    const dir = tmpDir();
    const videoPath = path.join(dir, 'clip.mp4');
    const freshOut = path.join(dir, 'fresh_sheet.jpg');
    vi.mocked(ffmpeg.probeVideo).mockResolvedValue(
      probeFixture({ frames: 120, durationSec: 4, width: 1280, height: 720 }),
    );

    let rejectTelemetry!: (err: Error) => void;
    vi.mocked(telemetry.loadTelemetrySamples).mockImplementation(
      () => new Promise((_, reject) => {
        rejectTelemetry = reject;
      }),
    );
    vi.mocked(execTool.runTool).mockImplementation(async (_cmd, args) => {
      fs.writeFileSync(args[args.length - 1], Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
      return { stdout: '', stderr: '' };
    });

    const promise = extractContactSheet(videoPath, {
      outPath: freshOut,
      includeTelemetry: true,
      tools,
    });
    await vi.waitFor(() => expect(fs.existsSync(freshOut)).toBe(true));
    rejectTelemetry(new Error('corrupted cam meta'));

    await expect(promise).rejects.toThrow('corrupted cam meta');
    expect(fs.existsSync(freshOut)).toBe(false);

    // Pre-existing file or symlink must never be deleted on failure.
    const existingOut = path.join(dir, 'existing_sheet.jpg');
    fs.writeFileSync(existingOut, 'preexisting');
    vi.mocked(execTool.runTool).mockResolvedValueOnce({ stdout: '', stderr: '' });
    vi.mocked(telemetry.loadTelemetrySamples).mockRejectedValueOnce(new Error('srt parse failed'));
    await expect(
      extractContactSheet(videoPath, {
        outPath: existingOut,
        includeTelemetry: true,
        tools,
      }),
    ).rejects.toThrow('srt parse failed');
    expect(fs.readFileSync(existingOut, 'utf8')).toBe('preexisting');

    const danglingLink = path.join(dir, 'dangling_sheet.jpg');
    fs.symlinkSync(path.join(dir, 'missing-target.jpg'), danglingLink);
    vi.mocked(execTool.runTool).mockResolvedValueOnce({ stdout: '', stderr: '' });
    vi.mocked(telemetry.loadTelemetrySamples).mockRejectedValueOnce(new Error('telemetry failed'));
    await expect(
      extractContactSheet(videoPath, {
        outPath: danglingLink,
        includeTelemetry: true,
        tools,
      }),
    ).rejects.toThrow('telemetry failed');
    expect(fs.lstatSync(danglingLink).isSymbolicLink()).toBe(true);
  });
});
