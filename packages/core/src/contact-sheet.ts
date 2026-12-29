import fs from 'node:fs';
import path from 'node:path';

import { runTool } from './exec-tool.js';
import { probeVideo } from './ffmpeg.js';
import type { VideoProbe } from './ffmpeg.js';
import type { FfmpegToolPaths } from './ffmpeg-tools.js';
import { timeAt } from './frametime.js';
import { loadTelemetrySnapshotLookup } from './telemetry-snapshot.js';
import type { SnapshotLookup, TelemetrySnapshot } from './telemetry-snapshot.js';

export type { TelemetrySnapshot } from './telemetry-snapshot.js';

export const DEFAULT_CONTACT_SHEET_COLS = 4;
export const DEFAULT_CONTACT_SHEET_ROWS = 3;
export const DEFAULT_CONTACT_SHEET_TILE_WIDTH = 480;
export const MAX_CONTACT_SHEET_GRID_SIDE = 20;
export const MAX_CONTACT_SHEET_TILES = 100;

export interface ContactSheetTile {
  index: number;
  row: number;
  col: number;
  tSec: number;
  frame: number;
  telemetry?: TelemetrySnapshot | null;
}

export interface ContactSheetResult {
  videoPath: string;
  path: string;
  width: number;
  height: number;
  cols: number;
  rows: number;
  fromSec: number;
  toSec: number;
  tiles: ContactSheetTile[];
}

export interface ExtractContactSheetOptions {
  fromSec?: number;
  toSec?: number;
  cols?: number;
  rows?: number;
  tileWidth?: number;
  timestamps?: boolean;
  /** When true, load clip telemetry once and attach nearest snapshot per tile. Defaults to false. */
  includeTelemetry?: boolean;
  outPath?: string;
  /** Optional hook to validate or canonicalize the resolved output path before writing. */
  validateOutPath?: (outPath: string) => string | void;
  tools: FfmpegToolPaths;
  signal?: AbortSignal;
}

export function parseContactSheetTime(token: string, label = 'timestamp'): number {
  const trimmed = token.trim();
  if (trimmed === '') {
    throw new Error(`${label} must not be empty`);
  }
  const raw = trimmed.endsWith('s') || trimmed.endsWith('S') ? trimmed.slice(0, -1) : trimmed;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/u.test(raw)) {
    throw new Error(`invalid ${label}: ${token}`);
  }
  const tSec = Number(raw);
  if (!Number.isFinite(tSec) || tSec < 0) {
    throw new Error(`${label} must be non-negative: ${token}`);
  }
  return tSec;
}

