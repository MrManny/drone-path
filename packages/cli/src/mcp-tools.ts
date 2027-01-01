import fs from 'node:fs';
import path from 'node:path';

import type { McpServer as SdkMcpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { indexedClipPathCandidates } from 'drone-path-archive/clip-lookup';
import { segmentToMarkerRange, serializeMarkers } from 'drone-path-archive/export';
import { scanArchive } from 'drone-path-archive/indexed-scan';
import { SHOTS_AT_POINT_SORTS } from 'drone-path-archive/point-shots';
import {
  ARCHIVE_AVAILABILITIES,
  DEFAULT_RADIUS_M,
  findShotsAtPoint,
  listArchiveClipOverviews,
  listArchiveFlightOverviews,
  listArchiveSegments,
  nearArchive,
  parseDateBound,
  readArchiveClipTags,
  readArchiveVideos,
  updateArchiveClipTags,
} from 'drone-path-archive/query';
import type { ListFilters } from 'drone-path-archive/query';
import { isPhoto, summarizePhotoTelemetry } from 'drone-path-archive/scanner';
import type { ScanStatus } from 'drone-path-archive/scanner';
import type { ArchiveStore } from 'drone-path-archive/store';
import {
  MAX_SHARPNESS_QUERY_LIMIT,
  analyzeArchiveSharpness,
  exportArchiveSharpnessNdjson,
  getArchiveSharpness,
} from 'drone-path-archive/sharpness';
import type { ArchiveSharpnessRun } from 'drone-path-archive/sharpness';
import { parseArchiveTags } from 'drone-path-archive/tags';
import {
  MAX_CONTACT_SHEET_GRID_SIDE,
  extractContactSheet,
} from 'drone-path-core/contact-sheet';
import { errorMessage, isNoTelemetryError } from 'drone-path-core/errors';
import { probeVideo } from 'drone-path-core/ffmpeg';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';
import type { Fps } from 'drone-path-core/frametime';
import {
  extractKeyframes,
  parseKeyframeRange,
  parseKeyframeSpecs,
} from 'drone-path-core/keyframes';
import type { KeyframeRange, KeyframeRequest } from 'drone-path-core/keyframes';
import { MARKER_ITEM_SHAPE, markerFormatOf } from 'drone-path-core/nle-markers';
import type { MarkerRange } from 'drone-path-core/nle-markers';
import { readPhotoTelemetry } from 'drone-path-core/photo-telemetry';
import { SHOT_TYPES, segmentFlightShots } from 'drone-path-core/shot-segmentation';
import { loadTelemetrySamples } from 'drone-path-core/telemetry';
import {
  absoluteAltitudeM,
  computeTelemetryIfFixed,
  countTelemetryFixes,
} from 'drone-path-core/telemetry-math';
import { telemetrySummary } from 'drone-path-core/telemetry-summary';
import type { TrackRecord } from 'drone-path-core/track';
import {
  CODEC_VALUES,
  ENCODER_PRESET_VALUES,
  HEADING_FORMAT_VALUES,
  HUD_POSITION_VALUES,
  HUD_SCALE_MAX,
  HUD_SCALE_MIN,
  MAP_STYLE_VALUES,
  QUALITY_VALUES,
  RETIRED_OPTIONS,
  RETIRED_OPTION_HELP,
  asTrailColor,
  parseHud,
  retiredOptionWarning,
} from 'drone-path-engine/config';
import type { ConfigOverrides, RenderConfig } from 'drone-path-engine/config';
import { resolveConfig } from 'drone-path-engine/configfile';
import type { LogFn } from 'drone-path-engine/logging';
import { planOutputs } from 'drone-path-engine/pipeline';
import type { RecordingSummary, runBatch } from 'drone-path-engine/pipeline';
import { collectRecordings } from 'drone-path-engine/recordings';

import {
  assertNotArchiveDb,
  assertPathInAllowedRoots,
  assertWritablePathInAllowedRoots,
  createAllowedRootsFilter,
  isPathInAllowedRoots,
} from './mcp-paths.js';
import {
  MEDIA_TYPE_FILTERS,
  assertSegmentFiltersAllowVideo,
  assertVideoInput,
  assertVideoMediaType,
  resolveMediaType,
} from './media-type.js';

export interface McpToolContext {
  archiveDb: string;
  /** The server's long-lived store for `archiveDb`, opened on first use. */
  archiveStore: () => ArchiveStore;
  allowedRoots: readonly string[];
  getTools: () => Promise<FfmpegToolPaths>;
  runBatch: typeof runBatch;
  log: LogFn;
}

// Each cached list holds one filtered, trackless result set, so a few entries bound memory.
const LIST_CACHE_ENTRIES = 4;

type CachedList = <T>(tool: string, filters: ListFilters, load: () => T[]) => readonly T[];

interface ListToolContext extends McpToolContext {
  cachedList: CachedList;
}

// Pages of one listing slice a cached result; every archive write bumps the revision and drops it.
function createListCache(archiveStore: () => ArchiveStore): CachedList {
  let revision: number | undefined;
  const entries = new Map<string, readonly unknown[]>();
  return <T>(tool: string, filters: ListFilters, load: () => T[]): readonly T[] => {
    // Read the revision before the list so a concurrent write can only cause a miss, never a stale hit.
    const current = archiveStore().currentRevision();
    if (current !== revision) {
      entries.clear();
      revision = current;
    }
    const key = `${tool}\0${JSON.stringify(filters)}`;
    const cached = entries.get(key);
    if (cached) {
      entries.delete(key);
      entries.set(key, cached);
      return cached as readonly T[];
    }
    const list = load();
    entries.set(key, list);
    if (entries.size > LIST_CACHE_ENTRIES) entries.delete(entries.keys().next().value as string);
    return list;
  };
}

interface MarkerClipMeta {
  durationSec: number;
  fps: Fps;
}

function markerClipMetaOf(video: { durationSec: number | null; fps: Fps } | undefined): MarkerClipMeta | undefined {
  if (!video || video.durationSec === null || !Number.isFinite(video.durationSec) || video.durationSec <= 0) {
    return undefined;
  }
  return { durationSec: video.durationSec, fps: video.fps };
}

function allowedCandidates(
  clipPath: string,
  allowedRoots: readonly string[],
): { canonical: string; candidates: string[] } | null {
  try {
    const canonical = assertPathInAllowedRoots(clipPath, allowedRoots);
    const candidates = indexedClipPathCandidates(clipPath)
      .filter((candidate) => isPathInAllowedRoots(candidate, allowedRoots));
    return { canonical, candidates: [...new Set([canonical, ...candidates])] };
  } catch {
    return null;
  }
}

// Scans index realpaths, so a clip is found by its canonical path first, then by any archive
// lookup candidate inside the allowed roots.
// Out-of-root paths are skipped here and rejected by the caller's per-range check.
function readMarkerArchiveMeta(
  ctx: McpToolContext,
  ranges: readonly { clipPath: string }[],
): Map<string, MarkerClipMeta> {
  const meta = new Map<string, MarkerClipMeta>();
  const lookups = ranges.flatMap(({ clipPath }) => allowedCandidates(clipPath, ctx.allowedRoots) ?? []);
  if (lookups.length === 0 || !fs.existsSync(ctx.archiveDb)) return meta;
  const videos = readArchiveVideos(ctx.archiveStore(), lookups.flatMap(({ candidates }) => candidates));
  for (const { canonical, candidates } of lookups) {
    const found = candidates.map((candidate) => markerClipMetaOf(videos.get(candidate))).find(Boolean);
    if (found) meta.set(canonical, found);
  }
  return meta;
}

// The run's clipKey is a case-folded lookup key, so results carry the clip's real path instead.
function withRunClipPath(run: ArchiveSharpnessRun, clipPath: string) {
  const { clipKey: _omittedClipKey, ...rest } = run;
  return { ...rest, clipPath };
}

const DEFAULT_MAX_SAMPLES = 100;
export const MAX_MCP_RENDER_VIDEOS = 10;

function isMcpOverwriteAllowed(): boolean {
  const envOverwrite = process.env.DRONE_PATH_MCP_ALLOW_OVERWRITE?.trim().toLowerCase();
  return envOverwrite === '1' || envOverwrite === 'true';
}

// `env` defers to DRONE_PATH_MCP_ALLOW_OVERWRITE; `never` keeps create-only exports create-only.
type McpOverwritePolicy = 'env' | 'never';

interface McpOutputTarget {
  kind: string;
  overwrite: McpOverwritePolicy;
}

function assertMcpCanOverwrite(file: string, { kind, overwrite }: McpOutputTarget): void {
  if (!fs.existsSync(file)) return;
  if (overwrite === 'never') {
    throw new Error(`refusing to overwrite existing ${kind} file`);
  }
  if (!isMcpOverwriteAllowed()) {
    throw new Error(
      `refusing to overwrite existing ${kind} output file (set DRONE_PATH_MCP_ALLOW_OVERWRITE=1 to allow)`,
    );
  }
}

function assertOutputPath(target: string, ctx: McpToolContext): string {
  const resolved = assertWritablePathInAllowedRoots(target, ctx.allowedRoots);
  assertNotArchiveDb(resolved, ctx.archiveDb);
  return resolved;
}

/** Validates an MCP file output against the allowed roots, the archive database, and its overwrite policy. */
function assertMcpOutputTarget(target: string, ctx: McpToolContext, policy: McpOutputTarget): string {
  const resolved = assertOutputPath(target, ctx);
  assertMcpCanOverwrite(resolved, policy);
  return resolved;
}

const MARKER_OUTPUT: McpOutputTarget = { kind: 'marker', overwrite: 'env' };
const RENDER_OUTPUT: McpOutputTarget = { kind: 'render', overwrite: 'env' };
const TRACK_OUTPUT: McpOutputTarget = { kind: 'track', overwrite: 'env' };
const SHARPNESS_EXPORT_OUTPUT: McpOutputTarget = { kind: 'sharpness export', overwrite: 'never' };
const KEYFRAME_OUTPUT: McpOutputTarget = { kind: 'keyframe', overwrite: 'env' };
const CONTACT_SHEET_OUTPUT: McpOutputTarget = { kind: 'contact sheet', overwrite: 'env' };

function writeMcpOutput(file: string, content: string, ctx: McpToolContext, policy: McpOutputTarget): void {
  // Re-checked at write time: the path may be relinked to the archive while marker clips are probed.
  assertNotArchiveDb(file, ctx.archiveDb);
  assertMcpCanOverwrite(file, policy);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

const BboxSchema = z
  .object({
    minLat: z.number().finite().min(-90).max(90),
    minLon: z.number().finite().min(-180).max(180),
    maxLat: z.number().finite().min(-90).max(90),
    maxLon: z.number().finite().min(-180).max(180),
  })
  .strict()
  .refine((b) => b.minLat <= b.maxLat, {
    message: 'bbox minLat must be at or below maxLat',
  });

const DateBoundSchema = z.union([z.string().min(1), z.number().finite()]);

const ArchiveTagSchema = z.string().superRefine((input, context) => {
  try {
    parseArchiveTags([input]);
  } catch (error) {
    context.addIssue({ code: 'custom', message: errorMessage(error) });
  }
});

const MediaTypeFilterSchema = z.enum(MEDIA_TYPE_FILTERS);

const ArchiveFiltersSchema = z
  .object({
    bbox: BboxSchema.optional(),
    after: DateBoundSchema.optional(),
    before: DateBoundSchema.optional(),
    afterMs: z.number().finite().optional(),
    beforeMs: z.number().finite().optional(),
    minDistanceM: z.number().finite().min(0).optional(),
    availability: z.enum(ARCHIVE_AVAILABILITIES).optional(),
    mediaType: MediaTypeFilterSchema.optional(),
    segmentType: z.enum(SHOT_TYPES).optional(),
    minSmoothness: z.number().finite().min(0).max(1).optional(),
    tags: z.array(ArchiveTagSchema).optional(),
  })
  .strict();

type RawArchiveFilters = z.infer<typeof ArchiveFiltersSchema>;

const DEFAULT_MCP_PAGE_LIMIT = 100;
export const MAX_MCP_PAGE_LIMIT = 1000;

const PageSchema = {
  limit: z.number().int().min(1).max(MAX_MCP_PAGE_LIMIT).optional(),
  offset: z.number().int().min(0).optional(),
};

const PagedArchiveFiltersSchema = ArchiveFiltersSchema.extend(PageSchema);

interface PageArgs {
  limit?: number;
  offset?: number;
}

function pageOf<T>(all: readonly T[], { limit = DEFAULT_MCP_PAGE_LIMIT, offset = 0 }: PageArgs) {
  const items = all.slice(offset, offset + limit);
  return {
    total: all.length,
    count: items.length,
    limit,
    offset,
    truncated: offset + items.length < all.length,
    items,
  };
}

// Tracks dominate the payload; agents fetch geometry per clip via clip_get_telemetry.
function withoutTrack<T extends { track: unknown }>({ track: _omittedTrack, ...rest }: T): Omit<T, 'track'> {
  return rest;
}

function countStatuses(records: readonly { status: ScanStatus }[]): Record<ScanStatus, number> {
  const counts: Record<ScanStatus, number> = { ok: 0, 'no-telemetry': 0, 'no-gps': 0, error: 0 };
  for (const { status } of records) counts[status]++;
  return counts;
}

function resolveDateBound(
  bound: string | number | undefined,
  ms: number | undefined,
  label: 'after' | 'before',
): number | undefined {
  if (bound !== undefined && ms !== undefined) {
    throw new Error(`specify either ${label} or ${label}Ms, not both`);
  }
  if (ms !== undefined) return ms;
  if (bound === undefined) return undefined;
  return typeof bound === 'string' ? parseDateBound(bound) : bound;
}

function toListFilters(raw: RawArchiveFilters): ListFilters {
  const afterMs = resolveDateBound(raw.after, raw.afterMs, 'after');
  const beforeMs = resolveDateBound(raw.before, raw.beforeMs, 'before');
  if (afterMs !== undefined && beforeMs !== undefined && afterMs > beforeMs) {
    throw new Error('expected after at or before before');
  }
  const mediaType = resolveMediaType(raw.mediaType);
  return {
    bbox: raw.bbox,
    afterMs,
    beforeMs,
    minDistanceM: raw.minDistanceM,
    availability: raw.availability,
    ...(mediaType !== undefined ? { mediaType } : {}),
    segmentType: raw.segmentType,
    minSmoothness: raw.minSmoothness,
    tags: raw.tags,
  };
}

function sampleTrackRecords(records: readonly TrackRecord[], maxSamples: number) {
  if (records.length === 0) return [];
  const indices: number[] = [];
  if (maxSamples === 1) {
    indices.push(0);
  } else if (records.length <= maxSamples) {
    for (let i = 0; i < records.length; i++) indices.push(i);
  } else {
    const step = (records.length - 1) / (maxSamples - 1);
    for (let i = 0; i < maxSamples; i++) {
      indices.push(Math.round(i * step));
    }
  }
  return indices.map((idx) => {
    const r = records[idx];
    return {
      tSec: r.tSec,
      lat: r.lat ?? null,
      lon: r.lng ?? null,
      altRelM: r.altRel ?? null,
      altAbsM: absoluteAltitudeM(r),
      yawDeg: r.yawDeg ?? null,
      gimbalYawDeg: r.gimbalYawDeg ?? null,
      gimbalPitchDeg: r.gimbalPitchDeg ?? null,
      iso: r.iso ?? null,
      shutterTime: r.shutterTime ?? null,
    };
  });
}

function parseAtSpec(
  at: string | (string | number)[],
): KeyframeRequest[] {
  if (typeof at === 'string') return parseKeyframeSpecs(at);
  return at.flatMap((entry) =>
    typeof entry === 'number'
      ? [{ kind: 'time' as const, tSec: entry }]
      : parseKeyframeSpecs(entry),
  );
}

const FpsSchema = z.union([
  z.number().finite().positive(),
  z
    .object({
      num: z.number().int().positive(),
      den: z.number().int().positive(),
      value: z.number().finite().positive().optional(),
      str: z.string().min(1).optional(),
    })
    .strict(),
]);

type FpsInput = z.infer<typeof FpsSchema>;

function normalizeFps(input: FpsInput): Fps {
  if (typeof input === 'number') {
    if (Number.isInteger(input)) {
      return { num: input, den: 1, value: input, str: String(input) };
    }
    const den = 1000;
    const num = Math.round(input * den);
    return { num, den, value: input, str: `${num}/${den}` };
  }
  const value = input.value ?? input.num / input.den;
  const str = input.str ?? (input.den === 1 ? String(input.num) : `${input.num}/${input.den}`);
  return { num: input.num, den: input.den, value, str };
}

const ABSOLUTE_PATH_RX =
  /(^|[\s"'(=])(\\\\[^\s"')\],;<>|/\\\r\n]+(?:[\\/][^\s"')\],;<>|/\\\r\n]*)*(?: [^\s"')\],;<>|/\\\r\n]+(?:[\\/][^\s"')\],;<>|/\\\r\n]*)+)*|[A-Za-z]:[\\/][^\s"')\],;<>|/\\\r\n]*(?:[\\/][^\s"')\],;<>|/\\\r\n]*)*(?: [^\s"')\],;<>|/\\\r\n]+(?:[\\/][^\s"')\],;<>|/\\\r\n]*)+)*|\/[^\s"')\],;<>|/\\\r\n]+(?:[\\/][^\s"')\],;<>|/\\\r\n]*)*(?: [^\s"')\],;<>|/\\\r\n]+(?:[\\/][^\s"')\],;<>|/\\\r\n]*)+)*)/gu;

export function sanitizeMcpErrorMessage(raw: string): string {
  return raw.replace(ABSOLUTE_PATH_RX, '$1<path>');
}

const MAX_SUMMARY_FIELD_CHARS = 200;

function summaryField(value: unknown): string {
  if (Array.isArray(value)) return `[${value.length} items]`;
  const json = JSON.stringify(value) ?? 'null';
  return json.length <= MAX_SUMMARY_FIELD_CHARS ? json : '{…}';
}

// structuredContent carries the full result; repeating it as text would double every response.
export function summarizeToolResult(result: Record<string, unknown>): string {
  const fields = Object.entries(result).map(([key, value]) => `${key}: ${summaryField(value)}`);
  return `${fields.join(', ')} (full result in structuredContent)`;
}

// Successful results report every filesystem path as the canonical absolute path that tool inputs
// accept, so clients can pass it back unchanged; only error messages redact paths.
function toolHandler<TArgs>(
  log: LogFn,
  handler: (args: TArgs) => Promise<Record<string, unknown>>,
) {
  return async (args: TArgs) => {
    try {
      const result = await handler(args);
      return {
        content: [{ type: 'text' as const, text: summarizeToolResult(result) }],
        structuredContent: result,
      };
    } catch (err) {
      const sanitized = sanitizeMcpErrorMessage(errorMessage(err));
      log(`tool error: ${sanitized}`);
      return {
        content: [{ type: 'text' as const, text: sanitized }],
        isError: true,
      };
    }
  };
}

const ArchiveClipTagsSchema = z.object({
  clipPath: z.string().min(1),
  tags: z.array(ArchiveTagSchema).min(1),
}).strict();

const MarkerRangeInputSchema = z
  .object({
    clipPath: z.string().min(1),
    ...MARKER_ITEM_SHAPE,
    durationSec: z.number().finite().positive().optional(),
    fps: FpsSchema.optional(),
  })
  .strict();

type MarkerRangeInput = z.infer<typeof MarkerRangeInputSchema>;

async function probeMarkerClipMeta(clipPath: string, ctx: McpToolContext): Promise<MarkerClipMeta> {
  const tools = await ctx.getTools();
  const probe = await probeVideo(tools, clipPath);
  if (!Number.isFinite(probe.durationSec) || probe.durationSec <= 0) {
    throw new Error(`clip ${clipPath} is missing duration metadata for marker export`);
  }
  return { durationSec: probe.durationSec, fps: probe.fps };
}

async function resolveMarkerRanges(
  ranges: readonly MarkerRangeInput[],
  ctx: McpToolContext,
): Promise<MarkerRange[]> {
  const archiveMeta = readMarkerArchiveMeta(
    ctx,
    ranges.filter((r) => r.durationSec === undefined || r.fps === undefined),
  );

  const markers: MarkerRange[] = [];
  for (const range of ranges) {
    const clipPath = assertPathInAllowedRoots(range.clipPath, ctx.allowedRoots);
    let durationSec = range.durationSec;
    let fps = range.fps !== undefined ? normalizeFps(range.fps) : undefined;
    if (durationSec === undefined || fps === undefined) {
      let meta = archiveMeta.get(clipPath);
      if (!meta) {
        meta = await probeMarkerClipMeta(clipPath, ctx);
        archiveMeta.set(clipPath, meta);
      }
      durationSec ??= meta.durationSec;
      fps ??= meta.fps;
    }
    markers.push({
      clipPath,
      fps,
      durationSec,
      startSec: range.startSec,
      endSec: range.endSec,
      label: range.label,
      note: range.note,
      color: range.color,
    });
  }
  return markers;
}

function segmentMarkerRanges(
  rawFilters: RawArchiveFilters | undefined,
  outputPath: string,
  ctx: McpToolContext,
): MarkerRange[] {
  const filters = rawFilters ? toListFilters(rawFilters) : {};
  const isAllowed = createAllowedRootsFilter(ctx.allowedRoots);
  const allowedSegments = listArchiveSegments(ctx.archiveStore(), filters, false).filter((seg) =>
    isAllowed(seg.clip.path),
  );
  // Refuse before converting so an existing file wins over missing clip timing metadata.
  assertMcpCanOverwrite(outputPath, MARKER_OUTPUT);
  return allowedSegments.map(segmentToMarkerRange);
}

const HudInputSchema = z.union([
  z.string().min(1),
  z
    .object({
      heading: z.boolean(),
      alt: z.boolean(),
      speed: z.boolean(),
    })
    .strict(),
]);

function registerArchiveScanTool(sdkServer: SdkMcpServer, ctx: McpToolContext): void {
  sdkServer.registerTool(
    'archive_scan',
    {
      description:
        'Scan one or more allowed folders for DJI MP4 recordings and photos (.jpg/.jpeg/.dng) and index telemetry, tracks, footprints, and shot segments into the archive database; returns per-status counts and a page of scanned records without tracks.',
      inputSchema: z
        .object({
          dirs: z.array(z.string().min(1)).min(1),
          recurse: z.boolean().optional(),
          prune: z.boolean().optional(),
          ...PageSchema,
        })
        .strict(),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    toolHandler(ctx.log, async (args) => {
      const dirs = args.dirs.map((dir) => assertPathInAllowedRoots(dir, ctx.allowedRoots));
      // Scans outlive awaits, so they keep their own connection instead of the shared store that shutdown closes.
      const records = await scanArchive(dirs, {
        db: ctx.archiveDb,
        recurse: args.recurse,
        prune: args.prune,
        getTools: ctx.getTools,
        omitTracks: true,
        onRecord: (record) =>
          ctx.log(`archive_scan ${record.status}: ${path.basename(record.path)}`),
      });
      const { items, ...page } = pageOf(records, args);
      const tags = readArchiveClipTags(ctx.archiveDb, items.map(({ path }) => path));
      return {
        db: ctx.archiveDb, statuses: countStatuses(records), ...page,
        records: items.map((record) => ({ ...withoutTrack(record), tags: tags.get(record.path) ?? [] })),
      };
    }),
  );
}

function registerArchiveListClipsTool(sdkServer: SdkMcpServer, ctx: ListToolContext): void {
  sdkServer.registerTool(
    'archive_list_clips',
    {
      description:
        'List indexed recordings (videos and photos, without tracks) matching optional spatial, date, distance, availability, mediaType, kinematic shot, or tag filters, paginated with limit and offset.',
      inputSchema: PagedArchiveFiltersSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    toolHandler(ctx.log, async (args) => {
      assertSegmentFiltersAllowVideo(args);
      const filters = toListFilters(args);
      const clips = ctx.cachedList('archive_list_clips', filters, () => {
        const isAllowed = createAllowedRootsFilter(ctx.allowedRoots);
        return listArchiveClipOverviews(ctx.archiveStore(), filters)
          .filter((clip) => isAllowed(clip.path))
          .map(withoutTrack);
      });
      const { items, ...page } = pageOf(clips, args);
      return { ...page, clips: items };
    }),
  );
}

function registerArchiveListFlightsTool(sdkServer: SdkMcpServer, ctx: ListToolContext): void {
  sdkServer.registerTool(
    'archive_list_flights',
    {
      description:
        'List indexed recordings (without tracks) grouped into inferred flights (including custom flight names when set) matching optional filters, paginated by flight with limit and offset.',
      inputSchema: PagedArchiveFiltersSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    toolHandler(ctx.log, async (args) => {
      assertSegmentFiltersAllowVideo(args);
      const filters = toListFilters(args);
      const flights = ctx.cachedList('archive_list_flights', filters, () => {
        const isAllowed = createAllowedRootsFilter(ctx.allowedRoots);
        return listArchiveFlightOverviews(ctx.archiveStore(), filters)
          .map((flight) => ({
            ...flight,
            clips: flight.clips.filter((clip) => isAllowed(clip.path)).map(withoutTrack),
          }))
          .filter((flight) => flight.clips.length > 0);
      });
      const { items, ...page } = pageOf(flights, args);
      return { ...page, flights: items };
    }),
  );
}

function registerArchiveFindAtPointTool(sdkServer: SdkMcpServer, ctx: McpToolContext): void {
  sdkServer.registerTool(
    'archive_find_at_point',
    {
      description:
        'Find indexed clips (videos and photos, without tracks) whose GPS track or position passes within a radius of a coordinate, optionally including estimated camera gaze footprints and mediaType filtering.',
      inputSchema: z
        .object({
          lat: z.number().finite().min(-90).max(90),
          lon: z.number().finite().min(-180).max(180),
          radiusM: z.number().finite().min(0).optional(),
          includeGaze: z.boolean().optional(),
          mediaType: MediaTypeFilterSchema.optional(),
        })
        .strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    toolHandler(ctx.log, async (args) => {
      const isAllowed = createAllowedRootsFilter(ctx.allowedRoots);
      const hits = nearArchive(ctx.archiveStore(), { lat: args.lat, lon: args.lon }, {
        radiusM: args.radiusM ?? DEFAULT_RADIUS_M,
        includeGaze: args.includeGaze ?? false,
        includeTrack: false,
        mediaType: resolveMediaType(args.mediaType),
      })
        .filter((hit) => isAllowed(hit.clip.path))
        .map((hit) => ({ ...hit, clip: withoutTrack(hit.clip) }));
      return { count: hits.length, hits };
    }),
  );
}

const ArchiveFindShotsAtPointSchema = z
  .object({
    lat: z.number().finite().min(-90).max(90),
    lon: z.number().finite().min(-180).max(180),
    minDurationSec: z.number().finite().min(0).optional(),
    segmentType: z.enum(SHOT_TYPES).optional(),
    minSmoothness: z.number().finite().min(0).max(1).optional(),
    sortBy: z.enum(SHOTS_AT_POINT_SORTS).optional(),
    availability: z.enum(ARCHIVE_AVAILABILITIES).optional(),
    mediaType: MediaTypeFilterSchema.optional(),
    tags: z.array(ArchiveTagSchema).optional(),
    ...PageSchema,
  })
  .strict();

function registerArchiveFindShotsAtPointTool(sdkServer: SdkMcpServer, ctx: McpToolContext): void {
  sdkServer.registerTool(
    'archive_find_shots_at_point',
    {
      description:
        'Find continuous camera-view shot ranges (clips without tracks) containing a coordinate, with motion, smoothness, and framing metrics, paginated with limit and offset.',
      inputSchema: ArchiveFindShotsAtPointSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    toolHandler(ctx.log, async (args) => {
      const isAllowed = createAllowedRootsFilter(ctx.allowedRoots);
      const allowed = findShotsAtPoint(
        ctx.archiveStore(),
        { lat: args.lat, lon: args.lon },
        {
          minDurationSec: args.minDurationSec,
          segmentType: args.segmentType,
          minSmoothness: args.minSmoothness,
          sortBy: args.sortBy,
          availability: args.availability,
          mediaType: resolveMediaType(args.mediaType),
          tags: args.tags,
          includeTrack: false,
        },
      ).filter((shot) => isAllowed(shot.clip.path));
      const { items, ...page } = pageOf(allowed, args);
      return {
        ...page,
        shots: items.map((shot) => ({ ...shot, clip: withoutTrack(shot.clip) })),
      };
    }),
  );
}

function registerArchiveListSegmentsTool(sdkServer: SdkMcpServer, ctx: ListToolContext): void {
  sdkServer.registerTool(
    'archive_list_segments',
    {
      description:
        'List indexed kinematic shot segments (clips without tracks) ordered by smoothness score and matching optional filters, paginated with limit and offset.',
      inputSchema: PagedArchiveFiltersSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    toolHandler(ctx.log, async (args) => {
      assertVideoMediaType('archive_list_segments', args.mediaType);
      const filters = toListFilters(args);
      const segments = ctx.cachedList('archive_list_segments', filters, () => {
        const isAllowed = createAllowedRootsFilter(ctx.allowedRoots);
        return listArchiveSegments(ctx.archiveStore(), filters, false)
          .filter((seg) => isAllowed(seg.clip.path))
          .map((seg) => ({ ...seg, clip: withoutTrack(seg.clip) }));
      });
      const { items, ...page } = pageOf(segments, args);
      return { ...page, segments: items };
    }),
  );
}

function registerArchiveClipTagTools(sdkServer: SdkMcpServer, ctx: McpToolContext): void {
  for (const [tool, operation, description, annotations] of [
    [
      'archive_tag_clip',
      'add',
      'Add tags to an indexed recording and return its current tags.',
      {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    ],
    [
      'archive_untag_clip',
      'remove',
      'Remove tags from an indexed recording and return its current tags.',
      {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    ],
  ] as const) {
    sdkServer.registerTool(
      tool,
      { description, inputSchema: ArchiveClipTagsSchema, annotations },
      toolHandler(ctx.log, async (args) => {
        const clipPath = assertPathInAllowedRoots(args.clipPath, ctx.allowedRoots);
        const tags = updateArchiveClipTags(ctx.archiveStore(), clipPath, operation, args.tags);
        return { clipPath, tags };
      }),
    );
  }
}

function registerArchiveAnalyzeSharpnessTool(sdkServer: SdkMcpServer, ctx: McpToolContext): void {
  sdkServer.registerTool(
    'archive_analyze_sharpness',
    {
      description:
        'Run or reuse opt-in clip-wide luminance sharpness analysis for an allowed recording and store the timeline in the archive database.',
      inputSchema: z
        .object({
          videoPath: z.string().min(1),
          mode: z.enum(['sampled', 'every-frame']).optional(),
          analysisWidth: z.number().int().min(1).optional(),
          minEdgeCoverage: z.number().finite().min(0).max(1).optional(),
          force: z.boolean().optional(),
        })
        .strict(),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    toolHandler(ctx.log, async (args) => {
      const videoPath = assertPathInAllowedRoots(args.videoPath, ctx.allowedRoots);
      assertNotArchiveDb(videoPath, ctx.archiveDb);
      const result = await analyzeArchiveSharpness(ctx.archiveDb, videoPath, {
        mode: args.mode,
        analysisWidth: args.analysisWidth,
        minEdgeCoverage: args.minEdgeCoverage,
        force: args.force,
        getTools: ctx.getTools,
        assertAllowedPath: (filePath) => {
          assertPathInAllowedRoots(filePath, ctx.allowedRoots);
        },
      });
      return {
        clipPath: result.clip.path,
        availability: result.clip.availability,
        tags: result.clip.tags,
        cached: result.cached,
        run: withRunClipPath(result.run, result.clip.path),
      };
    }),
  );
}

function registerArchiveGetSharpnessTool(sdkServer: SdkMcpServer, ctx: McpToolContext): void {
  sdkServer.registerTool(
    'archive_get_sharpness',
    {
      description:
        'Query stored archive sharpness timelines for an allowed recording (works offline) with optional time-range filters, bounded pagination, or full NDJSON export to outPath.',
      inputSchema: z
        .object({
          videoPath: z.string().min(1),
          mode: z.enum(['sampled', 'every-frame']).optional(),
          startSec: z.number().finite().min(0).optional(),
          endSec: z.number().finite().min(0).optional(),
          limit: z.number().int().min(1).max(MAX_SHARPNESS_QUERY_LIMIT).optional(),
          offset: z.number().int().min(0).optional(),
          outPath: z.string().min(1).optional(),
        })
        .strict(),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    toolHandler(ctx.log, async (args) => {
      const videoPath = assertPathInAllowedRoots(args.videoPath, ctx.allowedRoots);
      assertNotArchiveDb(videoPath, ctx.archiveDb);
      if (args.outPath !== undefined) {
        const outPath = assertMcpOutputTarget(args.outPath, ctx, SHARPNESS_EXPORT_OUTPUT);
        const exported = exportArchiveSharpnessNdjson(ctx.archiveDb, videoPath, {
          mode: args.mode,
          startSec: args.startSec,
          endSec: args.endSec,
          outPath,
          overwrite: false,
        });
        return {
          clipPath: exported.clipPath,
          availability: exported.availability,
          tags: exported.tags,
          analyzed: true,
          run: withRunClipPath(exported.run, exported.clipPath),
          outPath,
          format: 'ndjson',
          count: exported.count,
        };
      }

      const timeline = getArchiveSharpness(ctx.archiveDb, videoPath, {
        mode: args.mode,
        startSec: args.startSec,
        endSec: args.endSec,
        limit: args.limit,
        offset: args.offset,
      });
      return {
        clipPath: timeline.clipPath,
        availability: timeline.availability,
        tags: timeline.tags,
        analyzed: timeline.analyzed,
        run: timeline.run ? withRunClipPath(timeline.run, timeline.clipPath) : null,
        totalSamples: timeline.totalSamples,
        limit: timeline.limit,
        offset: timeline.offset,
        truncated: timeline.truncated,
        samples: timeline.samples,
      };
    }),
  );
}

function registerClipGetTelemetryTool(sdkServer: SdkMcpServer, ctx: McpToolContext): void {
  sdkServer.registerTool(
    'clip_get_telemetry',
    {
      description:
        'Probe a video recording or DJI JPEG photo and extract its telemetry summary, kinematic shot segments (videos only), and a bounded track sample preview.',
      inputSchema: z
        .object({
          videoPath: z.string().min(1),
          includeSamples: z.boolean().optional(),
          maxSamples: z.number().int().min(1).max(2000).optional(),
        })
        .strict(),
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    toolHandler(ctx.log, async (args) => {
      const videoPath = assertPathInAllowedRoots(args.videoPath, ctx.allowedRoots);
      if (isPhoto(videoPath)) {
        try {
          const photo = await readPhotoTelemetry(videoPath);
          const { sample, bbox, telemetry } = summarizePhotoTelemetry(photo);
          const samples = args.includeSamples === false
            ? []
            : sampleTrackRecords([sample], args.maxSamples ?? DEFAULT_MAX_SAMPLES);
          return {
            videoPath,
            mediaType: 'photo' as const,
            status: telemetry.fixCount > 0 ? 'ok' as const : 'no-gps' as const,
            video: null,
            photo: {
              width: photo.dimensions?.width ?? null,
              height: photo.dimensions?.height ?? null,
              creationTime: photo.createdAt,
              make: photo.make,
              model: photo.model,
              optics: photo.optics,
              exposure: photo.exposure,
            },
            telemetry: {
              source: telemetry.source,
              method: telemetry.method,
              headingMode: null,
              fixCount: telemetry.fixCount,
              noLock: telemetry.noLock,
              trackDistanceM: telemetry.trackDistanceM,
              sampleCount: 1,
              bbox,
            },
            segments: [],
            totalTrackRecords: 1,
            samples,
          };
        } catch (err) {
          if (isNoTelemetryError(err)) {
            return {
              videoPath,
              mediaType: 'photo' as const,
              status: 'no-telemetry' as const,
              video: null,
              photo: null,
              telemetry: null,
              segments: [],
              totalTrackRecords: 0,
              samples: [],
            };
          }
          throw err;
        }
      }
      const tools = await ctx.getTools();
      const probe = await probeVideo(tools, videoPath);
      const loaded = await loadTelemetrySamples(tools, videoPath, probe.durationSec, probe.camMeta);
      const video = {
        fps: probe.fps,
        frames: probe.frames,
        durationSec: Number.isFinite(probe.durationSec) ? probe.durationSec : null,
        width: probe.width,
        height: probe.height,
        creationTime: probe.creationTime ?? null,
      };
      if (!loaded) {
        return {
          videoPath,
          status: 'no-telemetry' as const,
          video,
          telemetry: null,
          segments: [],
          totalTrackRecords: 0,
          samples: [],
        };
      }
      const segments = segmentFlightShots(loaded.trackValues);
      const computed = computeTelemetryIfFixed(loaded, {
        frames: probe.frames,
        fpsValue: probe.fps.value,
      });
      let status: 'ok' | 'no-gps';
      let telemetry: Record<string, unknown>;
      if (computed) {
        status = 'ok';
        telemetry = {
          ...telemetrySummary(computed),
          sampleCount: computed.sampleCount,
          bbox: computed.bbox,
        };
      } else {
        status = 'no-gps';
        telemetry = {
          source: loaded.source,
          method: loaded.method,
          headingMode: null,
          fixCount: countTelemetryFixes(loaded.samples),
          noLock: loaded.noLock,
          trackDistanceM: 0,
          sampleCount: loaded.samples.length,
          bbox: null,
        };
      }
      const samples =
        args.includeSamples === false
          ? []
          : sampleTrackRecords(loaded.trackValues, args.maxSamples ?? DEFAULT_MAX_SAMPLES);
      return {
        videoPath,
        status,
        video,
        telemetry,
        segments,
        totalTrackRecords: loaded.trackValues.length,
        samples,
      };
    }),
  );
}

const KeyframeRangeSchema = z.union([
  z.string().min(1),
  z
    .object({
      startSec: z.number().finite().min(0),
      endSec: z.number().finite().min(0),
      stepSec: z.number().finite().positive(),
    })
    .strict()
    .refine((r) => r.endSec >= r.startSec, {
      message: 'range endSec must be at or after startSec',
    }),
]);

function registerClipExtractKeyframesTool(sdkServer: SdkMcpServer, ctx: McpToolContext): void {
  sdkServer.registerTool(
    'clip_extract_keyframes',
    {
      description:
        'Extract targeted JPEG keyframes, nearest telemetry snapshots, and optional luminance sharpness scores from a recording at specified timestamps, frame numbers, or a uniform time range.',
      inputSchema: z
        .object({
          videoPath: z.string().min(1),
          at: z.union([
            z.string().min(1),
            z.array(z.union([z.string().min(1), z.number().finite().min(0)])).min(1),
          ]).optional(),
          range: KeyframeRangeSchema.optional(),
          maxWidth: z.number().int().min(1).optional(),
          outDir: z.string().min(1).optional(),
          sharpness: z.boolean().optional(),
        })
        .strict()
        .refine((args) => (args.at !== undefined) !== (args.range !== undefined), {
          message: 'specify exactly one of at or range',
        }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    toolHandler(ctx.log, async (args) => {
      if (args.at !== undefined && args.range !== undefined) {
        throw new Error('specify either at or range, not both');
      }
      if (args.at === undefined && args.range === undefined) {
        throw new Error('specify either at or range');
      }
      const videoPath = assertPathInAllowedRoots(args.videoPath, ctx.allowedRoots);
      assertVideoInput('clip_extract_keyframes', videoPath, 'still-image');
      const outDir = assertOutputPath(args.outDir ?? path.dirname(videoPath), ctx);
      const target = args.at !== undefined
        ? { at: parseAtSpec(args.at) }
        : {
            range:
              typeof args.range === 'string'
                ? parseKeyframeRange(args.range)
                : (args.range as KeyframeRange),
          };
      const tools = await ctx.getTools();
      const keyframes = await extractKeyframes(videoPath, {
        ...target,
        maxWidth: args.maxWidth,
        outDir,
        validateOutPath: (targetPath) => {
          assertMcpOutputTarget(targetPath, ctx, KEYFRAME_OUTPUT);
        },
        sharpness: args.sharpness,
        tools,
      });
      return { videoPath, outDir, count: keyframes.length, keyframes };
    }),
  );
}

function registerClipExtractContactSheetTool(sdkServer: SdkMcpServer, ctx: McpToolContext): void {
  sdkServer.registerTool(
    'clip_extract_contact_sheet',
    {
      description:
        'Generate a tiled JPEG contact sheet with optional timestamp labels, per-tile metadata, and optional per-tile telemetry snapshots from a recording or time range.',
      inputSchema: z
        .object({
          videoPath: z.string().min(1),
          fromSec: z.number().finite().min(0).optional(),
          toSec: z.number().finite().min(0).optional(),
          cols: z.number().int().min(1).max(MAX_CONTACT_SHEET_GRID_SIDE).optional(),
          rows: z.number().int().min(1).max(MAX_CONTACT_SHEET_GRID_SIDE).optional(),
          tileWidth: z.number().int().min(1).optional(),
          timestamps: z.boolean().optional(),
          includeTelemetry: z.boolean().optional(),
          outPath: z.string().min(1).optional(),
        })
        .strict(),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    toolHandler(ctx.log, async (args) => {
      const videoPath = assertPathInAllowedRoots(args.videoPath, ctx.allowedRoots);
      assertVideoInput('clip_extract_contact_sheet', videoPath, 'still-image');
      let outPath: string | undefined;
      if (args.outPath !== undefined) {
        outPath = assertMcpOutputTarget(args.outPath, ctx, CONTACT_SHEET_OUTPUT);
      } else {
        assertOutputPath(path.dirname(videoPath), ctx);
      }
      const tools = await ctx.getTools();
      const result = await extractContactSheet(videoPath, {
        fromSec: args.fromSec,
        toSec: args.toSec,
        cols: args.cols,
        rows: args.rows,
        tileWidth: args.tileWidth,
        timestamps: args.timestamps,
        includeTelemetry: args.includeTelemetry,
        outPath,
        validateOutPath: (targetPath) => assertMcpOutputTarget(targetPath, ctx, CONTACT_SHEET_OUTPUT),
        tools,
      });
      return { ...result };
    }),
  );
}

function registerExportMarkersTool(sdkServer: SdkMcpServer, ctx: McpToolContext): void {
  sdkServer.registerTool(
    'export_markers',
    {
      description:
        'Export shot markers as DaVinci Resolve CSV (.csv) or Final Cut Pro XML (.fcpxml) from explicit ranges or indexed archive segments.',
      inputSchema: z
        .object({
          outputPath: z.string().min(1),
          ranges: z.array(MarkerRangeInputSchema).optional(),
          filters: ArchiveFiltersSchema.optional(),
        })
        .strict(),
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    toolHandler(ctx.log, async (args) => {
      if (args.ranges !== undefined && args.filters !== undefined) {
        throw new Error('specify either ranges or filters, not both');
      }
      assertVideoMediaType('export_markers', args.filters?.mediaType);
      assertVideoInput('export_markers', args.ranges?.map((range) => range.clipPath) ?? [], 'no-markers');
      const outputPath = assertOutputPath(args.outputPath, ctx);
      const format = markerFormatOf(outputPath);
      const markers = args.ranges !== undefined
        ? await resolveMarkerRanges(args.ranges, ctx)
        : segmentMarkerRanges(args.filters, outputPath, ctx);
      writeMcpOutput(outputPath, serializeMarkers(format, markers), ctx, MARKER_OUTPUT);
      return { outputPath, format, count: markers.length };
    }),
  );
}

const RenderMapVideoSchema = z
  .object({
    inputs: z.array(z.string().min(1)).min(1).max(MAX_MCP_RENDER_VIDEOS),
    outDir: z.string().min(1).optional(),
    outSuffix: z.string().min(1).optional(),
    width: z.number().int().min(1).optional(),
    height: z.number().int().min(1).optional(),
    style: z.enum(MAP_STYLE_VALUES).optional(),
    view: z.enum(['follow', 'overview']).optional(),
    camera: z.enum(['follow', 'overview']).optional(),
    zoom: z.number().finite().min(0).optional(),
    zoomOut: z.number().finite().min(0).optional(),
    introSec: z.number().finite().min(0).optional().describe(RETIRED_OPTION_HELP),
    outroSec: z.number().finite().min(0).optional().describe(RETIRED_OPTION_HELP),
    trailColor: z.string().nullable().optional(),
    hud: HudInputSchema.optional(),
    headingFormat: z.enum(HEADING_FORMAT_VALUES).optional(),
    hudScale: z.number().finite().min(HUD_SCALE_MIN).max(HUD_SCALE_MAX).optional(),
    hudPosition: z.enum(HUD_POSITION_VALUES).optional(),
    codec: z.enum(CODEC_VALUES).optional(),
    quality: z.enum(QUALITY_VALUES).optional(),
    preset: z.enum(ENCODER_PRESET_VALUES).optional(),
    trackOut: z.string().min(1).optional(),
    skipExisting: z.boolean().optional(),
    recurse: z.boolean().optional(),
  })
  .strict();

type RenderMapVideoArgs = z.infer<typeof RenderMapVideoSchema>;

function renderOverrides(
  args: RenderMapVideoArgs,
  outDir: string | undefined,
  trackOut: string | undefined,
): ConfigOverrides {
  return {
    quiet: true,
    json: false,
    ...(outDir !== undefined ? { outDir } : {}),
    ...(args.outSuffix !== undefined ? { outSuffix: args.outSuffix } : {}),
    ...(args.width !== undefined ? { width: args.width } : {}),
    ...(args.height !== undefined ? { height: args.height } : {}),
    ...(args.style !== undefined ? { style: args.style } : {}),
    ...(args.view ?? args.camera ? { view: args.view ?? args.camera } : {}),
    ...(args.zoom !== undefined ? { zoom: args.zoom } : {}),
    ...(args.zoomOut !== undefined ? { zoomOut: args.zoomOut } : {}),
    ...(args.trailColor !== undefined
      ? { trailColor: asTrailColor(args.trailColor, 'trailColor') }
      : {}),
    ...(args.hud !== undefined
      ? { hud: typeof args.hud === 'string' ? parseHud(args.hud) : args.hud }
      : {}),
    ...(args.headingFormat !== undefined ? { headingFormat: args.headingFormat } : {}),
    ...(args.hudScale !== undefined ? { hudScale: args.hudScale } : {}),
    ...(args.hudPosition !== undefined ? { hudPosition: args.hudPosition } : {}),
    ...(args.codec !== undefined ? { codec: args.codec } : {}),
    ...(args.quality !== undefined ? { quality: args.quality } : {}),
    ...(args.preset !== undefined ? { preset: args.preset } : {}),
    ...(trackOut !== undefined ? { trackOut } : {}),
    ...(args.skipExisting !== undefined ? { skipExisting: args.skipExisting } : {}),
    ...(args.recurse !== undefined ? { recurse: args.recurse } : {}),
  };
}

function resolveRenderConfig(args: RenderMapVideoArgs, ctx: McpToolContext): RenderConfig {
  const outDir =
    args.outDir !== undefined
      ? assertWritablePathInAllowedRoots(args.outDir, ctx.allowedRoots)
      : undefined;
  const trackOut = args.trackOut !== undefined ? assertOutputPath(args.trackOut, ctx) : undefined;
  const { config } = resolveConfig({
    cli: renderOverrides(args, outDir, trackOut),
    cwd: ctx.allowedRoots[0],
    onDeprecated: (msg) => ctx.log(sanitizeMcpErrorMessage(msg)),
  });
  if (config.outDir) assertOutputPath(config.outDir, ctx);
  if (config.trackOut) assertOutputPath(config.trackOut, ctx);
  if (/[\\/\0]/u.test(config.outSuffix)) {
    throw new Error('outSuffix must not contain path separators');
  }
  return config;
}

function collectRenderVideos(
  inputs: string[],
  config: RenderConfig,
  ctx: McpToolContext,
): string[] {
  const videos = collectRecordings(inputs, { recurse: config.recurse });
  if (videos.length > MAX_MCP_RENDER_VIDEOS) {
    throw new Error(
      `refusing to render more than ${MAX_MCP_RENDER_VIDEOS} recordings in a single MCP tool call (found ${videos.length})`,
    );
  }
  for (const video of videos) {
    assertPathInAllowedRoots(video, ctx.allowedRoots);
  }
  return videos;
}

function assertRenderOutputsWritable(
  videos: string[],
  config: RenderConfig,
  ctx: McpToolContext,
): void {
  if (config.trackOut) assertMcpOutputTarget(config.trackOut, ctx, TRACK_OUTPUT);
  for (const plan of planOutputs(videos, config)) {
    assertMcpOutputTarget(plan.out, ctx, RENDER_OUTPUT);
  }
}

function registerRenderMapVideoTool(sdkServer: SdkMcpServer, ctx: McpToolContext): void {
  sdkServer.registerTool(
    'render_map_video',
    {
      description:
        'Render flight-path map overlay videos (and optional track export) for allowed recordings or folders.',
      inputSchema: RenderMapVideoSchema,
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    toolHandler(ctx.log, async (args) => {
      if (args.view !== undefined && args.camera !== undefined && args.view !== args.camera) {
        throw new Error('view and camera cannot specify conflicting modes');
      }

      const inputs = args.inputs.map((item) => assertPathInAllowedRoots(item, ctx.allowedRoots));
      assertVideoInput('render_map_video', inputs, 'no-footage');
      const warnings = RETIRED_OPTIONS
        .filter(({ key }) => key in args && args[key as keyof typeof args] !== undefined)
        .map(({ key }) => retiredOptionWarning(key));
      const config = resolveRenderConfig(args, ctx);
      const videos = collectRenderVideos(inputs, config, ctx);
      assertRenderOutputsWritable(videos, config, ctx);

      const tools = await ctx.getTools();
      if (config.outDir) fs.mkdirSync(config.outDir, { recursive: true });

      const summaries: RecordingSummary[] = [];
      const batch = await ctx.runBatch(
        videos,
        config,
        (msg) => ctx.log(sanitizeMcpErrorMessage(msg)),
        (summary) => summaries.push(summary),
        { tools },
      );

      return {
        ...batch,
        outDir: config.outDir,
        summaries,
        ...(warnings.length > 0 ? { warnings } : {}),
      };
    }),
  );
}

const MCP_TOOL_REGISTRATIONS = [
  registerArchiveScanTool,
  registerArchiveListClipsTool,
  registerArchiveListFlightsTool,
  registerArchiveFindAtPointTool,
  registerArchiveFindShotsAtPointTool,
  registerArchiveListSegmentsTool,
  registerArchiveClipTagTools,
  registerArchiveAnalyzeSharpnessTool,
  registerArchiveGetSharpnessTool,
  registerClipGetTelemetryTool,
  registerClipExtractKeyframesTool,
  registerClipExtractContactSheetTool,
  registerExportMarkersTool,
  registerRenderMapVideoTool,
] as const;

export function registerMcpTools(sdkServer: SdkMcpServer, ctx: McpToolContext): void {
  const toolCtx: ListToolContext = { ...ctx, cachedList: createListCache(ctx.archiveStore) };
  for (const register of MCP_TOOL_REGISTRATIONS) register(sdkServer, toolCtx);
}
