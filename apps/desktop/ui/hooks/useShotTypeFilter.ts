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
 * `flights` only signals archive reloads; its contents are not read.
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
    void bridgeCalls.run('queryArchiveClipPaths', [{ segmentType: shotType }], {
      isLatest: () => !cancelled && isLatest(),
      onValue: (clipPaths) => {
        setMatch({ shotType, clipPaths: new Set(clipPaths) });
      },
    });
    return () => {
      cancelled = true;
    };
  }, [bridgeCalls, flights, sequence, shotType]);

  return shotType && match?.shotType === shotType ? match.clipPaths : null;
}
