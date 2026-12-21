import { comparePointShots } from 'drone-path-archive/point-shots';
import type { LatLon } from 'drone-path-core/geo';
import type { GroundFootprint } from 'drone-path-core/ground-footprint';
import type { ShotType } from 'drone-path-core/shot-segmentation';

import { fixed } from '../../shared/desktop-i18n/loader.js';
import type { Translate } from '../../shared/desktop-i18n/loader.js';
import type {
  ArchiveNearHit,
  ArchivePointShotMatch,
  ArchiveShotsAtPointOptions,
  ArchiveShotsAtPointSort,
  ArchiveTrackPoint,
} from '../../shared/ipc.js';

export type PointTrayTab = 'recordings' | 'shots';

export const LANDMARK_PROXIMITY_RADIUS_M = 250;

export interface PointShotFilterState {
  minDurationSec: number;
  segmentType: ShotType | '';
  minSmoothness: number | null;
  sortBy: ArchiveShotsAtPointSort;
}

export const DEFAULT_POINT_SHOT_FILTERS: PointShotFilterState = {
  minDurationSec: 0,
  segmentType: '',
  minSmoothness: null,
  sortBy: 'closest-to-center',
};

export interface PreviewTrackSection {
  track: readonly (readonly ArchiveTrackPoint[])[];
  startSec: number;
  endSec: number;
}

export interface LandmarkGazeCone {
  key: string;
  clipPath: string;
  footprint: GroundFootprint;
}

export function landmarkShotKey(
  shot: Pick<ArchivePointShotMatch, 'startSec' | 'endSec'> & { clip: { path: string } },
): string {
  return `${shot.clip.path}#${shot.startSec}-${shot.endSec}`;
}

export interface LandmarkProximitySummary {
  gazeCones: LandmarkGazeCone[];
  srtNearbyHits: ArchiveNearHit[];
  allNearbyTrackHits: ArchiveNearHit[];
  showFallbackBanner: boolean;
}

/** Formats coordinates as e.g. `46.7554° N, 14.4532° E` without implying reverse geocoding. */
export function formatLandmarkCoords(coord: LatLon, t: Translate): string {
  const latDir = coord.lat < 0 ? 'S' : 'N';
  const lonDir = coord.lon < 0 ? 'W' : 'E';
  return t('atlasLandmark.coordinate', {
    lat: fixed(Math.abs(coord.lat), 4),
    latDir,
    lon: fixed(Math.abs(coord.lon), 4),
    lonDir,
  });
}

