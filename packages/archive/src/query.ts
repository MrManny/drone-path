import { footprintContains } from 'drone-path-core/ground-footprint';
import type { GroundFootprint } from 'drone-path-core/ground-footprint';
import { isValidLatLon } from 'drone-path-core/geo';
import type { Bbox, LatLon } from 'drone-path-core/geo';
import type { KinematicShot, ShotType } from 'drone-path-core/shot-segmentation';
import { nearestOnTrack, radiusBbox } from 'drone-path-core/spatial';

import { zonedTimeMs } from './camera-time.js';
import { groupFlightMembers } from './flight-members.js';
import { MAX_GAZE_CONTINUITY_GAP_SEC, measureContinuousPointShots, projectGazeSample } from './gaze.js';
import type { PointFramingSample, PointShotRange } from './gaze.js';
import { SHOTS_AT_POINT_SORTS, comparePointShots } from './point-shots.js';
import type { PointFramingOptions, ShotsAtPointOptions } from './point-shots.js';
import { groupSamples } from './scan-track.js';
import type { MediaType, ScanRecord } from './scanner.js';
import { archiveClipKey, withArchiveSource } from './store.js';
import type { ArchiveSource, ArchiveStore, NearCandidates, SegmentFilter, TaggedIndexedClip } from './store.js';

export { parseDateBound } from './camera-time.js';
export { MAX_GAZE_CONTINUITY_GAP_SEC };
export type { PointFramingSample };
export type { PointFramingOptions, ShotsAtPointOptions, ShotsAtPointSort } from './point-shots.js';

export const DEFAULT_RADIUS_M = 100;
// Single source of truth for clip availability; the store's SQL CHECK pins the same literals.
// Owned here rather than store.ts because query.ts imports store.ts (a cycle would result).
export const ARCHIVE_AVAILABILITIES = ['online', 'offline'] as const;
export type ArchiveAvailability = (typeof ARCHIVE_AVAILABILITIES)[number];
export type ArchiveClip = ScanRecord & { availability: ArchiveAvailability; tags: string[] };
export type FlightListClip = ArchiveClip & { splitFromKey: string | null };

export interface ArchiveFlight {
  flightId: string;
  name?: string;
  clips: FlightListClip[];
  startMs?: number | null;
}

export interface ListFilters {
  bbox?: Bbox;
  afterMs?: number;
  beforeMs?: number;
  minDistanceM?: number;
  minDurationSec?: number;
  maxDurationSec?: number;
  hasGps?: boolean;
  query?: string;
  availability?: ArchiveAvailability;
  mediaType?: MediaType;
  segmentType?: ShotType;
  minSmoothness?: number;
  tags?: readonly string[];
}

export interface ArchiveSegment extends KinematicShot {
  clip: ArchiveClip;
}

export interface NearHit {
  clip: ArchiveClip;
  tSec: number;
  distanceM: number;
  matchType: 'track' | 'gaze';
  footprint?: GroundFootprint;
}

export interface PointShotMatch extends PointShotRange {
  clip: ArchiveClip;
  clipKey: string;
  availability: ArchiveAvailability;
}

export function segmentFilterOf({ segmentType, minSmoothness }: ListFilters): SegmentFilter | undefined {
  if (minSmoothness !== undefined && (!Number.isFinite(minSmoothness) || minSmoothness < 0 || minSmoothness > 1)) {
    throw new Error('expected a smoothness score between 0 and 1');
  }
  if (segmentType === undefined && minSmoothness === undefined) return undefined;
  return { segmentType, minSmoothness };
}

function validateDurationBounds({ minDurationSec, maxDurationSec }: ListFilters): void {
  if (minDurationSec !== undefined && (!Number.isFinite(minDurationSec) || minDurationSec < 0)) {
    throw new Error('expected a nonnegative minimum duration in seconds');
  }
  if (maxDurationSec !== undefined && (!Number.isFinite(maxDurationSec) || maxDurationSec < 0)) {
    throw new Error('expected a nonnegative maximum duration in seconds');
  }
}

function assertValidPoint(point: LatLon): void {
  if (!isValidLatLon(point)) {
    throw new Error('expected valid latitude and longitude');
  }
}

