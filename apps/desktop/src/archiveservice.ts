import fs from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import {
  exportArchiveMap as defaultExportArchiveMap,
  exportArchiveTracks as defaultExportArchiveTracks,
} from 'drone-path-archive/export';
import { scanArchive as defaultScanArchive } from 'drone-path-archive/indexed-scan';
import { SQLITE_SIDECAR_SUFFIXES, archiveDbPath } from 'drone-path-archive/paths';
import {
  ARCHIVE_AVAILABILITIES,
  findShotsAtPoint as defaultFindShotsAtPoint,
  listArchiveFlightOverviews as defaultListArchiveFlightOverviews,
  listArchiveFlights as defaultListArchiveFlights,
  nearArchive as defaultNearArchive,
  readArchivePointFraming as defaultReadArchivePointFraming,
} from 'drone-path-archive/query';
import type { ArchiveFlight, ListFilters } from 'drone-path-archive/query';
import type { MediaType, ScanRecord } from 'drone-path-archive/scanner';
import {
  analyzeArchiveSharpness as defaultAnalyzeArchiveSharpness,
  sharpnessFingerprintKey,
} from 'drone-path-archive/sharpness';
import { ArchiveStore, archiveClipKey, withArchiveStore as defaultWithArchiveStore } from 'drone-path-archive/store';
import { errorMessage } from 'drone-path-core/errors';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';
import type { LatLon } from 'drone-path-core/geo';
import { DEFAULT_MEDIA_TYPE } from 'drone-path-core/media';
import { isWithinRoot, pathKey } from 'drone-path-core/paths';
import { SHOT_TYPES } from 'drone-path-core/shot-segmentation';
import { parseValue, strictShape } from 'drone-path-core/validation';
import { classifyError, codedDesktopError } from '#shared/errors.js';
import { ARCHIVE_EXPORT_FORMATS, ARCHIVE_SHOTS_SORT_VALUES } from '#shared/ipc.js';
import type {
  AnalyzeSharpnessResult,
  ArchiveAvailability,
  ArchiveExportRequest,
  ArchiveFlightDto,
  ArchiveNearHit,
  ArchivePointFramingOptions,
  ArchivePointFramingSample,
  ArchivePointShotMatch,
  ArchiveQueryFilters,
  ArchiveQueryResult,
  ArchiveScanProgress,
  ArchiveShotsAtPointOptions,
  SharpnessProgress,
  UiSession,
} from '#shared/ipc.js';
import { isRegularFile } from './file-status.js';
import { posterIdFor } from './archiveposters.js';
import { createProgressThrottle } from './progressthrottle.js';
import type { PosterRegistration } from './archiveposters.js';

// Unchanged files are re-emitted in a tight synchronous loop; one IPC event (and one
// renderer re-render) per file would swamp the UI, which only shows a counter.
const SCAN_PROGRESS_INTERVAL_MS = 100;

export interface ArchiveServiceDeps {
  dbPath?: string;
  isDir?: (dirPath: string) => boolean;
  isFile?: (filePath: string) => boolean;
  getTools?: () => Promise<FfmpegToolPaths>;
  scanArchive?: typeof defaultScanArchive;
  listArchiveFlights?: typeof defaultListArchiveFlights;
  listArchiveFlightOverviews?: typeof defaultListArchiveFlightOverviews;
  nearArchive?: typeof defaultNearArchive;
  findShotsAtPoint?: typeof defaultFindShotsAtPoint;
  readArchivePointFraming?: typeof defaultReadArchivePointFraming;
  exportArchiveTracks?: typeof defaultExportArchiveTracks;
  exportArchiveMap?: typeof defaultExportArchiveMap;
  analyzeArchiveSharpness?: typeof defaultAnalyzeArchiveSharpness;
  withArchiveStore?: typeof defaultWithArchiveStore;
  openArchiveStore?: (dbPath: string) => ArchiveStore;
  registerPoster?: (clip: PosterRegistration) => string;
}

