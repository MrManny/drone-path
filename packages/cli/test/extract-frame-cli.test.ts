import { afterEach, expect, it, vi } from 'vitest';

import { requireFfmpegTools } from 'drone-path-core/ffmpeg';
import { resolveFfmpegTools } from 'drone-path-core/ffmpeg-tools';
import { extractKeyframes } from 'drone-path-core/keyframes';
import type { ExtractedKeyframe } from 'drone-path-core/keyframes';

import { main } from '../src/cli.js';

vi.mock('drone-path-core/ffmpeg', { spy: true });
vi.mock('drone-path-core/ffmpeg-tools', { spy: true });
vi.mock('drone-path-core/keyframes', { spy: true });

afterEach(() => vi.restoreAllMocks());

const sampleResult: ExtractedKeyframe[] = [
  {
    path: '/out/clip_f75_2500ms.jpg',
    tSec: 2.5,
    frame: 75,
    width: 640,
    height: 360,
    telemetry: {
      lat: 46.6,
      lon: 14.2,
      altRelM: 12.5,
      altAbsM: 312.5,
      speedMps: 4.2,
      headingDeg: 180,
      gimbalPitchDeg: -20,
      gimbalYawDeg: 0,
      iso: 100,
      shutterTime: 0.002,
    },
  },
];

it('routes extract-frame with --json and writes only the JSON array to stdout', async () => {
  const tools = { ffmpeg: '/custom/ffmpeg', ffprobe: '/custom/ffprobe' };
  vi.mocked(resolveFfmpegTools).mockReturnValue(tools);
  vi.mocked(requireFfmpegTools).mockResolvedValue();
  vi.mocked(extractKeyframes).mockResolvedValue(sampleResult);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

  await main([
    'node', 'drone-path', 'extract-frame', 'clip.mp4',
    '--at', '2.5,f90', '--max-width', '640', '--out-dir', '/out',
    '--ffmpeg', '/custom/ffmpeg', '--ffprobe', '/custom/ffprobe', '--json',
  ]);

  expect(resolveFfmpegTools).toHaveBeenCalledWith({
    ffmpeg: '/custom/ffmpeg',
    ffprobe: '/custom/ffprobe',
  });
  expect(requireFfmpegTools).not.toHaveBeenCalled();
  expect(extractKeyframes).toHaveBeenCalledWith('clip.mp4', expect.objectContaining({
    at: [
      { kind: 'time', tSec: 2.5 },
      { kind: 'frame', frame: 90 },
    ],
    maxWidth: 640,
    outDir: '/out',
    includeTelemetry: true,
    tools,
  }));
  expect(output.mock.calls).toEqual([[JSON.stringify(sampleResult) + '\n']]);
  expect(error).not.toHaveBeenCalled();
});

