'use client';

import { useCallback, useMemo, useRef, useState } from 'react';

import type { LatLon } from 'drone-path-core/geo';
import type { ArchiveNearHit, ArchivePointShotMatch } from '../../shared/ipc.js';
import {
  DEFAULT_POINT_SHOT_FILTERS,
  filterAndSortPointShots,
  toShotsAtPointOptions,
} from '../lib/pointshots.js';
import type { PointShotFilterState, PointTrayTab } from '../lib/pointshots.js';
import { createRequestSequence } from '../lib/requestsequence.js';
import type { BridgeCalls } from './useBridgeCall.js';

const DEFAULT_POINT_QUERY_RADIUS_M = 100;
const UNFILTERED_SHOTS_OPTIONS = toShotsAtPointOptions(DEFAULT_POINT_SHOT_FILTERS);

type ShotsLoadStatus = 'idle' | 'loading' | 'loaded';

export interface PointQueryState {
  pointHits: ArchiveNearHit[] | null;
  pointShots: ArchivePointShotMatch[] | null;
  pointQueryCoord: LatLon | null;
  pointQueryLoading: boolean;
  pointShotsLoading: boolean;
  pointQueryActive: boolean;
  pointTrayTab: PointTrayTab;
  pointShotFilters: PointShotFilterState;
  setPointQueryActive: (active: boolean) => void;
  togglePointQuery: () => void;
  setPointTrayTab: (tab: PointTrayTab) => void;
  queryAtPoint: (point: LatLon, radiusM?: number) => Promise<void>;
  setPointShotFilters: (next: PointShotFilterState) => void;
  clearPointShotFilters: () => void;
  clearPointQuery: () => void;
}

export function usePointQuery(bridgeCalls: BridgeCalls): PointQueryState {
  const [pointHits, setPointHits] = useState<ArchiveNearHit[] | null>(null);
  const [rawPointShots, setRawPointShots] = useState<ArchivePointShotMatch[] | null>(null);
  const [pointQueryCoord, setPointQueryCoord] = useState<LatLon | null>(null);
  const [pointQueryLoading, setPointQueryLoading] = useState(false);
  const [pointShotsLoading, setPointShotsLoading] = useState(false);
  const [pointQueryActive, setPointQueryActive] = useState(false);
  const [pointTrayTab, setPointTrayTabState] = useState<PointTrayTab>('recordings');
  const [pointShotFilters, setPointShotFiltersState] = useState<PointShotFilterState>(
    DEFAULT_POINT_SHOT_FILTERS,
  );
  const [hitsSequence] = useState(createRequestSequence);
  const [shotsSequence] = useState(createRequestSequence);
  const coordRef = useRef<LatLon | null>(null);
  const pointTrayTabRef = useRef<PointTrayTab>('recordings');
  const shotsStatusRef = useRef<ShotsLoadStatus>('idle');
  const filtersRef = useRef<PointShotFilterState>(pointShotFilters);

  const runShotsQuery = useCallback(
    async (point: LatLon): Promise<void> => {
      await bridgeCalls.run('findArchiveShotsAtPoint', [point, UNFILTERED_SHOTS_OPTIONS], {
        isLatest: shotsSequence.next(),
        onStart: () => {
          shotsStatusRef.current = 'loading';
          setRawPointShots(null);
          setPointShotsLoading(true);
        },
        onValue: (shots) => {
          shotsStatusRef.current = 'loaded';
          setRawPointShots(shots);
        },
        onThrow: () => {
          shotsStatusRef.current = 'idle';
          setRawPointShots(null);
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
    shotsStatusRef.current = 'idle';
    pointTrayTabRef.current = 'recordings';
    setPointTrayTabState('recordings');
    setPointQueryCoord(null);
    setPointHits(null);
    setRawPointShots(null);
    setPointQueryLoading(false);
    setPointShotsLoading(false);
  }, [hitsSequence, shotsSequence]);

  const togglePointQuery = useCallback(() => {
    if (pointQueryActive) clearPointQuery();
    setPointQueryActive(!pointQueryActive);
  }, [clearPointQuery, pointQueryActive]);

  const setPointTrayTab = useCallback(
    (next: PointTrayTab) => {
      pointTrayTabRef.current = next;
      setPointTrayTabState(next);
      if (next === 'shots' && coordRef.current !== null && shotsStatusRef.current === 'idle') {
        void runShotsQuery(coordRef.current);
      }
    },
    [runShotsQuery],
  );

  const queryAtPoint = useCallback(
    async (point: LatLon, radiusM: number = DEFAULT_POINT_QUERY_RADIUS_M): Promise<void> => {
      coordRef.current = point;
      const shouldFetchShots = pointTrayTabRef.current === 'shots';
      if (!shouldFetchShots) {
        shotsSequence.invalidate();
        shotsStatusRef.current = 'idle';
        setRawPointShots(null);
        setPointShotsLoading(false);
      }
      const hitsPromise = bridgeCalls.run('findArchiveAtPoint', [point, radiusM, true], {
        clearError: true,
        isLatest: hitsSequence.next(),
        onStart: () => {
          setPointQueryCoord(point);
          setPointHits(null);
          if (!shouldFetchShots) setRawPointShots(null);
          setPointQueryLoading(true);
        },
        onValue: setPointHits,
        onThrow: () => {
          shotsSequence.invalidate();
          shotsStatusRef.current = 'idle';
          coordRef.current = null;
          pointTrayTabRef.current = 'recordings';
          setPointTrayTabState('recordings');
          setPointQueryCoord(null);
          setPointHits(null);
          setRawPointShots(null);
          setPointShotsLoading(false);
        },
        onSettled: () => setPointQueryLoading(false),
      });
      const shotsPromise = shouldFetchShots ? runShotsQuery(point) : Promise.resolve();
      await Promise.all([hitsPromise, shotsPromise]);
    },
    [bridgeCalls, hitsSequence, runShotsQuery, shotsSequence],
  );

  const setPointShotFilters = useCallback((next: PointShotFilterState) => {
    filtersRef.current = next;
    setPointShotFiltersState(next);
  }, []);

  const clearPointShotFilters = useCallback(() => {
    setPointShotFilters({
      ...DEFAULT_POINT_SHOT_FILTERS,
      sortBy: filtersRef.current.sortBy,
    });
  }, [setPointShotFilters]);

  const pointShots = useMemo(
    () => (rawPointShots === null ? null : filterAndSortPointShots(rawPointShots, pointShotFilters)),
    [rawPointShots, pointShotFilters],
  );

  return {
    pointHits,
    pointShots,
    pointQueryCoord,
    pointQueryLoading,
    pointShotsLoading,
    pointQueryActive,
    pointTrayTab,
    pointShotFilters,
    setPointQueryActive,
    togglePointQuery,
    setPointTrayTab,
    queryAtPoint,
    setPointShotFilters,
    clearPointShotFilters,
    clearPointQuery,
  };
}