export interface ArchiveServiceOptions {
  getRoots: () => readonly string[];
  addRootState: (dir: string) => readonly string[];
  removeRootState: (dir: string) => readonly string[];
  onScanProgress?: (progress: ArchiveScanProgress) => void;
  onSharpnessProgress?: (progress: SharpnessProgress) => void;
  log?: (message: string) => void;
  deps?: ArchiveServiceDeps;
}

export interface ArchiveService {
  listRoots(): string[];
  addRoot(dir: string): string[];
  removeRoot(dir: string): string[];
  scan(roots?: string[]): Promise<{ scanned: number }>;
  cancelScan(): void;
  query(filters?: ArchiveQueryFilters): ArchiveQueryResult;
  /** Paths of the clips `query` would return, without reading tracks or registering posters. */
  queryClipPaths(filters?: ArchiveQueryFilters): string[];
  tagState(knownRevision?: unknown): { revision: number; suggestions?: string[] };
  editTag(raw: unknown): void;
  setFlightName(raw: unknown): string | null;
  findAtPoint(point: LatLon, radiusM?: number, includeGaze?: boolean): ArchiveNearHit[];
  findShotsAtPoint(point: LatLon, options?: ArchiveShotsAtPointOptions): ArchivePointShotMatch[];
  readPointFraming(
    clipPath: string,
    point: LatLon,
    options?: ArchivePointFramingOptions,
  ): ArchivePointFramingSample[];
  exportArchive(request: ArchiveExportRequest): void;
  pruneOffline(): number;
  resetIndex(): void;
  clipAvailability(clipPath: string): ArchiveAvailability | null;
  fileExists(filePath: string): boolean;
  analyzeSharpness?(clipPath: string): Promise<AnalyzeSharpnessResult>;
  cancelSharpness?(): void;
  close?(): void;
}

const BBOX_SCHEMA = strictShape(
  {
    minLat: z.number().finite(),
    maxLat: z.number().finite(),
    minLon: z.number().finite(),
    maxLon: z.number().finite(),
  },
  {
    invalid: 'invalid archive query bbox',
    unknownKey: (key) => `unknown archive query bbox key ${key}`,
  },
);

const QUERY_FILTERS_SCHEMA = strictShape(
  {
    bbox: BBOX_SCHEMA.optional(),
    afterMs: z.number().finite().optional(),
    beforeMs: z.number().finite().optional(),
    minDistanceM: z.number().finite().min(0).optional(),
    minDurationSec: z.number().finite().min(0).optional(),
    maxDurationSec: z.number().finite().min(0).optional(),
    hasGps: z.boolean().optional(),
    query: z.string().optional(),
    availability: z.enum(ARCHIVE_AVAILABILITIES).optional(),
    mediaType: z.enum(['video', 'photo']).optional(),
    segmentType: z.enum(SHOT_TYPES).optional(),
    minSmoothness: z.number().finite().min(0).max(1).optional(),
    folderRoot: z.string().min(1).optional(),
    flightId: z.string().min(1).optional(),
    detail: z.enum(['overview', 'full']).optional(),
  },
  {
    invalid: 'invalid archive query filters',
    unknownKey: (key) => `unknown archive query filter key ${key}`,
  },
);

const ARCHIVE_EXPORT_SCHEMA = strictShape(
  {
    outPath: z.string().min(1, { error: () => 'invalid archive export request: outPath' }),
    format: z.enum(ARCHIVE_EXPORT_FORMATS),
    filters: QUERY_FILTERS_SCHEMA.optional(),
    flightIds: z.array(z.string().min(1)).optional(),
    clipPaths: z.array(z.string().min(1)).optional(),
    redactLaunchM: z.number().finite().min(0).optional(),
    includeGaze: z.boolean().optional(),
    offline: z.boolean().optional(),
  },
  {
    invalid: 'invalid archive export request',
    unknownKey: (key) => `unknown archive export request key ${key}`,
  },
);

