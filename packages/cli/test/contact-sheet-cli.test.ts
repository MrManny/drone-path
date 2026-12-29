import { afterEach, expect, it, vi } from 'vitest';

import { extractContactSheet } from 'drone-path-core/contact-sheet';
import type { ContactSheetResult } from 'drone-path-core/contact-sheet';
import { requireFfmpegTools } from 'drone-path-core/ffmpeg';
import { resolveFfmpegTools } from 'drone-path-core/ffmpeg-tools';

import { main } from '../src/cli.js';

vi.mock('drone-path-core/contact-sheet', { spy: true });
vi.mock('drone-path-core/ffmpeg', { spy: true });
vi.mock('drone-path-core/ffmpeg-tools', { spy: true });

afterEach(() => vi.restoreAllMocks());

const sampleResult: ContactSheetResult = {
  videoPath: 'clip.mp4',
  path: '/out/clip_sheet_2.5-12.5.jpg',
  width: 640,
  height: 360,
  cols: 2,
  rows: 2,
  fromSec: 2.5,
  toSec: 12.5,
  tiles: [
    { index: 0, row: 0, col: 0, tSec: 3.75, frame: 113 },
    { index: 1, row: 0, col: 1, tSec: 6.25, frame: 188 },
    { index: 2, row: 1, col: 0, tSec: 8.75, frame: 263 },
    { index: 3, row: 1, col: 1, tSec: 11.25, frame: 338 },
  ],
};

it('routes contact-sheet with --json and writes only the JSON object to stdout', async () => {
  const tools = { ffmpeg: '/custom/ffmpeg', ffprobe: '/custom/ffprobe' };
  vi.mocked(resolveFfmpegTools).mockReturnValue(tools);
  vi.mocked(requireFfmpegTools).mockResolvedValue();
  vi.mocked(extractContactSheet).mockResolvedValue(sampleResult);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

  await main([
    'node', 'drone-path', 'contact-sheet', 'clip.mp4',
    '--from', '2.5s', '--to', '12.5',
    '--cols', '2', '--rows', '2', '--tile-width', '320',
    '--no-timestamps', '--out', '/out/clip_sheet_2.5-12.5.jpg',
    '--ffmpeg', '/custom/ffmpeg', '--ffprobe', '/custom/ffprobe', '--json',
  ]);

  expect(resolveFfmpegTools).toHaveBeenCalledWith({
    ffmpeg: '/custom/ffmpeg',
    ffprobe: '/custom/ffprobe',
  });
  expect(requireFfmpegTools).toHaveBeenCalledWith(tools, expect.any(AbortSignal));
  expect(extractContactSheet).toHaveBeenCalledWith('clip.mp4', expect.objectContaining({
    fromSec: 2.5,
    toSec: 12.5,
    cols: 2,
    rows: 2,
    tileWidth: 320,
    timestamps: false,
    outPath: '/out/clip_sheet_2.5-12.5.jpg',
    tools,
  }));
  expect(output.mock.calls).toEqual([[JSON.stringify(sampleResult) + '\n']]);
  expect(error).not.toHaveBeenCalled();
});

it('uses default options and writes human-readable summary in text mode', async () => {
  vi.mocked(resolveFfmpegTools).mockReturnValue({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' });
  vi.mocked(requireFfmpegTools).mockResolvedValue();
  vi.mocked(extractContactSheet).mockResolvedValue(sampleResult);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

  await main(['node', 'drone-path', 'contact-sheet', 'clip.mp4']);

  expect(extractContactSheet).toHaveBeenCalledWith('clip.mp4', expect.objectContaining({
    fromSec: undefined,
    toSec: undefined,
    cols: 4,
    rows: 3,
    tileWidth: 480,
    timestamps: true,
    outPath: undefined,
  }));
  expect(output.mock.calls).toEqual([
    ['/out/clip_sheet_2.5-12.5.jpg (640x360, 2x2, 2.500s-12.500s)\n'],
  ]);
  expect(error.mock.calls).toEqual([
    ['[drone-path] generated 2x2 contact sheet (4 tiles)\n'],
  ]);
});

it('forwards --telemetry with --json to include per-tile telemetry snapshots', async () => {
  vi.mocked(resolveFfmpegTools).mockReturnValue({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' });
  vi.mocked(requireFfmpegTools).mockResolvedValue();
  const resultWithTelemetry: ContactSheetResult = {
    ...sampleResult,
    tiles: sampleResult.tiles.map((tile) => ({ ...tile, telemetry: null })),
  };
  vi.mocked(extractContactSheet).mockResolvedValue(resultWithTelemetry);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

  await main(['node', 'drone-path', 'contact-sheet', 'clip.mp4', '--telemetry', '--json']);

  expect(extractContactSheet).toHaveBeenCalledWith('clip.mp4', expect.objectContaining({
    includeTelemetry: true,
  }));
  expect(output.mock.calls).toEqual([[JSON.stringify(resultWithTelemetry) + '\n']]);
  expect(error).not.toHaveBeenCalled();
});

it.each([
  [['clip.mp4', '--telemetry'], '--telemetry requires --json'],
  [['clip.mp4', '--from', '-1'], 'from timestamp must be non-negative'],
  [['clip.mp4', '--to', 'abc'], 'invalid to timestamp'],
  [['clip.mp4', '--cols', '0'], 'expected an integer between 1 and 20 for --cols'],
  [['clip.mp4', '--rows', '21'], 'expected an integer between 1 and 20 for --rows'],
  [['clip.mp4', '--tile-width', '0'], 'expected a positive integer for --tile-width'],
  [['DJI_0001.jpeg'], 'contact-sheet only supports video recordings; photos are already still images'],
])('rejects invalid contact-sheet arguments %j', async (args, message) => {
  const previous = process.exitCode;
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  try {
    await main(['node', 'drone-path', 'contact-sheet', ...args]);
    expect(process.exitCode).toBe(1);
    expect(error.mock.calls).toEqual([[expect.stringContaining(message)]]);
    expect(output).not.toHaveBeenCalled();
  } finally {
    process.exitCode = previous;
  }
});
