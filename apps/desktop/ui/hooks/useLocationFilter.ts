'use client';

import { useEffect, useMemo, useState } from 'react';

import type { ArchiveFlightDto } from '../../shared/ipc.js';
import { DEFAULT_LOCATION_RADIUS_M, parseLocationPoint } from '../lib/archivefilters.js';
import { createRequestSequence } from '../lib/requestsequence.js';
import type { BridgeCalls } from './useBridgeCall.js';

interface LocationMatch {
  key: string;
  clipPaths: ReadonlySet<string>;
}

/**
 * Resolves the coordinate location filter to the clip paths the index finds near it,
 * re-querying whenever the flights change; null while there is no current match.
 */
export function useLocationFilter(
  location: string,
  flights: readonly ArchiveFlightDto[],
  bridgeCalls: BridgeCalls,
): ReadonlySet<string> | null {
  const [locationMatch, setLocationMatch] = useState<LocationMatch | null>(null);
  const [sequence] = useState(createRequestSequence);

  const locationPoint = useMemo(() => parseLocationPoint(location), [location]);
  const locationKey = locationPoint ? `${locationPoint.lat},${locationPoint.lon}` : null;

  useEffect(() => {
    const isLatest = sequence.next();
    if (!locationPoint || !locationKey) return;
    let cancelled = false;
    void bridgeCalls.run('findArchiveAtPoint', [locationPoint, DEFAULT_LOCATION_RADIUS_M, false], {
      isLatest: () => !cancelled && isLatest(),
      onValue: (hits) => {
        setLocationMatch({
          key: locationKey,
          clipPaths: new Set(hits.map((hit) => hit.clip.path)),
        });
      },
    });
    return () => {
      cancelled = true;
    };
  }, [bridgeCalls, flights, locationKey, locationPoint, sequence]);

  return locationKey && locationMatch?.key === locationKey ? locationMatch.clipPaths : null;
}
