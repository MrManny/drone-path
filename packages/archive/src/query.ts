import { footprintContains } from 'drone-path-core/ground-footprint';
import type { GroundFootprint } from 'drone-path-core/ground-footprint';
import type { Bbox, LatLon } from 'drone-path-core/geo';
import type { KinematicShot, ShotType } from 'drone-path-core/shot-segmentation';
import { nearestOnTrack, radiusBbox } from 'drone-path-core/spatial';

import { zonedTimeMs } from './camera-time.js';
import { groupFlightMembers } from './flight-members.js';
import { MAX_GAZE_CONTINUITY_GAP_SEC, measureContinuousPointShots, projectGazeSample } from './gaze.js';
import type { PointFramingSample, PointShotRange } from './gaze.js';
import { groupSamples } from './scan-track.js';
import type { ScanRecord } from './scanner.js';
import { archiveClipKey, withArchiveStore } from './store.js';
import type { ArchiveStore, IndexedClip, NearCandidates, SegmentFilter, TaggedIndexedClip } from './store.js';

export { parseDateBound } from './camera-time.js';
export { MAX_GAZE_CONTINUITY_GAP_SEC };
export type { PointFramingSample };

export const DEFAULT_RADIUS_M = 100;
export type ArchiveAvailability = IndexedClip['availability'];
export type ArchiveClip = ScanRecord & { availability: ArchiveAvailability; tags: string[] };
export type FlightListClip = ArchiveClip & { splitFromKey: string | null };