export function parseArchiveExportRequest(raw: unknown): ArchiveExportRequest {
  const parsed = parseValue(ARCHIVE_EXPORT_SCHEMA, raw);
  if (!path.isAbsolute(parsed.outPath)) {
    throw codedDesktopError(
      'OUTPUT_PATH_ABSOLUTE',
      `output path must be absolute: ${parsed.outPath}`,
    );
  }
  const ext = path.extname(parsed.outPath).toLowerCase();
  if (ext !== `.${parsed.format}`) {
    throw codedDesktopError(
      'INVALID_REQUEST',
      `archive export path extension (${ext || 'none'}) does not match format ${parsed.format}`,
    );
  }
  return parsed;
}

function withMediaType<T extends { mediaType?: MediaType }>(clip: T): T & { mediaType: MediaType } {
  return { ...clip, mediaType: clip.mediaType ?? DEFAULT_MEDIA_TYPE };
}

function scopeFlightClips<F extends ArchiveFlight>(
  flights: readonly F[],
  { folderRoot, flightId }: ArchiveQueryFilters,
): { flight: F; clips: F['clips'] }[] {
  const root = folderRoot ? path.resolve(folderRoot) : null;
  return flights.flatMap((flight) => {
    if (flightId !== undefined && flight.flightId !== flightId) return [];
    const clips = root ? flight.clips.filter((clip) => isWithinRoot(root, clip.path)) : flight.clips;
    return clips.length > 0 ? [{ flight, clips }] : [];
  });
}

function toListFilters(filters: ArchiveQueryFilters): ListFilters {
  const { folderRoot: _folderRoot, flightId: _flightId, detail: _detail, ...rest } = filters;
  return rest;
}

const POINT_SCHEMA = strictShape(
  {
    lat: z.number().finite().min(-90).max(90),
    lon: z.number().finite().min(-180).max(180),
  },
  {
    invalid: 'invalid archive lookup point',
    unknownKey: (key) => `unknown archive point key ${key}`,
  },
);

const SHOTS_AT_POINT_OPTIONS_SCHEMA = strictShape(
  {
    minDurationSec: z.number().finite().min(0).optional(),
    segmentType: z.enum(SHOT_TYPES).optional(),
    minSmoothness: z.number().finite().min(0).max(1).optional(),
    sortBy: z.enum(ARCHIVE_SHOTS_SORT_VALUES).optional(),
    availability: z.enum(ARCHIVE_AVAILABILITIES).optional(),
    tags: z.array(z.string()).optional(),
    includeTrack: z.boolean().optional(),
  },
  {
    invalid: 'invalid shots-at-point options',
    unknownKey: (key) => `unknown shots-at-point option key ${key}`,
  },
);

const POINT_FRAMING_OPTIONS_SCHEMA = strictShape(
  {
    startSec: z.number().finite().optional(),
    endSec: z.number().finite().optional(),
  },
  {
    invalid: 'invalid point framing options',
    unknownKey: (key) => `unknown point framing option key ${key}`,
  },
);

function defaultIsDir(dirPath: string): boolean {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch {
    return false;
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError';
}

function nextBackupPath(dbPath: string): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let candidate = `${dbPath}.bak-${stamp}`;
  let index = 1;
  while (['', ...SQLITE_SIDECAR_SUFFIXES].some((suffix) => fs.existsSync(`${candidate}${suffix}`))) {
    candidate = `${dbPath}.bak-${stamp}-${index}`;
    index += 1;
  }
  return candidate;
}

function requireArchiveRootPath(raw: unknown): string {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    throw codedDesktopError('ARCHIVE_ROOT_INVALID', 'archive folder path must not be empty');
  }
  return path.resolve(raw);
}

export function readArchiveSharpness(clipPath: string, dbPath = archiveDbPath()): UiSession['sharpness'] {
  const resolved = fs.realpathSync(clipPath);
  const stat = fs.statSync(resolved);
  return defaultWithArchiveStore(dbPath, (store) => {
    const run = store.latestSharpnessRun(archiveClipKey(resolved), {
      fingerprintKey: sharpnessFingerprintKey(stat.size, stat.mtimeMs),
    });
    return run
      ? store.readSharpnessSamples(run.runId).map(({ tSec, sharpnessScore }) => ({ tSec, sharpnessScore }))
      : undefined;
  });
}