it('writes concise keyframe lines to stdout and summary to stderr in text mode', async () => {
  vi.mocked(resolveFfmpegTools).mockReturnValue({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' });
  vi.mocked(requireFfmpegTools).mockResolvedValue();
  vi.mocked(extractKeyframes).mockResolvedValue(sampleResult);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

  await main(['node', 'drone-path', 'extract-frame', 'clip.mp4', '--at', '2.5']);

  expect(requireFfmpegTools).not.toHaveBeenCalled();
  expect(extractKeyframes).toHaveBeenCalledWith('clip.mp4', expect.objectContaining({
    includeTelemetry: false,
  }));
  expect(output.mock.calls).toEqual([
    ['/out/clip_f75_2500ms.jpg (frame 75, 2.500s, 640x360)\n'],
  ]);
  expect(error.mock.calls).toEqual([
    ['[drone-path] extracted 1 keyframe(s)\n'],
  ]);
});

it('forwards --sharpness and formats sharpness info in text mode when present', async () => {
  const withSharpness: ExtractedKeyframe[] = [
    {
      ...sampleResult[0],
      sharpness: {
        sharpnessScore: 66.67,
        edgeCoverage: 0.05,
        analyzer: { method: 'ffmpeg-blurdetect', version: '1' },
      },
    },
    {
      path: '/out/clip_f90_3000ms.jpg',
      tSec: 3,
      frame: 90,
      width: 640,
      height: 360,
      telemetry: null,
      sharpness: {
        sharpnessScore: null,
        edgeCoverage: 0.0005,
        analyzer: { method: 'ffmpeg-blurdetect', version: '1' },
      },
    },
  ];
  vi.mocked(resolveFfmpegTools).mockReturnValue({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' });
  vi.mocked(requireFfmpegTools).mockResolvedValue();
  vi.mocked(extractKeyframes).mockResolvedValue(withSharpness);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

  await main([
    'node', 'drone-path', 'extract-frame', 'clip.mp4',
    '--at', '2.5,f90', '--sharpness',
  ]);

  expect(extractKeyframes).toHaveBeenCalledWith(
    'clip.mp4',
    expect.objectContaining({ sharpness: true }),
  );
  expect(output.mock.calls).toEqual([
    ['/out/clip_f75_2500ms.jpg (frame 75, 2.500s, 640x360, sharpness 66.67 (edge coverage 5.00%))\n'],
    ['/out/clip_f90_3000ms.jpg (frame 90, 3.000s, 640x360, sharpness n/a (edge coverage 0.05%))\n'],
  ]);
  expect(error.mock.calls).toEqual([
    ['[drone-path] extracted 2 keyframe(s)\n'],
  ]);
});

it('forwards --sharpness in --json mode without altering JSON payload structure', async () => {
  const withSharpness: ExtractedKeyframe[] = [
    {
      ...sampleResult[0],
      sharpness: {
        sharpnessScore: 50,
        edgeCoverage: 0.04,
        analyzer: { method: 'ffmpeg-blurdetect', version: '1' },
      },
    },
  ];
  vi.mocked(resolveFfmpegTools).mockReturnValue({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' });
  vi.mocked(requireFfmpegTools).mockResolvedValue();
  vi.mocked(extractKeyframes).mockResolvedValue(withSharpness);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

  await main([
    'node', 'drone-path', 'extract-frame', 'clip.mp4',
    '--at', '2.5', '--sharpness', '--json',
  ]);

  expect(extractKeyframes).toHaveBeenCalledWith(
    'clip.mp4',
    expect.objectContaining({ sharpness: true }),
  );
  expect(output.mock.calls).toEqual([[JSON.stringify(withSharpness) + '\n']]);
  expect(error).not.toHaveBeenCalled();
});

it.each([
  [['--archive-db', '/tmp/archive.sqlite']],
  [['--archive-db=/tmp/archive.sqlite']],
  [['--archive-db', '-backup.sqlite']],
])('ignores a carried-over %j with one stderr warning and parseable stdout', async (spelling) => {
  vi.mocked(resolveFfmpegTools).mockReturnValue({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' });
  vi.mocked(requireFfmpegTools).mockResolvedValue();
  vi.mocked(extractKeyframes).mockResolvedValue(sampleResult);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

  await main([
    'node', 'drone-path', 'extract-frame', 'clip.mp4',
    '--at', '2.5', '--json', ...spelling,
  ]);

  expect(output.mock.calls).toEqual([[JSON.stringify(sampleResult) + '\n']]);
  expect(JSON.parse(output.mock.calls[0][0] as string)).toEqual(JSON.parse(JSON.stringify(sampleResult)));
  expect(error.mock.calls).toEqual([
    ['[drone-path] WARNING: ignoring --archive-db; extract-frame reads the video directly and does not use the archive database\n'],
  ]);
});

it('warns in text mode as well when --archive-db is carried over', async () => {
  vi.mocked(resolveFfmpegTools).mockReturnValue({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' });
  vi.mocked(requireFfmpegTools).mockResolvedValue();
  vi.mocked(extractKeyframes).mockResolvedValue(sampleResult);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

  await main([
    'node', 'drone-path', 'extract-frame', 'clip.mp4',
    '--at', '2.5', '--archive-db', '/tmp/archive.sqlite',
  ]);

  expect(output.mock.calls).toEqual([
    ['/out/clip_f75_2500ms.jpg (frame 75, 2.500s, 640x360)\n'],
  ]);
  expect(error.mock.calls).toEqual([
    ['[drone-path] WARNING: ignoring --archive-db; extract-frame reads the video directly and does not use the archive database\n'],
    ['[drone-path] extracted 1 keyframe(s)\n'],
  ]);
});

it('routes extract-frame with --range and --json', async () => {
  const tools = { ffmpeg: '/custom/ffmpeg', ffprobe: '/custom/ffprobe' };
  vi.mocked(resolveFfmpegTools).mockReturnValue(tools);
  vi.mocked(requireFfmpegTools).mockResolvedValue();
  vi.mocked(extractKeyframes).mockResolvedValue(sampleResult);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

  await main([
    'node', 'drone-path', 'extract-frame', 'clip.mp4',
    '--range', '0-2s@0.5', '--out-dir', '/out', '--json',
  ]);

  expect(extractKeyframes).toHaveBeenCalledWith('clip.mp4', expect.objectContaining({
    range: { startSec: 0, endSec: 2, stepSec: 0.5 },
    outDir: '/out',
    includeTelemetry: true,
  }));
  expect(output.mock.calls).toEqual([[JSON.stringify(sampleResult) + '\n']]);
  expect(error).not.toHaveBeenCalled();
});

it.each([
  [['clip.mp4'], 'either --at or --range is required'],
  [['clip.mp4', '--at', '1', '--range', '0-2@1'], 'specify either --at or --range, not both'],
  [['clip.mp4', '--range', '10-5@1'], 'keyframe range end (5s) must be at or after start (10s)'],
  [['clip.mp4', '--range', 'bad'], 'invalid keyframe range: bad'],
  [['clip.mp4', '--at', '2.5', '--archive-db'], 'unknown option'],
  [['clip.mp4', '--at', '2.5', '--archive-db', '--json'], 'unknown option'],
  [['clip.mp4', '--at', '2.5', '--archive-db', ''], 'unknown option'],
  [['clip.mp4', '--at', '2.5', '--archive-db='], 'unknown option'],
  [['clip.mp4', '--at', '2.5', '--unknown'], 'unknown option'],
  [['clip.mp4', '--at', '2.5', '--max-width', '0'], 'expected a positive integer for --max-width'],
  [['clip.mp4', '--at', '2.5', '--max-width', '12px'], 'expected a positive integer for --max-width'],
  [['clip.mp4', '--at', '-5'], 'keyframe timestamp must be non-negative'],
  [['DJI_0001.JPG', '--at', '0'], 'extract-frame only supports video recordings; photos are already still images'],
])('rejects invalid extract-frame arguments %j', async (args, message) => {
  const previous = process.exitCode;
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  try {
    await main(['node', 'drone-path', 'extract-frame', ...args]);
    expect(process.exitCode).toBe(1);
    expect(error.mock.calls).toEqual([[expect.stringContaining(message)]]);
    expect(output).not.toHaveBeenCalled();
  } finally {
    process.exitCode = previous;
  }
});
