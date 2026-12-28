import { Command } from 'commander';
import { isPhoto } from 'drone-path-archive/scanner';

import { extractKeyframes, parseKeyframeSpecs } from 'drone-path-core/keyframes';

import { requiredTools, withInterrupt } from './long-running.js';
import { integerInRange } from './option-parsers.js';
import { formatSharpness } from './sharpness-format.js';

interface ExtractFrameOptions {
  at: string;
  maxWidth?: number;
  outDir?: string;
  sharpness?: boolean;
  ffmpeg?: string;
  ffprobe?: string;
  json?: boolean;
}

export async function runExtractFrame(argv: string[]): Promise<void> {
  const program = new Command('drone-path extract-frame')
    .description('Extract targeted JPEG keyframes and telemetry snapshots from a recording.')
    .exitOverride()
    .argument('<video>', 'recording video file')
    .requiredOption('--at <specs>', 'comma-separated timestamps (s) or frames (fN, frame:N)')
    .option('--max-width <px>', 'maximum output width in pixels, preserving aspect ratio', integerInRange(1, undefined, 'a positive integer for --max-width'))
    .option('--out-dir <dir>', 'output directory (defaults to video directory)')
    .option('--sharpness', 'analyze decoded luminance sharpness for each extracted frame')
    .option('--ffmpeg <path>', 'path to the ffmpeg executable')
    .option('--ffprobe <path>', 'path to the ffprobe executable')
    .option('--json', 'write extracted keyframes JSON array to stdout');

  program.parse(argv, { from: 'user' });
  const [video] = program.args;
  if (isPhoto(video)) {
    throw new Error('extract-frame only supports video recordings; photos are already still images');
  }
  const opts = program.opts<ExtractFrameOptions>();
  const requests = parseKeyframeSpecs(opts.at);

  await withInterrupt('keyframe extraction canceled', async (signal) => {
    const tools = await requiredTools({ ffmpeg: opts.ffmpeg ?? null, ffprobe: opts.ffprobe ?? null }, signal);
    const keyframes = await extractKeyframes(video, {
      at: requests,
      maxWidth: opts.maxWidth,
      outDir: opts.outDir,
      sharpness: opts.sharpness,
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