export function matchesMetadata(
  clip: ScanRecord,
  { afterMs, beforeMs, minDistanceM, minDurationSec, maxDurationSec, hasGps, query }: ListFilters,
): boolean {
  if (minDistanceM !== undefined &&
      (clip.telemetry === null || clip.telemetry.trackDistanceM < minDistanceM)) return false;
  if (hasGps !== undefined) {
    const clipHasGps = (clip.telemetry?.fixCount ?? 0) > 0;
    if (clipHasGps !== hasGps) return false;
  }
  if (minDurationSec !== undefined || maxDurationSec !== undefined) {
    const durationSec = clip.video?.durationSec;
    if (durationSec === null || durationSec === undefined) return false;
    if (minDurationSec !== undefined && durationSec < minDurationSec) return false;
    if (maxDurationSec !== undefined && durationSec > maxDurationSec) return false;
  }
  const needle = query?.trim().toLowerCase() ?? '';
  if (needle.length > 0 && !clip.path.toLowerCase().includes(needle)) return false;
  if (afterMs === undefined && beforeMs === undefined) return true;
  const time = clip.cameraCreationTime === null ? NaN : zonedTimeMs(clip.cameraCreationTime);
  return Number.isFinite(time) &&
    (afterMs === undefined || time >= afterMs) &&
    (beforeMs === undefined || time < beforeMs);
}

export function toClip({ record, availability, tags }: TaggedIndexedClip): ArchiveClip {
  return { ...record, availability, tags };
}

function matchingClips(
  store: ArchiveStore,
  filters: ListFilters,
  { overview = false, includeTrack = true }: { overview?: boolean; includeTrack?: boolean } = {},
  flightNames?: ReadonlyMap<string, string>,
) {
  validateDurationBounds(filters);
  const segmentFilter = segmentFilterOf(filters);
  const clipFilter = {
    bbox: filters.bbox, availability: filters.availability, mediaType: filters.mediaType, segmentFilter, tags: filters.tags,
  };
  const clips = !includeTrack
    ? store.listClips(clipFilter, { trackless: true })
    : overview
      ? store.listClipOverviews(clipFilter)
      : store.listClips(clipFilter);
  const needle = filters.query?.trim().toLowerCase() ?? '';
  return clips.flatMap((indexed) => {
    const clip = toClip(indexed);
    const flightNameMatches = needle.length > 0 &&
      (flightNames?.get(indexed.flight.flightId)?.toLowerCase().includes(needle) ?? false);
    const effectiveFilters = flightNameMatches ? { ...filters, query: undefined } : filters;
    return matchesMetadata(clip, effectiveFilters) ? [{ clip, flight: indexed.flight }] : [];
  });
}

/** With `includeTrack` off, each clip's `track` is empty. */
export function listArchive(
  db: ArchiveSource,
  filters: ListFilters = {},
  options: { includeTrack?: boolean } = {},
): ArchiveClip[] {
  return withArchiveSource(db, (store) =>
    matchingClips(store, filters, { includeTrack: options.includeTrack }).map(({ clip }) => clip),
  );
}

/** Like {@link listArchive}, but each clip's `track` is the small decimated overview, not the full track. */
export function listArchiveClipOverviews(db: ArchiveSource, filters: ListFilters = {}): ArchiveClip[] {
  return withArchiveSource(db, (store) => matchingClips(store, filters, { overview: true }).map(({ clip }) => clip));
}

/** Reads only the video metadata of the indexed clips at `paths`, keyed by the requested path. */
export function readArchiveVideos(db: ArchiveSource, paths: readonly string[]): Map<string, NonNullable<ScanRecord['video']>> {
  const keys = [...new Set(paths.map(archiveClipKey))];
  const videos = withArchiveSource(db, (store) => store.readClipVideos(keys));
  return new Map(paths.flatMap((file) => {
    const video = videos.get(archiveClipKey(file));
    return video ? [[file, video] as const] : [];
  }));
}

export function listArchiveVideos(db: ArchiveSource): { path: string; video: ScanRecord['video'] }[] {
  return withArchiveSource(db, (store) => store.indexedVideos());
}

export function setArchiveFlightName(db: ArchiveSource, flightId: string, name: string | null): string | null {
  return withArchiveSource(db, (store) => store.setFlightName(flightId, name));
}

