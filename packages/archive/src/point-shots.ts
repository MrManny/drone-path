import type { ShotType } from 'drone-path-core/shot-segmentation';

import type { PointShotRange } from './gaze.js';

export type ShotsAtPointSort = 'duration' | 'smoothness' | 'closest-to-center';

export interface ShotsAtPointOptions {
  minDurationSec?: number;
  segmentType?: ShotType;
  minSmoothness?: number;
  sortBy?: ShotsAtPointSort;
  availability?: 'online' | 'offline';
  tags?: readonly string[];
  includeTrack?: boolean;
}

export interface PointFramingOptions {
  startSec?: number;
  endSec?: number;
}

export type ComparablePointShot = Pick<
  PointShotRange, 'startSec' | 'endSec' | 'durationSec' | 'smoothness' | 'meanCenterDistancePct'
> & { clipKey: string };

function compareClipAndTime(a: ComparablePointShot, b: ComparablePointShot): number {
  if (a.clipKey !== b.clipKey) return a.clipKey < b.clipKey ? -1 : 1;
  if (a.startSec !== b.startSec) return a.startSec - b.startSec;
  return a.endSec - b.endSec;
}

export function comparePointShots(a: ComparablePointShot, b: ComparablePointShot, sortBy: ShotsAtPointSort): number {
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
