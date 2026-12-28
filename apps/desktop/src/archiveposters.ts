import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { isPhoto } from 'drone-path-archive/scanner';
import type { MediaType } from 'drone-path-archive/scanner';
import { errorMessage } from 'drone-path-core/errors';
import { runTool } from 'drone-path-core/exec-tool';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';
import { pathKey } from 'drone-path-core/paths';
import type { ArchiveAvailability } from '#shared/ipc.js';

import { isRegularFileAsync } from './file-status.js';

export const POSTER_ID_RE = /^[a-f0-9]{16,64}$/;
const DEFAULT_MAX_CONCURRENCY = 2;
const PREVIEW_FRAMES = 8;
const PREVIEW_SCALE = 'scale=480:270:force_original_aspect_ratio=increase,crop=480:270,setsar=1';
type ArchiveImage = 'poster' | 'preview';

export interface PosterRegistration {
  path: string;
  mediaType?: MediaType;
  mtimeMs: number | null;
  size: number | null;
  durationSec: number | null;
  availability: ArchiveAvailability;
  seekSec?: number | null;
}

export interface PosterEntry {
  videoPath: string;
  mediaType: MediaType;
  durationSec: number | null;
  availability: ArchiveAvailability;
  seekSec?: number;
}

export interface ArchivePostersOptions {
  cacheDir: string;
  getTools: () => Promise<FfmpegToolPaths>;
  runFfmpeg?: (ffmpegPath: string, args: readonly string[]) => Promise<void>;
  isFile?: (filePath: string) => Promise<boolean>;
  maxConcurrency?: number;
  log?: (message: string) => void;
}

export interface ArchivePosters {
  register(clip: PosterRegistration): string;
  resolvePoster(posterId: string): Promise<string | null>;
  resolvePreview(posterId: string): Promise<string | null>;
}

function normalizeSeekSec(seekSec: number | null | undefined): number | undefined {
  return typeof seekSec === 'number' && Number.isFinite(seekSec) && seekSec >= 0 ? seekSec : undefined;
}

/** Computes a deterministic hex cache key for a clip path, file stats, and optional seek timestamp. */
export function posterIdFor(
  clipPath: string,
  mtimeMs: number | null,
  size: number | null,
  seekSec?: number | null,
): string {
  const normalizedSeek = normalizeSeekSec(seekSec);
  const seekSuffix = normalizedSeek === undefined ? '' : `|seek=${normalizedSeek.toFixed(3)}`;
  const identity = `${pathKey(clipPath)}|${mtimeMs ?? ''}|${size ?? ''}${seekSuffix}`;
  return crypto.createHash('sha256').update(identity, 'utf8').digest('hex').slice(0, 32);
}

async function defaultRunFfmpeg(ffmpegPath: string, args: readonly string[]): Promise<void> {
  await runTool(ffmpegPath, args);
}

function positiveDuration(durationSec: number | null): number {
  return durationSec !== null && Number.isFinite(durationSec) && durationSec > 0 ? durationSec : 0;
}

function posterArgs({ videoPath, durationSec, seekSec }: PosterEntry): string[] {
  const targetSeek = seekSec ?? positiveDuration(durationSec) / 2;
  return [
    ...(targetSeek > 0 ? ['-ss', targetSeek.toFixed(3)] : []),
    '-i', videoPath, '-vf', 'scale=320:-2',
  ];
}

function paddedPreviewArgs(videoPath: string, duration: number): string[] {
  const sampling = duration > 0
    ? `tpad=stop_mode=clone:stop=-1,fps=8/${duration}:start_time=0`
    : 'trim=end_frame=1,tpad=stop_mode=clone:stop=7';
  return ['-i', videoPath, '-map', '0:v:0', '-vf', `${PREVIEW_SCALE},${sampling},tile=8x1`];
}

function seekPreviewArgs(videoPath: string, duration: number): string[] {
  const frames = Array.from({ length: PREVIEW_FRAMES }, (_, index) => index);
  const inputs = frames.flatMap((index) => [
    '-threads', '2', '-ss', (((index + 0.5) / PREVIEW_FRAMES) * duration).toFixed(6), '-i', videoPath,
  ]);
  const filters = frames.map((index) =>
    `[${index}:v:0]trim=end_frame=1,setpts=PTS-STARTPTS,${PREVIEW_SCALE}[f${index}]`,
  );
  filters.push(frames.map((index) => `[f${index}]`).join('') + `hstack=inputs=${PREVIEW_FRAMES}[strip]`);
  return [...inputs, '-filter_complex_threads', '2', '-filter_complex', filters.join(';'), '-map', '[strip]'];
}

