import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { requireFfmpegTools } from 'drone-path-core/ffmpeg';
import { resolveFfmpegTools } from 'drone-path-core/ffmpeg-tools';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';

import { dvtmPositionPacket, withCamMetaTrack } from '../shared/cammeta-mp4.js';
import type { CamMetaPacketSpec } from '../shared/cammeta-mp4.js';
import { resolveRoute } from '../shared/locations.js';
import { SEEDED_BASE_TIME_MS, SEEDED_FPS } from '../shared/seeded-timeline.js';
import { buildSrtText } from '../shared/srt.js';

export type CamMetaContent = { route: string } | 'without-gps-fixes' | null;
export type SrtContent = { route: string } | 'without-cues';

const CLIP_DURATION_SEC = 3;

function camMetaPackets(content: Exclude<CamMetaContent, null>): CamMetaPacketSpec[] {
  if (content === 'without-gps-fixes') {
    return [0, 1, 2].map((tSec) => ({ tSec, payload: dvtmPositionPacket({ lat: 0, lon: 0 }) }));
  }
  return resolveRoute(content.route).map((point) => ({ tSec: point.tSec, payload: dvtmPositionPacket(point) }));
}

/** Writes small real MP4 recordings and SRT sidecars for the archive scanner to read. */
export class RecordingMediaFolder {
  private tools: FfmpegToolPaths | null = null;
  private templatePath: string | null = null;

  constructor(readonly dir: string, private readonly scratchDir: string) {}

  async addRecording(recording: string, camMeta: CamMetaContent): Promise<string> {
    fs.mkdirSync(this.dir, { recursive: true });
    const filePath = path.join(this.dir, recording);
    const template = fs.readFileSync(await this.template());
    const media = camMeta === null
      ? template
      : withCamMetaTrack(template, camMetaPackets(camMeta), CLIP_DURATION_SEC);
    fs.writeFileSync(filePath, media);
    return filePath;
  }

  addSrtSidecar(recording: string, content: SrtContent): string {
    const filePath = path.join(this.dir, recording);
    if (!fs.existsSync(filePath)) throw new Error(`unknown fixture recording '${recording}'`);
    const srtPath = filePath.replace(/\.mp4$/i, '.srt');
    const text = content === 'without-cues' ? '' : buildSrtText(resolveRoute(content.route), SEEDED_BASE_TIME_MS, true);
    fs.writeFileSync(srtPath, text, 'utf8');
    return srtPath;
  }

  private async template(): Promise<string> {
    if (this.templatePath !== null) return this.templatePath;
    const tools = await this.requireTools();
    fs.mkdirSync(this.scratchDir, { recursive: true });
    const templatePath = path.join(this.scratchDir, '_template.mp4');
    // Without +faststart FFmpeg writes moov last, which withCamMetaTrack relies on.
    execFileSync(tools.ffmpeg, [
      '-y', '-v', 'error',
      '-f', 'lavfi', '-i', `color=c=0x1e293b:s=64x64:r=${SEEDED_FPS}:d=${CLIP_DURATION_SEC}`,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-metadata', `creation_time=${new Date(SEEDED_BASE_TIME_MS).toISOString()}`,
      templatePath,
    ], { stdio: 'pipe' });
    this.templatePath = templatePath;
    return templatePath;
  }

  private async requireTools(): Promise<FfmpegToolPaths> {
    if (this.tools === null) {
      const tools = resolveFfmpegTools({ ffmpeg: null, ffprobe: null });
      await requireFfmpegTools(tools);
      this.tools = tools;
    }
    return this.tools;
  }
}
