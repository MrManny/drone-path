import type { ShotType } from 'drone-path-core/shot-segmentation';

import type {
  ArchivePointShotMatch,
  ArchiveShotsAtPointOptions,
  ArchiveShotsAtPointSort,
  ArchiveTrackPoint,
} from '../../shared/ipc.js';

export type PointTrayTab = 'recordings' | 'shots';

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
  sortBy: 'duration',
};

export interface PreviewTrackSection {
  track: readonly (readonly ArchiveTrackPoint[])[];
  startSec: number;
  endSec: number;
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

function compareClipAndTime(a: ArchivePointShotMatch, b: ArchivePointShotMatch): number {
  if (a.clipKey !== b.clipKey) return a.clipKey < b.clipKey ? -1 : 1;
  if (a.startSec !== b.startSec) return a.startSec - b.startSec;
  return a.endSec - b.endSec;
}

/** Matches `packages/archive/src/query.ts` `comparePointShots` ordering and tie-breakers. */
export function comparePointShots(
  a: ArchivePointShotMatch,
  b: ArchivePointShotMatch,
  sortBy: ArchiveShotsAtPointSort,
): number {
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