/** With `includeTrack` off, each flight clip's `track` is empty. */
export function listArchiveFlights(
  db: ArchiveSource,
  filters: ListFilters = {},
  options: { overview?: boolean; includeTrack?: boolean } = {},
): ArchiveFlight[] {
  return withArchiveSource(db, (store) => {
    const allNames = filters.query?.trim() ? store.readFlightNames() : undefined;
    const flights = [...groupFlightMembers(
      matchingClips(
        store,
        filters,
        { overview: options.overview === true, includeTrack: options.includeTrack },
        allNames,
      ),
    )];
    const names = allNames ?? store.readFlightNames(flights.map(([id]) => id));
    // Filters can omit the clip that started a flight.
    const starts = options.overview
      ? store.readFlightStartTimes(flights.flatMap(([id, members]) => members[0].flight.order === 0 ? [] : [id]))
      : undefined;
    return flights.map(([flightId, members]) => {
      const clips = members.map(({ clip, flight }) => ({ ...clip, splitFromKey: flight.splitFromKey }));
      const name = names.get(flightId);
      const base: ArchiveFlight = name !== undefined ? { flightId, name, clips } : { flightId, clips };
      if (!options.overview) return base;
      const start = members[0].flight.order === 0
        ? clips[0].cameraCreationTime
        : starts?.get(flightId);
      const startMs = start ? zonedTimeMs(start) : NaN;
      return { ...base, startMs: Number.isFinite(startMs) ? startMs : null };
    });
  });
}

export function listArchiveFlightOverviews(db: ArchiveSource, filters: ListFilters = {}): ArchiveFlight[] {
  return listArchiveFlights(db, filters, { overview: true });
}

/** With `includeTrack` off, each segment's `clip.track` is empty. */
export function listArchiveSegments(db: ArchiveSource, filters: ListFilters = {}, includeTrack = true): ArchiveSegment[] {
  validateDurationBounds(filters);
  const segmentFilter = segmentFilterOf(filters);
  return withArchiveSource(db, (store) =>
    store.listSegments({
      bbox: filters.bbox,
      availability: filters.availability,
      segmentType: segmentFilter?.segmentType,
      minSmoothness: segmentFilter?.minSmoothness,
      tags: filters.tags,
      tracklessOnly: !includeTrack,
    }).flatMap(({ clip: indexed, segment }) => {
      const clip = toClip(indexed);
      return matchesMetadata(clip, filters) ? [{ clip, ...segment }] : [];
    }),
  );
}

export interface NearArchiveOptions {
  radiusM?: number;
  /** Also match points inside estimated camera ground footprints. */
  includeGaze?: boolean;
  tags?: readonly string[];
  /** With `includeTrack` off, each hit's `clip.track` is empty. */
  includeTrack?: boolean;
  mediaType?: MediaType;
}

export function nearArchive(
  db: ArchiveSource, point: LatLon,
  { radiusM = DEFAULT_RADIUS_M, includeGaze = false, tags, includeTrack = true, mediaType }: NearArchiveOptions = {},
): NearHit[] {
  return withArchiveSource(db, (store) => {
    const { selection: hits, fullTracks } = store.readNearSelection(
      radiusBbox(point, radiusM), includeGaze ? point : undefined, { mediaType, tags },
      (candidates) => {
        const matches = matchNearCandidates(point, radiusM, candidates);
        return { selection: matches, trackKeys: includeTrack ? [...new Set(matches.map(({ key }) => key))] : [] };
      },
    );
    if (includeTrack) for (const { key, hit } of hits) hit.clip.track = fullTracks.get(key) ?? [];
    // Stable sorting preserves clip-key order within each match type for equal distances.
    return hits.map(({ hit }) => hit).sort((a, b) => a.distanceM - b.distanceM);
  });
}

function matchNearCandidates(
  point: LatLon, radiusM: number, { tracks, gaze }: NearCandidates,
): { key: string; hit: NearHit }[] {
  const hits: { key: string; hit: NearHit }[] = [];
  for (const { clip, samples } of tracks) {
    const match = nearestOnTrack(point, groupSamples(samples));
    if (match !== null && match.distanceM <= radiusM) {
      hits.push({ key: clip.key, hit: { clip: toClip(clip), ...match, matchType: 'track' } });
    }
  }
  for (const { clip, samples } of gaze) {
    const match = samples.find(({ polygon }) => footprintContains(polygon, point));
    if (match) {
      hits.push({
        key: clip.key,
        hit: {
          clip: toClip(clip),
          tSec: match.tSec,
          distanceM: 0,
          matchType: 'gaze',
          footprint: match.polygon,
        },
      });
    }
  }
  return hits;
}

