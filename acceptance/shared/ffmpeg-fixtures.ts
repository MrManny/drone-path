import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { requireFfmpegTools } from 'drone-path-core/ffmpeg';
import { resolveFfmpegTools } from 'drone-path-core/ffmpeg-tools';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';

export interface TemplateClipSpec {
  fps: number;
  durationSec: number;
  creationTime: string;
}

/** Resolves FFmpeg and FFprobe the way the CLI does, failing when either is unavailable. */
export async function requireAcceptanceFfmpegTools(): Promise<FfmpegToolPaths> {
  const tools = resolveFfmpegTools({ ffmpeg: null, ffprobe: null });
  await requireFfmpegTools(tools);
  return tools;
}

/** Encodes a tiny solid-color H.264 clip that fixtures can extend with embedded telemetry. */
export function writeTemplateClip(tools: FfmpegToolPaths, outPath: string, spec: TemplateClipSpec): void {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  // Without +faststart FFmpeg writes moov last, which withCamMetaTrack relies on.
  execFileSync(tools.ffmpeg, [
    '-y', '-v', 'error',
    '-f', 'lavfi', '-i', `color=c=0x1e293b:s=64x64:r=${spec.fps}:d=${spec.durationSec}`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-metadata', `creation_time=${spec.creationTime}`,
    outPath,
  ], { stdio: 'pipe' });
}