export interface ArchiveFlight {
  flightId: string;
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

export type ShotsAtPointSort = 'duration' | 'smoothness' | 'closest-to-center';

export interface ShotsAtPointOptions {
  minDurationSec?: number;
  segmentType?: ShotType;
  minSmoothness?: number;
  sortBy?: ShotsAtPointSort;
  availability?: ArchiveAvailability;
  tags?: readonly string[];
  includeTrack?: boolean;
}

export interface PointShotMatch extends PointShotRange {
  clip: ArchiveClip;
  clipKey: string;
  availability: ArchiveAvailability;
}

export interface PointFramingOptions {
  startSec?: number;
  endSec?: number;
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
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon) || Math.abs(point.lat) >= 90 || Math.abs(point.lon) > 180) {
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

function matchingClips(store: ArchiveStore, filters: ListFilters, overview = false) {
  validateDurationBounds(filters);
  const segmentFilter = segmentFilterOf(filters);
  const clips = overview
    ? store.listClipOverviews(filters.bbox, filters.availability, segmentFilter, filters.tags)
    : store.listClips(filters.bbox, filters.availability, segmentFilter, filters.tags);
  return clips.flatMap((indexed) => {
    const clip = toClip(indexed);
    return matchesMetadata(clip, filters) ? [{ clip, flight: indexed.flight }] : [];
  });
}

export function listArchive(db: string, filters: ListFilters = {}): ArchiveClip[] {
  return withArchiveStore(db, (store) => matchingClips(store, filters).map(({ clip }) => clip));
}

/** Like {@link listArchive}, but each clip's `track` is the small decimated overview, not the full track. */
export function listArchiveClipOverviews(db: string, filters: ListFilters = {}): ArchiveClip[] {
  return withArchiveStore(db, (store) => matchingClips(store, filters, true).map(({ clip }) => clip));
}

/** Reads only the video metadata of the indexed clips at `paths`, keyed by the requested path. */
export function readArchiveVideos(db: string, paths: readonly string[]): Map<string, NonNullable<ScanRecord['video']>> {
  const keys = [...new Set(paths.map(archiveClipKey))];
  const videos = withArchiveStore(db, (store) => store.readClipVideos(keys));
  return new Map(paths.flatMap((file) => {
    const video = videos.get(archiveClipKey(file));
    return video ? [[file, video] as const] : [];
  }));
}

export function listArchiveVideos(db: string): { path: string; video: ScanRecord['video'] }[] {
  return withArchiveStore(db, (store) => store.indexedVideos());
}

export function listArchiveFlights(
  db: string,
  filters: ListFilters = {},
  options: { overview?: boolean } = {},
): ArchiveFlight[] {
  return withArchiveStore(db, (store) => {
    const flights = [...groupFlightMembers(matchingClips(store, filters, options.overview === true))];
    // Filters can omit the clip that started a flight.
    const starts = options.overview
      ? store.readFlightStartTimes(flights.flatMap(([id, members]) => members[0].flight.order === 0 ? [] : [id]))
      : undefined;
    return flights.map(([flightId, members]) => {
      const clips = members.map(({ clip, flight }) => ({ ...clip, splitFromKey: flight.splitFromKey }));
      if (!options.overview) return { flightId, clips };
      const start = members[0].flight.order === 0
        ? clips[0].cameraCreationTime
        : starts?.get(flightId);
      const startMs = start ? zonedTimeMs(start) : NaN;
      return { flightId, clips, startMs: Number.isFinite(startMs) ? startMs : null };
    });
  });
}

export function listArchiveFlightOverviews(db: string, filters: ListFilters = {}): ArchiveFlight[] {
  return listArchiveFlights(db, filters, { overview: true });
}

/** With `includeTrack` off, each segment's `clip.track` is empty. */
export function listArchiveSegments(db: string, filters: ListFilters = {}, includeTrack = true): ArchiveSegment[] {
  validateDurationBounds(filters);
  const segmentFilter = segmentFilterOf(filters);
  return withArchiveStore(db, (store) =>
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

/** With `includeTrack` off, each hit's `clip.track` is empty. */
export function nearArchive(
  db: string, point: LatLon, radiusM: number = DEFAULT_RADIUS_M, includeGaze = false, tags?: readonly string[],
  includeTrack = true,
): NearHit[] {
  return withArchiveStore(db, (store) => {
    const { selection: hits, fullTracks } = store.readNearSelection(
      radiusBbox(point, radiusM), includeGaze ? point : undefined, tags,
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

export function readArchiveClipTags(db: string, indexedPaths: readonly string[]): Map<string, string[]> {
  if (indexedPaths.length === 0) return new Map();
  const tags = withArchiveStore(db, (store) => store.readTagsForClips(indexedPaths.map(archiveClipKey)));
  return new Map(indexedPaths.map((file) => [file, tags.get(archiveClipKey(file)) ?? []]));
}

/** Updates an already-indexed path and returns its current tags without opening the recording. */
export function updateArchiveClipTags(
  db: string, indexedPath: string, operation: 'add' | 'remove', tags: readonly string[],
): string[] {
  return withArchiveStore(db, (store) => store.updateClipTags(archiveClipKey(indexedPath), operation, tags));
}

export function pruneArchiveOffline(db: string): number {
  return withArchiveStore(db, (store) => store.pruneOffline());
}

function compareClipAndTime(a: PointShotMatch, b: PointShotMatch): number {
  if (a.clipKey !== b.clipKey) return a.clipKey < b.clipKey ? -1 : 1;
  if (a.startSec !== b.startSec) return a.startSec - b.startSec;
  return a.endSec - b.endSec;
}

function comparePointShots(a: PointShotMatch, b: PointShotMatch, sortBy: ShotsAtPointSort): number {
  let primary = 0;
  if (sortBy === 'duration') {
    primary = b.durationSec - a.durationSec;
  } else if (sortBy === 'smoothness') {
    primary = b.smoothness - a.smoothness;
  } else {
    if (a.meanCenterDistancePct === null && b.meanCenterDistancePct !== null) primary = 1;
    else if (a.meanCenterDistancePct !== null && b.meanCenterDistancePct === null) primary = -1;
    else if (a.meanCenterDistancePct !== null && b.meanCenterDistancePct !== null) {
      primary = a.meanCenterDistancePct - b.meanCenterDistancePct;
    }
  }
  return primary !== 0 ? primary : compareClipAndTime(a, b);
}

/**
 * Finds continuous camera-view shot ranges containing `point`, split at out-of-frame samples,
 * missing gaze samples (> {@link MAX_GAZE_CONTINUITY_GAP_SEC}), telemetry breaks, and motion segment boundaries.
 */
export function findShotsAtPoint(
  db: string,
  point: LatLon,
  options: ShotsAtPointOptions = {},
): PointShotMatch[] {
  assertValidPoint(point);
  validateDurationBounds({ minDurationSec: options.minDurationSec });
  segmentFilterOf({ segmentType: options.segmentType, minSmoothness: options.minSmoothness });
  const sortBy = options.sortBy ?? 'duration';
  if (sortBy !== 'duration' && sortBy !== 'smoothness' && sortBy !== 'closest-to-center') {
    throw new Error(`unsupported sort order: ${String(sortBy)}`);
  }

  return withArchiveStore(db, (store) => {
    const includeTrack = options.includeTrack !== false;
    const { selection: matches, fullTracks } = store.readPointShotSelection(
      point,
      { availability: options.availability, tags: options.tags, includeTrack },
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
  db: string,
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
  const samples = withArchiveStore(db, (store) => store.readClipGaze(key));
  return [...samples]
    .sort((a, b) => a.tSec - b.tSec)
    .filter((sample) =>
      (options.startSec === undefined || sample.tSec >= options.startSec)
      && (options.endSec === undefined || sample.tSec <= options.endSec),
    )
    .map((sample) => projectGazeSample(sample, point));
}
