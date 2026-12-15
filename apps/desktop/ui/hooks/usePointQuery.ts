'use client';

import { useCallback, useRef, useState } from 'react';

import type { LatLon } from 'drone-path-core/geo';
import type { ArchiveNearHit, ArchivePointShotMatch } from '../../shared/ipc.js';
import {
  DEFAULT_POINT_SHOT_FILTERS,
  toShotsAtPointOptions,
} from '../lib/pointshots.js';
import type { PointShotFilterState } from '../lib/pointshots.js';
import { createRequestSequence } from '../lib/requestsequence.js';
import type { BridgeCalls } from './useBridgeCall.js';

const DEFAULT_POINT_QUERY_RADIUS_M = 100;

export interface PointQueryState {
  pointHits: ArchiveNearHit[] | null;
  pointShots: ArchivePointShotMatch[] | null;
  pointQueryCoord: LatLon | null;
  pointQueryLoading: boolean;
  pointShotsLoading: boolean;
  pointQueryActive: boolean;
  pointShotFilters: PointShotFilterState;
  setPointQueryActive: (active: boolean) => void;
  togglePointQuery: () => void;
  queryAtPoint: (point: LatLon, radiusM?: number) => Promise<void>;
  setPointShotFilters: (next: PointShotFilterState) => void;
  clearPointShotFilters: () => void;
  clearPointQuery: () => void;
}

export function usePointQuery(bridgeCalls: BridgeCalls): PointQueryState {
  const [pointHits, setPointHits] = useState<ArchiveNearHit[] | null>(null);
  const [pointShots, setPointShots] = useState<ArchivePointShotMatch[] | null>(null);
  const [pointQueryCoord, setPointQueryCoord] = useState<LatLon | null>(null);
  const [pointQueryLoading, setPointQueryLoading] = useState(false);
  const [pointShotsLoading, setPointShotsLoading] = useState(false);
  const [pointQueryActive, setPointQueryActive] = useState(false);
  const [pointShotFilters, setPointShotFiltersState] = useState<PointShotFilterState>(
    DEFAULT_POINT_SHOT_FILTERS,
  );
  const [hitsSequence] = useState(createRequestSequence);
  const [shotsSequence] = useState(createRequestSequence);
  const coordRef = useRef<LatLon | null>(null);
  const filtersRef = useRef<PointShotFilterState>(pointShotFilters);

  const runShotsQuery = useCallback(
    async (point: LatLon, filters: PointShotFilterState, clearExisting: boolean): Promise<void> => {
      await bridgeCalls.run('findArchiveShotsAtPoint', [point, toShotsAtPointOptions(filters)], {
        isLatest: shotsSequence.next(),
        onStart: () => {
          if (clearExisting) setPointShots(null);
          setPointShotsLoading(true);
        },
        onValue: setPointShots,
        onThrow: () => {
          setPointShots(null);
        },
        onSettled: () => setPointShotsLoading(false),
      });
    },
    [bridgeCalls, shotsSequence],
  );

  const clearPointQuery = useCallback(() => {
    hitsSequence.invalidate();
    shotsSequence.invalidate();
    coordRef.current = null;
    setPointQueryCoord(null);
    setPointHits(null);
    setPointShots(null);
    setPointQueryLoading(false);
    setPointShotsLoading(false);
  }, [hitsSequence, shotsSequence]);

  const togglePointQuery = useCallback(() => {
    if (pointQueryActive) clearPointQuery();
    setPointQueryActive(!pointQueryActive);
  }, [clearPointQuery, pointQueryActive]);

  const queryAtPoint = useCallback(
    async (point: LatLon, radiusM: number = DEFAULT_POINT_QUERY_RADIUS_M): Promise<void> => {
      coordRef.current = point;
      const hitsPromise = bridgeCalls.run('findArchiveAtPoint', [point, radiusM, true], {
        clearError: true,
        isLatest: hitsSequence.next(),
        onStart: () => {
          setPointQueryCoord(point);
          setPointHits(null);
          setPointShots(null);
          setPointQueryLoading(true);
        },
        onValue: setPointHits,
        onThrow: () => {
          shotsSequence.invalidate();
          coordRef.current = null;
          setPointQueryCoord(null);
          setPointHits(null);
          setPointShots(null);
          setPointShotsLoading(false);
        },
        onSettled: () => setPointQueryLoading(false),
      });
      const shotsPromise = runShotsQuery(point, filtersRef.current, true);
      await Promise.all([hitsPromise, shotsPromise]);
    },
    [bridgeCalls, hitsSequence, runShotsQuery, shotsSequence],
  );

  const setPointShotFilters = useCallback(
    (next: PointShotFilterState) => {
      filtersRef.current = next;
      setPointShotFiltersState(next);
      if (coordRef.current) {
        void runShotsQuery(coordRef.current, next, false);
      }
    },
    [runShotsQuery],
  );

  const clearPointShotFilters = useCallback(() => {
    setPointShotFilters({
      ...DEFAULT_POINT_SHOT_FILTERS,
      sortBy: filtersRef.current.sortBy,
    });
  }, [setPointShotFilters]);

  return {
    pointHits,
    pointShots,
    pointQueryCoord,
    pointQueryLoading,
    pointShotsLoading,
    pointQueryActive,
    pointShotFilters,
    setPointQueryActive,
    togglePointQuery,
    queryAtPoint,
    setPointShotFilters,
    clearPointShotFilters,
    clearPointQuery,
  };
}