export function readArchiveClipTags(db: ArchiveSource, indexedPaths: readonly string[]): Map<string, string[]> {
  if (indexedPaths.length === 0) return new Map();
  const tags = withArchiveSource(db, (store) => store.readTagsForClips(indexedPaths.map(archiveClipKey)));
  return new Map(indexedPaths.map((file) => [file, tags.get(archiveClipKey(file)) ?? []]));
}

/** Updates an already-indexed path and returns its current tags without opening the recording. */
export function updateArchiveClipTags(
  db: ArchiveSource, indexedPath: string, operation: 'add' | 'remove', tags: readonly string[],
): string[] {
  return withArchiveSource(db, (store) => store.updateClipTags(archiveClipKey(indexedPath), operation, tags));
}

export function pruneArchiveOffline(db: ArchiveSource): number {
  return withArchiveSource(db, (store) => store.pruneOffline());
}

/**
 * Finds continuous camera-view shot ranges containing `point`, split at out-of-frame samples,
 * missing gaze samples (> {@link MAX_GAZE_CONTINUITY_GAP_SEC}), telemetry breaks, and motion segment boundaries.
 */
export function findShotsAtPoint(
  db: ArchiveSource,
  point: LatLon,
  options: ShotsAtPointOptions = {},
): PointShotMatch[] {
  assertValidPoint(point);
  validateDurationBounds({ minDurationSec: options.minDurationSec });
  segmentFilterOf({ segmentType: options.segmentType, minSmoothness: options.minSmoothness });
  const sortBy = options.sortBy ?? 'duration';
  if (!(SHOTS_AT_POINT_SORTS as readonly string[]).includes(sortBy)) {
    throw new Error(`unsupported sort order: ${String(sortBy)}`);
  }

  return withArchiveSource(db, (store) => {
    const includeTrack = options.includeTrack !== false;
    const { selection: matches, fullTracks } = store.readPointShotSelection(
      point,
      { availability: options.availability, mediaType: options.mediaType, tags: options.tags, includeTrack },
      (candidates) => {
        const selected: PointShotMatch[] = [];
        const trackKeys = new Set<string>();
        for (const { clip, gaze, segments, trackSegments } of candidates) {
          const ranges = measureContinuousPointShots(gaze, segments, trackSegments, point);
          for (const range of ranges) {
            if (options.minDurationSec !== undefined && range.durationSec < options.minDurationSec) continue;
            if (options.segmentType !== undefined && range.motionType !== options.segmentType) continue;
            if (options.minSmoothness !== undefined && range.smoothness < options.minSmoothness) continue;
            selected.push({
              clip: toClip(clip),
              clipKey: clip.key,
              availability: clip.availability,
              ...range,
            });
            trackKeys.add(clip.key);
          }
        }
        return { selection: selected, trackKeys: includeTrack ? [...trackKeys] : [] };
      },
    );
    if (includeTrack) {
      for (const match of matches) match.clip.track = fullTracks.get(match.clipKey) ?? [];
    }
    return matches.sort((a, b) => comparePointShots(a, b, sortBy));
  });
}

/**
 * Returns per-sample 2D frame-relative coordinates and center distances for an indexed clip against `point`.
 */
export function readArchivePointFraming(
  db: ArchiveSource,
  clipPath: string,
  point: LatLon,
  options: PointFramingOptions = {},
): PointFramingSample[] {
  assertValidPoint(point);
  if (
    (options.startSec !== undefined && !Number.isFinite(options.startSec))
    || (options.endSec !== undefined && !Number.isFinite(options.endSec))
  ) {
    throw new Error('expected finite framing time bounds');
  }
  const key = archiveClipKey(clipPath);
  const samples = withArchiveSource(db, (store) => store.readClipGaze(key));
  return [...samples]
    .sort((a, b) => a.tSec - b.tSec)
    .filter((sample) =>
      (options.startSec === undefined || sample.tSec >= options.startSec)
      && (options.endSec === undefined || sample.tSec <= options.endSec),
    )
    .map((sample) => projectGazeSample(sample, point));
}
