'use client';

import { useCallback, useRef, useState } from 'react';

import type { Bbox } from 'drone-path-core/geo';
import type { ArchiveTrackPoint } from '../../shared/ipc.js';
import { reuseUnchangedTracks } from '../lib/archivestable.js';
import { bboxEqual } from '../lib/bboxequal.js';
import { createRequestSequence } from '../lib/requestsequence.js';
import type { BridgeCalls } from './useBridgeCall.js';

export interface DetailTracksState {
  detailTracksByPath: ReadonlyMap<string, ArchiveTrackPoint[][]>;
  setDetailViewportBbox: (bbox: Bbox | null) => void;
  /** Refetches detail tracks for the current viewport, or drops them when there is none. */
  reloadDetailTracks: () => void;
}

/** Full-detail clip tracks for the zoomed-in map viewport, layered over the overview tracks. */
export function useDetailTracks(bridgeCalls: BridgeCalls): DetailTracksState {
  const [detailTracksByPath, setDetailTracksByPath] = useState<
    ReadonlyMap<string, ArchiveTrackPoint[][]>
  >(() => new Map());
  const detailBboxRef = useRef<Bbox | null>(null);
  const [sequence] = useState(createRequestSequence);

  const fetchDetailTracks = useCallback(
    async (bbox: Bbox) => {
      await bridgeCalls.run('queryArchive', [{ bbox, detail: 'full' }], {
        isLatest: sequence.next(),
        onValue: (result) => {
          const next = new Map<string, ArchiveTrackPoint[][]>();
          for (const flight of result.flights) {
            for (const clip of flight.clips) {
              next.set(clip.path, clip.track);
            }
          }
          setDetailTracksByPath((prev) => reuseUnchangedTracks(prev, next));
        },
      });
    },
    [bridgeCalls, sequence],
  );

  const setDetailViewportBbox = useCallback(
    (bbox: Bbox | null) => {
      if (bbox === null) {
        detailBboxRef.current = null;
        sequence.invalidate();
        setDetailTracksByPath((prev) => (prev.size > 0 ? new Map() : prev));
        return;
      }
      if (bboxEqual(detailBboxRef.current, bbox)) return;
      detailBboxRef.current = bbox;
      void fetchDetailTracks(bbox);
    },
    [fetchDetailTracks, sequence],
  );

  const reloadDetailTracks = useCallback(() => {
    if (detailBboxRef.current === null) {
      setDetailTracksByPath((prev) => (prev.size > 0 ? new Map() : prev));
      return;
    }
    void fetchDetailTracks(detailBboxRef.current);
  }, [fetchDetailTracks]);

  return { detailTracksByPath, setDetailViewportBbox, reloadDetailTracks };
}