/** Formats a shot timestamp as `MM:SS` (e.g. `00:30`), or `H:MM:SS` for clips >= 1 hour. */
export function formatLandmarkTimestamp(sec: number): string {
  const total = Math.max(0, Math.round(Number.isFinite(sec) ? sec : 0));
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function landmarkShotKeyframeSec(
  shot: Pick<ArchivePointShotMatch, 'closestSampleTimeSec' | 'startSec' | 'endSec'>,
): number {
  if (shot.closestSampleTimeSec !== null && Number.isFinite(shot.closestSampleTimeSec)) {
    return shot.closestSampleTimeSec;
  }
  return (shot.startSec + shot.endSec) / 2;
}

/** Extracts per-pass camera view cones and nearby SRT/track fallback hits from landmark query results. */
export function partitionLandmarkProximityHits(
  hits: readonly ArchiveNearHit[] | null,
  shots: readonly ArchivePointShotMatch[] | null,
): LandmarkProximitySummary {
  const gazeCones: LandmarkGazeCone[] = [];
  const seenConeKeys = new Set<string>();
  const shotConeClipPaths = new Set<string>();
  const shotClipPaths = new Set((shots ?? []).map((shot) => shot.clip.path));
  const seenTrackPaths = new Set<string>();
  const srtNearbyHits: ArchiveNearHit[] = [];
  const allNearbyTrackHits: ArchiveNearHit[] = [];

  for (const shot of shots ?? []) {
    if (!shot.footprint) continue;
    const key = landmarkShotKey(shot);
    if (seenConeKeys.has(key)) continue;
    seenConeKeys.add(key);
    shotConeClipPaths.add(shot.clip.path);
    gazeCones.push({ key, clipPath: shot.clip.path, footprint: shot.footprint });
  }

  for (const hit of hits ?? []) {
    if (
      hit.matchType === 'gaze' &&
      hit.footprint &&
      !shotConeClipPaths.has(hit.clip.path) &&
      !seenConeKeys.has(hit.clip.path)
    ) {
      seenConeKeys.add(hit.clip.path);
      gazeCones.push({ key: hit.clip.path, clipPath: hit.clip.path, footprint: hit.footprint });
    } else if (hit.matchType === 'track' && !seenTrackPaths.has(hit.clip.path)) {
      seenTrackPaths.add(hit.clip.path);
      if (!shotClipPaths.has(hit.clip.path)) {
        allNearbyTrackHits.push(hit);
        if (hit.clip.telemetry?.source === 'srt') {
          srtNearbyHits.push(hit);
        }
      }
    }
  }

  allNearbyTrackHits.sort((a, b) => a.distanceM - b.distanceM);
  srtNearbyHits.sort((a, b) => a.distanceM - b.distanceM);

  const showFallbackBanner =
    srtNearbyHits.length > 0 || (shots !== null && shots.length === 0 && allNearbyTrackHits.length > 0);

  return {
    gazeCones,
    srtNearbyHits,
    allNearbyTrackHits,
    showFallbackBanner,
  };
}

export function countActivePointShotFilters(filters: PointShotFilterState): number {
  return (
    Number(filters.minDurationSec > 0) +
    Number(filters.segmentType !== '') +
    Number(filters.minSmoothness !== null && filters.minSmoothness > 0)
  );
}

export function toShotsAtPointOptions(filters: PointShotFilterState): ArchiveShotsAtPointOptions {
  return {
    ...(filters.minDurationSec > 0 ? { minDurationSec: filters.minDurationSec } : {}),
    ...(filters.segmentType !== '' ? { segmentType: filters.segmentType } : {}),
    ...(filters.minSmoothness !== null && filters.minSmoothness > 0
      ? { minSmoothness: filters.minSmoothness }
      : {}),
    sortBy: filters.sortBy,
    includeTrack: true,
  };
}

export function matchesPointShotFilters(
  shot: ArchivePointShotMatch,
  filters: PointShotFilterState,
): boolean {
  if (filters.minDurationSec > 0 && shot.durationSec < filters.minDurationSec) return false;
  if (filters.segmentType !== '' && shot.motionType !== filters.segmentType) return false;
  if (filters.minSmoothness !== null && filters.minSmoothness > 0 && shot.smoothness < filters.minSmoothness) {
    return false;
  }
  return true;
}

/** Derives filtered and sorted point shots client-side from the cached unfiltered archive response. */
export function filterAndSortPointShots(
  shots: readonly ArchivePointShotMatch[],
  filters: PointShotFilterState,
): ArchivePointShotMatch[] {
  return shots
    .filter((shot) => matchesPointShotFilters(shot, filters))
    .sort((a, b) => comparePointShots(a, b, filters.sortBy));
}

function interpolatePoint(a: ArchiveTrackPoint, b: ArchiveTrackPoint, targetSec: number): ArchiveTrackPoint {
  const span = b.tSec - a.tSec;
  if (!(span > 0)) return { lat: a.lat, lon: a.lon, tSec: targetSec };
  const f = Math.max(0, Math.min(1, (targetSec - a.tSec) / span));
  return {
    lat: a.lat + (b.lat - a.lat) * f,
    lon: a.lon + (b.lon - a.lon) * f,
    tSec: targetSec,
  };
}

/** Extracts the portions of `track` that fall within `[startSec, endSec]`, interpolating segment boundaries. */
export function sliceTrackSection(
  track: readonly (readonly ArchiveTrackPoint[])[],
  startSec: number,
  endSec: number,
): ArchiveTrackPoint[][] {
  if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || endSec < startSec) return [];
  const sliced: ArchiveTrackPoint[][] = [];
  for (const segment of track) {
    if (segment.length === 0) continue;
    let current: ArchiveTrackPoint[] = [];
    const flush = () => {
      if (current.length > 0) {
        sliced.push(current);
        current = [];
      }
    };
    for (let i = 0; i < segment.length; i += 1) {
      const point = segment[i];
      const prev = i > 0 ? segment[i - 1] : undefined;
      if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon) || !Number.isFinite(point.tSec)) {
        flush();
        continue;
      }
      if (prev && Number.isFinite(prev.tSec) && Number.isFinite(prev.lat) && Number.isFinite(prev.lon)) {
        if (prev.tSec < startSec && point.tSec >= startSec) {
          current.push(interpolatePoint(prev, point, startSec));
        }
        if (prev.tSec <= endSec && point.tSec > endSec) {
          if (current.length > 0 || prev.tSec >= startSec) {
            current.push(interpolatePoint(prev, point, endSec));
          }
          flush();
        }
      }
      if (point.tSec >= startSec && point.tSec <= endSec) {
        const last = current.at(-1);
        if (!last || last.tSec !== point.tSec || last.lat !== point.lat || last.lon !== point.lon) {
          current.push(point);
        }
      } else if (point.tSec > endSec) {
        flush();
      }
    }
    flush();
  }
  return sliced;
}
