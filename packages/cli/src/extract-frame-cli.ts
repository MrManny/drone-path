import { Command } from 'commander';

import { resolveFfmpegTools } from 'drone-path-core/ffmpeg-tools';
import {
  extractKeyframes,
  parseKeyframeRange,
  parseKeyframeSpecs,
} from 'drone-path-core/keyframes';

import { withInterrupt } from './long-running.js';
import { assertVideoInput } from './media-type.js';
import { integerInRange } from './option-parsers.js';
import { formatSharpness } from './sharpness-format.js';

interface ExtractFrameOptions {
  at?: string;
  range?: string;
  maxWidth?: number;
  outDir?: string;
  sharpness?: boolean;
  ffmpeg?: string;
  ffprobe?: string;
  json?: boolean;
}

// Compatibility shim: extract-frame reads the video directly, so a carried-over `--archive-db`
// is consumed as a no-op; an empty or missing value stays in argv and commander rejects it.
export function stripArchiveDbOption(argv: string[]): { argv: string[]; ignored: boolean } {
  const out: string[] = [];
  let ignored = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--archive-db=') && arg.length > '--archive-db='.length) {
      ignored = true;
      continue;
    }
    // A value of another long option (`--json`) is a malformed invocation and stays
    // rejected; single-dash paths like `-backup.sqlite` are values, as in archive commands.
    if (arg === '--archive-db' && i + 1 < argv.length && argv[i + 1] !== '' && !argv[i + 1].startsWith('--')) {
      ignored = true;
      i++;
      continue;
    }
    out.push(arg);
  }
  return { argv: out, ignored };
}

export async function runExtractFrame(argv: string[]): Promise<void> {
  const stripped = stripArchiveDbOption(argv);
  argv = stripped.argv;
  if (stripped.ignored) {
    process.stderr.write(
      '[drone-path] WARNING: ignoring --archive-db; extract-frame reads the video directly and does not use the archive database\n',
    );
  }
  const program = new Command('drone-path extract-frame')
    .description('Extract targeted JPEG keyframes and telemetry snapshots from a recording.')
    .exitOverride()
    .argument('<video>', 'recording video file')
    .option('--at <specs>', 'comma-separated timestamps (s) or frames (fN, frame:N)')
    .option('--range <start-end@step>', 'uniform time range in seconds (for example 10-20@0.5)')
    .option('--max-width <px>', 'maximum output width in pixels, preserving aspect ratio', integerInRange(1, undefined, 'a positive integer for --max-width'))
    .option('--out-dir <dir>', 'output directory (defaults to video directory)')
    .option('--sharpness', 'analyze decoded luminance sharpness for each extracted frame')
    .option('--ffmpeg <path>', 'path to the ffmpeg executable')
    .option('--ffprobe <path>', 'path to the ffprobe executable')
    .option('--json', 'write extracted keyframes JSON array to stdout');

  program.parse(argv, { from: 'user' });
  const [video] = program.args;
  assertVideoInput('extract-frame', video, 'still-image');
  const opts = program.opts<ExtractFrameOptions>();
  if (opts.at !== undefined && opts.range !== undefined) {
    throw new Error('specify either --at or --range, not both');
  }
  if (opts.at === undefined && opts.range === undefined) {
    throw new Error('either --at or --range is required');
  }
  const target = opts.at !== undefined
    ? { at: parseKeyframeSpecs(opts.at) }
    : { range: parseKeyframeRange(opts.range as string) };

  await withInterrupt('keyframe extraction canceled', async (signal) => {
    const tools = resolveFfmpegTools({ ffmpeg: opts.ffmpeg ?? null, ffprobe: opts.ffprobe ?? null });
    const keyframes = await extractKeyframes(video, {
      ...target,
      maxWidth: opts.maxWidth,
      outDir: opts.outDir,
      sharpness: opts.sharpness,
      includeTelemetry: Boolean(opts.json),
      tools,
      signal,
    });
    if (opts.json) {
      process.stdout.write(JSON.stringify(keyframes) + '\n');
      return;
    }
    for (const kf of keyframes) {
      const sharpnessSuffix = kf.sharpness
        ? `, ${formatSharpness(kf.sharpness.sharpnessScore, kf.sharpness.edgeCoverage)}`
        : '';
      process.stdout.write(
        `${kf.path} (frame ${kf.frame}, ${kf.tSec.toFixed(3)}s, ${kf.width}x${kf.height}${sharpnessSuffix})\n`,
      );
    }
    process.stderr.write(`[drone-path] extracted ${keyframes.length} keyframe(s)\n`);
  });
}
