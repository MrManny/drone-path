import type { ShotType } from 'drone-path-core/shot-segmentation';

import type {
  ArchiveShotsAtPointOptions,
  ArchiveShotsAtPointSort,
  ArchiveTrackPoint,
} from '../../shared/ipc.js';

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