export function formatTimestampLabel(tSec: number): string {
  const totalTenths = Math.max(0, Math.round(tSec * 10));
  const tenths = totalTenths % 10;
  const totalSec = Math.floor(totalTenths / 10);
  const secs = totalSec % 60;
  const totalMin = Math.floor(totalSec / 60);
  if (totalMin >= 60) {
    const hours = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
  }
  return `${String(totalMin).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function escapeDrawtext(text: string): string {
  return text.replace(/\\/gu, '\\\\').replace(/:/gu, '\\:').replace(/'/gu, "\\'");
}

function maxDurationOf(probe: VideoProbe): number {
  return Number.isFinite(probe.durationSec) && probe.durationSec >= 0
    ? probe.durationSec
    : timeAt(probe.frames, probe.fps.value);
}

function formatRangeBound(sec: number): string {
  return String(Number(sec.toFixed(3)));
}

export function defaultContactSheetPath(
  videoPath: string,
  range?: { fromSec: number; toSec: number },
): string {
  const dir = path.dirname(videoPath);
  const stem = path.basename(videoPath, path.extname(videoPath));
  if (range) {
    return path.join(
      dir,
      `${stem}_sheet_${formatRangeBound(range.fromSec)}-${formatRangeBound(range.toSec)}.jpg`,
    );
  }
  return path.join(dir, `${stem}_sheet.jpg`);
}

function resolveTileHeight(probe: VideoProbe, tileWidth: number): number {
  if (probe.width <= 0 || probe.height <= 0) {
    throw new Error('video stream has invalid dimensions');
  }
  // FFmpeg auto-rotates display-rotated streams before applying scale, so use
  // the post-rotation display dimensions to avoid stretching portrait tiles.
  const quarterTurn = Math.abs(Math.round(probe.rotationDeg ?? 0)) % 180 === 90;
  const displayWidth = quarterTurn ? probe.height : probe.width;
  const displayHeight = quarterTurn ? probe.width : probe.height;
  // YUV420 JPEG encoders expect even heights; match the exact even height so
  // reported sheet dimensions match what ffmpeg writes.
  const rawHeight = (displayHeight * tileWidth) / displayWidth;
  return displayHeight === 1 ? 1 : Math.max(2, Math.round(rawHeight / 2) * 2);
}

function validateGridAndOptions(options: ExtractContactSheetOptions): {
  cols: number;
  rows: number;
  tileWidth: number;
  timestamps: boolean;
} {
  const cols = options.cols ?? DEFAULT_CONTACT_SHEET_COLS;
  const rows = options.rows ?? DEFAULT_CONTACT_SHEET_ROWS;
  const tileWidth = options.tileWidth ?? DEFAULT_CONTACT_SHEET_TILE_WIDTH;
  const timestamps = options.timestamps ?? true;

  if (!Number.isInteger(cols) || cols < 1 || cols > MAX_CONTACT_SHEET_GRID_SIDE) {
    throw new Error(`cols must be an integer between 1 and ${MAX_CONTACT_SHEET_GRID_SIDE}`);
  }
  if (!Number.isInteger(rows) || rows < 1 || rows > MAX_CONTACT_SHEET_GRID_SIDE) {
    throw new Error(`rows must be an integer between 1 and ${MAX_CONTACT_SHEET_GRID_SIDE}`);
  }
  if (cols * rows > MAX_CONTACT_SHEET_TILES) {
    throw new Error(`grid size ${cols}x${rows} exceeds maximum of ${MAX_CONTACT_SHEET_TILES} tiles`);
  }
  if (!Number.isInteger(tileWidth) || tileWidth < 1) {
    throw new Error('tile-width must be a positive integer');
  }
  if (options.fromSec !== undefined && (!Number.isFinite(options.fromSec) || options.fromSec < 0)) {
    throw new Error(`from timestamp must be non-negative: ${options.fromSec}`);
  }
  if (options.toSec !== undefined && (!Number.isFinite(options.toSec) || options.toSec < 0)) {
    throw new Error(`to timestamp must be non-negative: ${options.toSec}`);
  }
  if (
    options.fromSec !== undefined &&
    options.toSec !== undefined &&
    options.fromSec >= options.toSec
  ) {
    throw new Error(
      `contact sheet range is invalid: from (${options.fromSec}s) must be less than to (${options.toSec}s)`,
    );
  }
  return { cols, rows, tileWidth, timestamps };
}

function resolveRange(
  fromSec: number | undefined,
  toSec: number | undefined,
  maxDurationSec: number,
): { fromSec: number; toSec: number; hasExplicitRange: boolean } {
  if (fromSec !== undefined && fromSec > maxDurationSec) {
    throw new Error(`from timestamp ${fromSec}s is out of range [0, ${maxDurationSec}]`);
  }
  if (toSec !== undefined && toSec > maxDurationSec) {
    throw new Error(`to timestamp ${toSec}s is out of range [0, ${maxDurationSec}]`);
  }
  const hasExplicitRange = fromSec !== undefined || toSec !== undefined;
  const resolvedFrom = fromSec ?? 0;
  const resolvedTo = toSec ?? maxDurationSec;
  if (hasExplicitRange && resolvedFrom >= resolvedTo) {
    throw new Error(
      `contact sheet range is invalid: from (${resolvedFrom}s) must be less than to (${resolvedTo}s)`,
    );
  }
  return { fromSec: resolvedFrom, toSec: resolvedTo, hasExplicitRange };
}

export function planContactSheetTiles(
  probe: VideoProbe,
  cols: number,
  rows: number,
  fromSec: number,
  toSec: number,
): ContactSheetTile[] {
  const maxDurationSec = maxDurationOf(probe);
  const count = cols * rows;
  const span = toSec - fromSec;
  const tiles: ContactSheetTile[] = [];

  for (let index = 0; index < count; index++) {
    const row = Math.floor(index / cols);
    const col = index % cols;
    const rawSec = fromSec + ((index + 0.5) / count) * span;
    let frame: number;
    let tSec: number;
    if (probe.frames > 0 && probe.fps.value > 0) {
      // Snap to an existing frame index first, then floor its timestamp to ms so
      // ffmpeg's -ss (first frame with PTS >= tSec) lands on that exact frame and
      // never seeks past the final frame on short clips.
      frame = Math.min(probe.frames - 1, Math.max(0, Math.round(rawSec * probe.fps.value)));
      const frameSec = timeAt(frame, probe.fps.value);
      tSec = Math.min(maxDurationSec, Math.max(0, Math.floor(frameSec * 1000) / 1000));
    } else {
      frame = 0;
      tSec = Math.min(maxDurationSec, Math.max(0, Math.round(rawSec * 1000) / 1000));
    }
    tiles.push({ index, row, col, tSec, frame });
  }
  return tiles;
}

export function buildContactSheetFfmpegArgs(params: {
  videoPath: string;
  outPath: string;
  tiles: readonly ContactSheetTile[];
  tileWidth: number;
  tileHeight: number;
  timestamps: boolean;
}): string[] {
  const { videoPath, outPath, tiles, tileWidth, tileHeight, timestamps } = params;
  const args: string[] = ['-v', 'error', '-y'];

  // Fast input seeking per tile: -ss before -i avoids decoding preceding GOPs.
  for (const tile of tiles) {
    args.push('-ss', tile.tSec.toFixed(3), '-i', videoPath);
  }

  const fontSize = Math.max(12, Math.min(28, Math.round(tileWidth * 0.038)));
  const stages: string[] = [];

  for (let i = 0; i < tiles.length; i++) {
    const tile = tiles[i];
    const filters = [
      'trim=end_frame=1',
      'setpts=PTS-STARTPTS',
      `scale=${tileWidth}:${tileHeight}`,
    ];
    if (timestamps) {
      const label = escapeDrawtext(formatTimestampLabel(tile.tSec));
      filters.push(
        `drawtext=text='${label}':x=8:y=h-th-8:fontsize=${fontSize}:fontcolor=white@0.92:box=1:boxcolor=black@0.55:boxborderw=4`,
      );
    }
    stages.push(`[${i}:v]${filters.join(',')}[t${i}]`);
  }

  let outputPad = '[t0]';
  if (tiles.length > 1) {
    const inputs = tiles.map((_, i) => `[t${i}]`).join('');
    const layout = tiles
      .map((tile) => `${tile.col * tileWidth}_${tile.row * tileHeight}`)
      .join('|');
    stages.push(`${inputs}xstack=inputs=${tiles.length}:layout=${layout}[out]`);
    outputPad = '[out]';
  }

  // Use -f mjpeg so ffmpeg writes a single JPEG to the exact literal path
  // instead of letting image2 expand %d-style sequence patterns in outPath.
  args.push(
    '-filter_complex',
    stages.join(';'),
    '-map',
    outputPad,
    '-frames:v',
    '1',
    '-q:v',
    '3',
    '-f',
    'mjpeg',
    outPath,
  );
  return args;
}

function entryExists(targetPath: string): boolean {
  try {
    fs.lstatSync(targetPath);
    return true;
  } catch {
    return false;
  }
}

export async function extractContactSheet(
  videoPath: string,
  options: ExtractContactSheetOptions,
): Promise<ContactSheetResult> {
  const { cols, rows, tileWidth, timestamps } = validateGridAndOptions(options);
  options.signal?.throwIfAborted();

  const probe = await probeVideo(options.tools, videoPath, undefined, options.signal);
  const maxDurationSec = maxDurationOf(probe);
  const { fromSec, toSec, hasExplicitRange } = resolveRange(
    options.fromSec,
    options.toSec,
    maxDurationSec,
  );
  const tileHeight = resolveTileHeight(probe, tileWidth);
  const tiles = planContactSheetTiles(probe, cols, rows, fromSec, toSec);

  const rawOutPath =
    options.outPath ??
    defaultContactSheetPath(videoPath, hasExplicitRange ? { fromSec, toSec } : undefined);
  const outPath = options.validateOutPath?.(rawOutPath) ?? rawOutPath;
  const existedBefore = entryExists(outPath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const ffmpegArgs = buildContactSheetFfmpegArgs({
    videoPath,
    outPath,
    tiles,
    tileWidth,
    tileHeight,
    timestamps,
  });

  options.signal?.throwIfAborted();

  const poolController = new AbortController();
  const workerSignal = options.signal
    ? AbortSignal.any([options.signal, poolController.signal])
    : poolController.signal;
  let hasError = false;
  let firstError: unknown = null;
  const recordError = (err: unknown): void => {
    if (!hasError) {
      hasError = true;
      firstError = err;
      poolController.abort();
    }
  };

  let snapshotAt: SnapshotLookup | undefined;
  const telemetryTask = options.includeTelemetry
    ? loadTelemetrySnapshotLookup(options.tools, videoPath, probe, workerSignal).then(
        (lookup) => {
          snapshotAt = lookup;
        },
        (err: unknown) => {
          recordError(err);
        },
      )
    : Promise.resolve();

  const ffmpegTask = runTool(options.tools.ffmpeg, ffmpegArgs, { signal: workerSignal }).catch(
    (e: unknown) => {
      if (options.signal?.aborted || poolController.signal.aborted) {
        recordError(e);
        return;
      }
      recordError(
        new Error(`ffmpeg failed while generating contact sheet for ${path.basename(videoPath)}`, {
          cause: e,
        }),
      );
    },
  );

  await Promise.all([telemetryTask, ffmpegTask]);

  if (hasError || options.signal?.aborted) {
    if (!existedBefore) {
      try {
        fs.rmSync(outPath, { force: true });
      } catch {
        // Best-effort cleanup of newly created contact sheet on failure or cancellation.
      }
    }
    if (options.signal?.aborted) {
      throw options.signal.reason ?? firstError;
    }
    throw firstError;
  }
  options.signal?.throwIfAborted();

  if (!fs.existsSync(outPath) || fs.statSync(outPath).size === 0) {
    if (!existedBefore) {
      try {
        fs.rmSync(outPath, { force: true });
      } catch {
        // Best-effort cleanup of empty sheet file.
      }
    }
    throw new Error(`ffmpeg did not produce a contact sheet for ${path.basename(videoPath)}`);
  }

  const finalTiles: ContactSheetTile[] = snapshotAt
    ? tiles.map((tile) => ({ ...tile, telemetry: snapshotAt!(tile.tSec, tile.frame) }))
    : tiles;

  return {
    videoPath,
    path: outPath,
    width: tileWidth * cols,
    height: tileHeight * rows,
    cols,
    rows,
    fromSec,
    toSec,
    tiles: finalTiles,
  };
}