export function createArchiveService(options: ArchiveServiceOptions): ArchiveService {
  const deps = options.deps ?? {};
  const dbPath = deps.dbPath ?? archiveDbPath();
  const isDir = deps.isDir ?? defaultIsDir;
  const isFile = deps.isFile ?? isRegularFile;
  const scanArchiveFn = deps.scanArchive ?? defaultScanArchive;
  const listArchiveFlightsFn = deps.listArchiveFlights ?? defaultListArchiveFlights;
  const listArchiveFlightOverviewsFn =
    deps.listArchiveFlightOverviews ??
    deps.listArchiveFlights ??
    defaultListArchiveFlightOverviews;
  const nearArchiveFn = deps.nearArchive ?? defaultNearArchive;
  const findShotsAtPointFn = deps.findShotsAtPoint ?? defaultFindShotsAtPoint;
  const readArchivePointFramingFn = deps.readArchivePointFraming ?? defaultReadArchivePointFraming;
  const exportArchiveTracksFn = deps.exportArchiveTracks ?? defaultExportArchiveTracks;
  const exportArchiveMapFn = deps.exportArchiveMap ?? defaultExportArchiveMap;
  const analyzeArchiveSharpnessFn = deps.analyzeArchiveSharpness ?? defaultAnalyzeArchiveSharpness;
  const withArchiveStoreFn = deps.withArchiveStore ?? defaultWithArchiveStore;
  const openArchiveStoreFn = deps.openArchiveStore ?? ((file: string) => new ArchiveStore(file));
  const registerPoster =
    deps.registerPoster ??
    ((clip: PosterRegistration): string => posterIdFor(clip.path, clip.mtimeMs, clip.size, clip.seekSec));
  const onScanProgress = options.onScanProgress ?? ((): void => {});
  const onSharpnessProgress = options.onSharpnessProgress ?? ((): void => {});
  const log = options.log ?? ((): void => {});
  const getTools =
    deps.getTools ??
    (async (): Promise<FfmpegToolPaths> => {
      throw new Error('ffmpeg tools not configured for archive scan');
    });

  let activeScan: AbortController | null = null;
  let activeSharpness: AbortController | null = null;
  // The renderer polls tagState every few seconds; reuse one connection instead of
  // reopening and re-validating the archive on every tick.
  let tagReader: ArchiveStore | null = null;

  const closeTagReader = (): void => {
    const reader = tagReader;
    tagReader = null;
    reader?.close();
  };

  const readTagState = <T>(read: (store: ArchiveStore) => T): T => {
    tagReader ??= openArchiveStoreFn(dbPath);
    try {
      return read(tagReader);
    } catch (error) {
      closeTagReader();
      throw error;
    }
  };

  return {
    listRoots(): string[] {
      return [...options.getRoots()];
    },

    addRoot(dir: string): string[] {
      const resolved = requireArchiveRootPath(dir);
      if (!isDir(resolved)) {
        throw codedDesktopError(
          'ARCHIVE_ROOT_INVALID',
          `archive folder is not a readable directory: ${resolved}`,
          { name: path.basename(resolved) || resolved },
        );
      }
      return [...options.addRootState(resolved)];
    },

    removeRoot(dir: string): string[] {
      const resolved = requireArchiveRootPath(dir);
      const next = [...options.removeRootState(resolved)];
      withArchiveStoreFn(dbPath, (store) => store.removeClipsUnder(resolved));
      return next;
    },

    async scan(roots?: string[]): Promise<{ scanned: number }> {
      if (activeScan !== null) {
        throw codedDesktopError('ARCHIVE_SCAN_RUNNING', 'an archive scan is already running');
      }
      const targets =
        roots === undefined
          ? [...options.getRoots()]
          : parseValue(z.array(z.string().min(1)), roots).map((dir) =>
              requireArchiveRootPath(dir),
            );

      if (targets.length === 0) {
        onScanProgress({
          phase: 'done',
          scanned: 0,
          total: 0,
          okCount: 0,
          noGpsCount: 0,
          errorCount: 0,
          status: 'done',
        });
        return { scanned: 0 };
      }

      const controller = new AbortController();
      activeScan = controller;
      let scanned = 0;
      let okCount = 0;
      let noGpsCount = 0;
      let errorCount = 0;
      const scanErrors: Array<{ path: string; message: string }> = [];
      const MAX_REPORTED_SCAN_ERRORS = 50;
      const activeRootPath = targets.length === 1 ? targets[0] : undefined;
      const countsPayload = () => ({
        ...(activeRootPath ? { rootPath: activeRootPath } : {}),
        okCount,
        noGpsCount,
        errorCount,
        ...(scanErrors.length > 0 ? { errors: [...scanErrors] } : {}),
      });
      onScanProgress({
        phase: 'scanning',
        scanned: 0,
        ...countsPayload(),
        status: 'running',
      });
      const recordProgress = createProgressThrottle(onScanProgress, SCAN_PROGRESS_INTERVAL_MS);

      try {
        const onlineRoots: string[] = [];
        const offlineRoots: string[] = [];
        for (const root of targets) {
          if (isDir(root)) onlineRoots.push(root);
          else offlineRoots.push(root);
        }

        // Only pass unreachable roots that already have indexed clips: scanRoots
        // throws ENOENT when prune is false and a missing root has zero indexed paths.
        const offlineWithClips =
          offlineRoots.length === 0
            ? []
            : withArchiveStoreFn(dbPath, (store) => {
                const indexedPaths = store.indexedPaths();
                return offlineRoots.filter((root) =>
                  indexedPaths.some((filePath) => isWithinRoot(root, filePath)),
                );
              });

        let totalScanned = 0;
        const onRecord = (record: ScanRecord) => {
          scanned += 1;
          if (record.status === 'ok') {
            okCount += 1;
          } else if (record.status === 'no-gps' || record.status === 'no-telemetry') {
            noGpsCount += 1;
          } else if (record.status === 'error') {
            errorCount += 1;
            if (scanErrors.length < MAX_REPORTED_SCAN_ERRORS) {
              scanErrors.push({
                path: record.path,
                message: record.error ?? 'Unreadable recording',
              });
            }
          }
          recordProgress.push({
            phase: 'scanning',
            scanned,
            currentPath: record.path,
            ...countsPayload(),
            status: 'running',
          });
        };

        if (onlineRoots.length > 0) {
          const onlineRecords = await scanArchiveFn(onlineRoots, {
            db: dbPath,
            recurse: true,
            prune: true,
            signal: controller.signal,
            getTools,
            omitTracks: true,
            onRecord,
          });
          totalScanned += onlineRecords.length;
        }

        if (offlineWithClips.length > 0) {
          controller.signal.throwIfAborted();
          const offlineRecords = await scanArchiveFn(offlineWithClips, {
            db: dbPath,
            recurse: true,
            prune: false,
            signal: controller.signal,
            getTools,
            omitTracks: true,
            onRecord,
          });
          totalScanned += offlineRecords.length;
        }

        recordProgress.flush();
        onScanProgress({
          phase: 'done',
          scanned: totalScanned,
          total: totalScanned,
          ...countsPayload(),
          status: 'done',
        });
        log(`archive scan complete: ${totalScanned} recording(s)`);
        return { scanned: totalScanned };
      } catch (error) {
        recordProgress.flush();
        if (controller.signal.aborted || isAbortError(error)) {
          onScanProgress({ phase: 'canceled', scanned, ...countsPayload(), status: 'canceled' });
          log('archive scan canceled');
          throw codedDesktopError('ARCHIVE_SCAN_CANCELED', 'archive scan canceled', undefined, error);
        }
        onScanProgress({ phase: 'error', scanned, ...countsPayload(), status: 'error' });
        throw error;
      } finally {
        recordProgress.cancel();
        if (activeScan === controller) activeScan = null;
      }
    },

    cancelScan(): void {
      activeScan?.abort();
    },

    query(filters?: ArchiveQueryFilters): ArchiveQueryResult {
      const parsed =
        filters === undefined ? {} : parseValue(QUERY_FILTERS_SCHEMA, filters);
      const listFilters = toListFilters(parsed);
      const rawFlights =
        parsed.detail === 'full'
          ? listArchiveFlightsFn(dbPath, listFilters)
          : listArchiveFlightOverviewsFn(dbPath, listFilters);
      const flights: ArchiveFlightDto[] = [];
      let totalCount = 0;
      let offlineCount = 0;

      for (const { flight, clips: matchedClips } of scopeFlightClips(rawFlights, parsed)) {
        const mappedClips = matchedClips.map((clip) => {
          totalCount += 1;
          if (clip.availability === 'offline') offlineCount += 1;
          const clipDto = withMediaType(clip);
          const registration: PosterRegistration = {
            path: clip.path,
            mediaType: clipDto.mediaType,
            mtimeMs: clip.mtimeMs,
            size: clip.size,
            durationSec: clip.video?.durationSec ?? null,
            availability: clip.availability,
          };
          const posterId = registerPoster(registration);
          return { ...clipDto, posterId };
        });
        flights.push({
          flightId: flight.flightId,
          ...(flight.name !== undefined ? { name: flight.name } : {}),
          clips: mappedClips,
          ...(flight.startMs !== undefined ? { startMs: flight.startMs } : {}),
        });
      }
      const offlineRoots = options.getRoots().filter((root) => !isDir(root));
      return offlineRoots.length > 0
        ? { flights, totalCount, offlineCount, offlineRoots }
        : { flights, totalCount, offlineCount };
    },

    queryClipPaths(filters?: ArchiveQueryFilters): string[] {
      const parsed =
        filters === undefined ? {} : parseValue(QUERY_FILTERS_SCHEMA, filters);
      const rawFlights = listArchiveFlightsFn(dbPath, toListFilters(parsed), { includeTrack: false });
      return scopeFlightClips(rawFlights, parsed).flatMap(({ clips }) => clips.map((clip) => clip.path));
    },

    tagState(knownRevision?: unknown) {
      const known = parseValue(z.number().int().nonnegative().optional(), knownRevision);
      return readTagState((store) => {
        const revision = store.currentRevision();
        return revision === known ? { revision } : { revision, suggestions: store.listTags() };
      });
    },

    editTag(raw: unknown): void {
      const edit = parseValue(z.strictObject({
        path: z.string().refine((file) => path.isAbsolute(file)),
        operation: z.enum(['add', 'remove']),
        tag: z.string(),
      }), raw);
      try {
        withArchiveStoreFn(dbPath, (store) => store.updateClipTags(archiveClipKey(edit.path), edit.operation, [edit.tag]));
      } catch (cause) {
        throw codedDesktopError('ARCHIVE_TAG_FAILED', errorMessage(cause), undefined, cause);
      }
    },

    setFlightName(raw: unknown): string | null {
      const edit = parseValue(z.strictObject({
        flightId: z.string().min(1),
        name: z.string().nullable(),
      }), raw);
      try {
        return withArchiveStoreFn(dbPath, (store) => store.setFlightName(edit.flightId, edit.name));
      } catch (cause) {
        throw codedDesktopError('ARCHIVE_FLIGHT_NAME_FAILED', errorMessage(cause), undefined, cause);
      }
    },

    findAtPoint(point: LatLon, radiusM?: number, includeGaze = true): ArchiveNearHit[] {
      const parsedPoint = parseValue(POINT_SCHEMA, point);
      const parsedRadius =
        radiusM === undefined
          ? undefined
          : parseValue(z.number().finite().positive(), radiusM);
      const parsedGaze = parseValue(z.boolean(), includeGaze);
      return nearArchiveFn(dbPath, parsedPoint, { radiusM: parsedRadius, includeGaze: parsedGaze })
        .map((hit) => ({ ...hit, clip: withMediaType(hit.clip) }));
    },

    findShotsAtPoint(
      point: LatLon,
      queryOptions?: ArchiveShotsAtPointOptions,
    ): ArchivePointShotMatch[] {
      const parsedPoint = parseValue(POINT_SCHEMA, point);
      const parsedOptions =
        queryOptions === undefined ? undefined : parseValue(SHOTS_AT_POINT_OPTIONS_SCHEMA, queryOptions);
      const matches = findShotsAtPointFn(dbPath, parsedPoint, parsedOptions);
      return matches.map((match) => {
        const clip = withMediaType(match.clip);
        const baseRegistration: PosterRegistration = {
          path: match.clip.path,
          mediaType: clip.mediaType,
          mtimeMs: match.clip.mtimeMs,
          size: match.clip.size,
          durationSec: match.clip.video?.durationSec ?? null,
          availability: match.availability,
        };
        const clipPosterId = registerPoster(baseRegistration);
        const shotPosterId =
          match.closestSampleTimeSec !== null
            ? registerPoster({ ...baseRegistration, seekSec: match.closestSampleTimeSec })
            : clipPosterId;
        return {
          ...match,
          posterId: shotPosterId,
          clip: { ...clip, posterId: clipPosterId },
        };
      });
    },

    readPointFraming(
      clipPath: string,
      point: LatLon,
      framingOptions?: ArchivePointFramingOptions,
    ): ArchivePointFramingSample[] {
      const parsedClipPath = parseValue(
        z.string().refine((value) => value.trim().length > 0, {
          error: () => 'clip path must not be empty',
        }),
        clipPath,
      );
      const parsedPoint = parseValue(POINT_SCHEMA, point);
      const parsedOptions =
        framingOptions === undefined
          ? undefined
          : parseValue(POINT_FRAMING_OPTIONS_SCHEMA, framingOptions);
      return readArchivePointFramingFn(dbPath, parsedClipPath, parsedPoint, parsedOptions);
    },

    exportArchive(request: ArchiveExportRequest): void {
      const parsed = parseArchiveExportRequest(request);
      const listFilters = parsed.filters ? toListFilters(parsed.filters) : undefined;
      const selection = {
        ...(parsed.flightIds !== undefined ? { flightIds: parsed.flightIds } : {}),
        ...(parsed.clipPaths !== undefined ? { clipKeys: parsed.clipPaths.map(archiveClipKey) } : {}),
      };
      try {
        if (parsed.format === 'html') {
          exportArchiveMapFn(dbPath, parsed.outPath, {
            ...selection,
            ...(listFilters ? { filters: listFilters } : {}),
            ...(parsed.redactLaunchM !== undefined ? { redactLaunchM: parsed.redactLaunchM } : {}),
            ...(parsed.includeGaze !== undefined ? { includeGaze: parsed.includeGaze } : {}),
            ...(parsed.offline !== undefined ? { offline: parsed.offline } : {}),
          });
        } else {
          exportArchiveTracksFn(dbPath, parsed.outPath, {
            ...selection,
            ...(listFilters ? { filters: listFilters } : {}),
            ...(parsed.redactLaunchM !== undefined ? { redactLaunchM: parsed.redactLaunchM } : {}),
          });
        }
        log(`archive export complete: ${parsed.outPath}`);
      } catch (error) {
        throw codedDesktopError(
          'ARCHIVE_EXPORT_FAILED',
          `archive export failed: ${errorMessage(error)}`,
          undefined,
          error,
        );
      }
    },

    pruneOffline(): number {
      return withArchiveStoreFn(dbPath, (store) => store.pruneOffline());
    },

    resetIndex(): void {
      if (activeScan !== null) {
        throw codedDesktopError('ARCHIVE_SCAN_RUNNING', 'an archive scan is already running');
      }
      // The reset replaces the database file, so the cached reader must not keep the old one open.
      closeTagReader();
      if (fs.existsSync(dbPath)) {
        let unsupportedSchema = false;
        try {
          withArchiveStoreFn(dbPath, () => {});
        } catch (error) {
          unsupportedSchema = classifyError(error).code === 'ARCHIVE_SCHEMA_UNSUPPORTED';
          if (!unsupportedSchema) throw error;
        }
        if (!unsupportedSchema) {
          throw codedDesktopError(
            'INVALID_REQUEST',
            'archive database schema is supported; reset is not needed',
          );
        }
        const backupPath = nextBackupPath(dbPath);
        fs.renameSync(dbPath, backupPath);
        for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
          const sidecar = `${dbPath}${suffix}`;
          if (fs.existsSync(sidecar)) {
            fs.renameSync(sidecar, `${backupPath}${suffix}`);
          }
        }
      } else {
        for (const suffix of SQLITE_SIDECAR_SUFFIXES) {
          fs.rmSync(`${dbPath}${suffix}`, { force: true });
        }
      }
      withArchiveStoreFn(dbPath, () => {});
      log('archive index reset');
    },

    clipAvailability(clipPath: string): ArchiveAvailability | null {
      const key = pathKey(clipPath);
      return withArchiveStoreFn(dbPath, (store) => store.availabilityOf(key));
    },

    fileExists(filePath: string): boolean {
      return isFile(path.resolve(filePath));
    },

    async analyzeSharpness(clipPath: string): Promise<AnalyzeSharpnessResult> {
      const resolved = path.resolve(clipPath);
      if (activeSharpness !== null) {
        activeSharpness.abort();
        activeSharpness = null;
      }
      const controller = new AbortController();
      activeSharpness = controller;
      let sampleCount = 0;
      const emitProgress = createProgressThrottle(onSharpnessProgress, SCAN_PROGRESS_INTERVAL_MS);
      const indexed = withArchiveStoreFn(dbPath, (store) => store.getClipByKey(archiveClipKey(resolved)));
      const durationSec = indexed?.record.video?.durationSec ?? undefined;

      onSharpnessProgress({
        clipPath: resolved,
        phase: 'running',
        samples: 0,
        ...(durationSec !== undefined ? { durationSec } : {}),
      });

      try {
        const result = await analyzeArchiveSharpnessFn(dbPath, resolved, {
          signal: controller.signal,
          getTools,
          onSample: (sample) => {
            sampleCount += 1;
            emitProgress.push({
              clipPath: resolved,
              phase: 'running',
              samples: sampleCount,
              currentSec: sample.tSec,
              ...(durationSec !== undefined ? { durationSec } : {}),
            });
          },
        });
        emitProgress.flush();
        const samples = withArchiveStoreFn(dbPath, (store) =>
          store
            .readSharpnessSamples(result.run.runId)
            .map(({ tSec, sharpnessScore }) => ({ tSec, sharpnessScore })),
        );
        onSharpnessProgress({
          clipPath: resolved,
          phase: 'done',
          samples: samples.length,
          ...(durationSec !== undefined ? { durationSec } : {}),
        });
        return { ok: true, samples, cached: result.cached };
      } catch (error) {
        emitProgress.flush();
        if (controller.signal.aborted) {
          onSharpnessProgress({
            clipPath: resolved,
            phase: 'canceled',
            samples: sampleCount,
            ...(durationSec !== undefined ? { durationSec } : {}),
          });
          return { ok: false, canceled: true };
        }
        onSharpnessProgress({
          clipPath: resolved,
          phase: 'error',
          samples: sampleCount,
          ...(durationSec !== undefined ? { durationSec } : {}),
        });
        const classified = classifyError(error);
        return {
          ok: false,
          code: classified.code,
          detail: classified.detail,
          ...(classified.params ? { params: classified.params } : {}),
        };
      } finally {
        if (activeSharpness === controller) {
          activeSharpness = null;
        }
      }
    },

    cancelSharpness(): void {
      if (activeSharpness !== null) {
        activeSharpness.abort();
      }
    },

    close(): void {
      closeTagReader();
    },
  };
}
