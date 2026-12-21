'use client';

import { useEffect, useState } from 'react';

import type { ShotType } from 'drone-path-core/shot-segmentation';
import type { ArchiveFlightDto } from '../../shared/ipc.js';
import { createRequestSequence } from '../lib/requestsequence.js';
import type { BridgeCalls } from './useBridgeCall.js';

interface ShotTypeMatch {
  shotType: ShotType;
  clipPaths: ReadonlySet<string>;
}

/**
 * Resolves the shot-type filter against the SQLite archive index, returning
 * the set of matching clip paths (or null while no shot type is selected).
 */
export function useShotTypeFilter(
  shotType: ShotType | '',
  flights: readonly ArchiveFlightDto[],
  bridgeCalls: BridgeCalls,
): ReadonlySet<string> | null {
  const [match, setMatch] = useState<ShotTypeMatch | null>(null);
  const [sequence] = useState(createRequestSequence);

  useEffect(() => {
    const isLatest = sequence.next();
    if (!shotType) return;
    let cancelled = false;
    void bridgeCalls.run('queryArchive', [{ segmentType: shotType }], {
      isLatest: () => !cancelled && isLatest(),
      onValue: (result) => {
        setMatch({
          shotType,
          clipPaths: new Set(result.flights.flatMap((flight) => flight.clips.map((clip) => clip.path))),
        });
      },
    });
    return () => {
      cancelled = true;
    };
  }, [bridgeCalls, flights, sequence, shotType]);

  return shotType && match?.shotType === shotType ? match.clipPaths : null;
}
