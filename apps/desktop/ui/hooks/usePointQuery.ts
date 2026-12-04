'use client';

import { useCallback, useState } from 'react';

import type { LatLon } from 'drone-path-core/geo';
import type { ArchiveNearHit } from '../../shared/ipc.js';
import { createRequestSequence } from '../lib/requestsequence.js';
import type { BridgeCalls } from './useBridgeCall.js';

const DEFAULT_POINT_QUERY_RADIUS_M = 100;

export interface PointQueryState {
  pointHits: ArchiveNearHit[] | null;
  pointQueryCoord: LatLon | null;
  pointQueryLoading: boolean;
  pointQueryActive: boolean;
  setPointQueryActive: (active: boolean) => void;
  togglePointQuery: () => void;
  queryAtPoint: (point: LatLon, radiusM?: number) => Promise<void>;
  clearPointQuery: () => void;
}

export function usePointQuery(bridgeCalls: BridgeCalls): PointQueryState {
  const [pointHits, setPointHits] = useState<ArchiveNearHit[] | null>(null);
  const [pointQueryCoord, setPointQueryCoord] = useState<LatLon | null>(null);
  const [pointQueryLoading, setPointQueryLoading] = useState(false);
  const [pointQueryActive, setPointQueryActive] = useState(false);
  const [sequence] = useState(createRequestSequence);

  const clearPointQuery = useCallback(() => {
    sequence.invalidate();
    setPointQueryCoord(null);
    setPointHits(null);
    setPointQueryLoading(false);
  }, [sequence]);

  const togglePointQuery = useCallback(() => {
    if (pointQueryActive) clearPointQuery();
    setPointQueryActive(!pointQueryActive);
  }, [clearPointQuery, pointQueryActive]);

  const queryAtPoint = useCallback(
    async (point: LatLon, radiusM: number = DEFAULT_POINT_QUERY_RADIUS_M): Promise<void> => {
      await bridgeCalls.run('findArchiveAtPoint', [point, radiusM, true], {
        clearError: true,
        isLatest: sequence.next(),
        onStart: () => {
          setPointQueryCoord(point);
          setPointHits(null);
          setPointQueryLoading(true);
        },
        onValue: setPointHits,
        onThrow: () => {
          setPointQueryCoord(null);
          setPointHits(null);
        },
        onSettled: () => setPointQueryLoading(false),
      });
    },
    [bridgeCalls, sequence],
  );

  return {
    pointHits,
    pointQueryCoord,
    pointQueryLoading,
    pointQueryActive,
    setPointQueryActive,
    togglePointQuery,
    queryAtPoint,
    clearPointQuery,
  };
}