/** Lazily extracts and caches Archive thumbnails with bounded concurrency. */
export function createArchivePosters(options: ArchivePostersOptions): ArchivePosters {
  const cacheDir = path.resolve(options.cacheDir);
  const previewDir = path.join(path.dirname(cacheDir), 'previews');
  const isFile = options.isFile ?? isRegularFileAsync;
  const runFfmpeg = options.runFfmpeg ?? defaultRunFfmpeg;
  const maxConcurrency = Math.max(1, Math.floor(options.maxConcurrency ?? DEFAULT_MAX_CONCURRENCY));
  const log = options.log ?? ((): void => {});

  const registry = new Map<string, PosterEntry>();
  const inFlight = new Map<string, Promise<string | null>>();
  const queue: Array<() => void> = [];
  let active = 0;

  function schedule<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const run = () => {
        active += 1;
        task().then(resolve, reject).finally(() => {
          active -= 1;
          const next = queue.shift();
          if (next) next();
        });
      };
      if (active < maxConcurrency) run();
      else queue.push(run);
    });
  }

  async function extractImage(
    kind: ArchiveImage, posterId: string, entry: PosterEntry, cacheFile: string,
  ): Promise<string | null> {
    if (await isFile(cacheFile)) return cacheFile;

    const directory = path.dirname(cacheFile);
    const tmpFile = path.join(directory, `${posterId}.${process.pid}.${Date.now()}.tmp.jpg`);
    try {
      await fs.promises.mkdir(directory, { recursive: true });
      const tools = await options.getTools();
      const runImage = (imageArgs: string[]) => runFfmpeg(tools.ffmpeg, [
        '-hide_banner', '-loglevel', 'error', '-y', ...imageArgs, '-frames:v', '1', '-q:v', '5', tmpFile,
      ]);
      if (kind === 'poster') {
        await runImage(posterArgs(entry));
        if (!(await isFile(tmpFile))) return null;
      } else {
        const duration = positiveDuration(entry.durationSec);
        const hasOutput = async () => ((await fs.promises.stat(tmpFile).catch(() => null))?.size ?? 0) > 0;
        if (duration >= 2) {
          try {
            await runImage(seekPreviewArgs(entry.videoPath, duration));
          } catch {
            await fs.promises.rm(tmpFile, { force: true });
          }
        }
        if (!(await hasOutput())) {
          await runImage(paddedPreviewArgs(entry.videoPath, duration));
          if (!(await hasOutput())) return null;
        }
      }
      await fs.promises.rename(tmpFile, cacheFile);
      return cacheFile;
    } catch (error) {
      log(`${kind} extraction failed for ${posterId}: ${errorMessage(error)}`);
      return null;
    } finally {
      try {
        await fs.promises.rm(tmpFile, { force: true });
      } catch {
        // Best-effort cleanup of the temporary image.
      }
    }
  }

  async function resolveImage(kind: ArchiveImage, posterId: string): Promise<string | null> {
    if (!POSTER_ID_RE.test(posterId)) return null;

    const entry = registry.get(posterId);
    if (entry?.mediaType === 'photo') {
      if (kind === 'preview') return null;
      if (entry.availability === 'offline' || !(await isFile(entry.videoPath))) return null;
      return entry.videoPath;
    }

    const cacheFile = path.join(kind === 'poster' ? cacheDir : previewDir, `${posterId}.jpg`);
    if (await isFile(cacheFile)) return cacheFile;

    if (!entry || entry.availability === 'offline' || !(await isFile(entry.videoPath))) return null;

    const key = `${kind}:${posterId}`;
    const existing = inFlight.get(key);
    if (existing) return existing;

    const pending = schedule(() => extractImage(kind, posterId, entry, cacheFile)).finally(() => {
      inFlight.delete(key);
    });
    inFlight.set(key, pending);
    return pending;
  }

  return {
    register(clip: PosterRegistration): string {
      const id = posterIdFor(clip.path, clip.mtimeMs, clip.size, clip.seekSec);
      const seekSec = normalizeSeekSec(clip.seekSec);
      const mediaType: MediaType = clip.mediaType ?? (isPhoto(clip.path) ? 'photo' : 'video');
      registry.set(id, {
        videoPath: path.resolve(clip.path),
        mediaType,
        durationSec: clip.durationSec,
        availability: clip.availability,
        ...(seekSec !== undefined ? { seekSec } : {}),
      });
      return id;
    },
    resolvePoster: (posterId) => resolveImage('poster', posterId),
    resolvePreview: (posterId) => resolveImage('preview', posterId),
  };
}
