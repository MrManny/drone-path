'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { archiveTagKey } from 'drone-path-archive/tags';
import type { Bbox, LatLon } from 'drone-path-core/geo';
import { absolutePathPlatform, containsPath } from 'drone-path-core/path-containment';
import type { StructuredError } from '../../shared/errors.js';
import type { ArchiveFlightDto, ArchiveScanProgress, ArchiveTagEdit } from '../../shared/ipc.js';
import { computeItemsBounds, extractClipSpatialItems } from '../lib/archivecluster.js';
import {
  CLEARED_ARCHIVE_FILTERS,
  countActiveFilters,
  DEFAULT_ARCHIVE_FILTERS,
  filterFlightsBySearch,
  flightDurationSec,
  flightMatchesFilters,
  narrowFlightClips,
} from '../lib/archivefilters.js';
import type { ArchiveFilterState } from '../lib/archivefilters.js';
import { createArrayStabilizer, reuseUnchangedClipTracks } from '../lib/archivestable.js';
import { countArchiveTags } from '../lib/archivetagsuggestions.js';
import type { ArchiveTagSuggestion } from '../lib/archivetagsuggestions.js';
import { tryAppBridge, tryBridgeMethod } from '../lib/backend.js';
import { bboxEqual } from '../lib/bboxequal.js';
import { createRequestSequence } from '../lib/requestsequence.js';
import { useBridgeCall } from './useBridgeCall.js';
import { useDetailTracks } from './useDetailTracks.js';
import { useLatestRef } from './useLatestRef.js';
import { useLocationFilter } from './useLocationFilter.js';
import { useMountedRef } from './useMountedRef.js';
import { usePointQuery } from './usePointQuery.js';
import type { PointQueryState } from './usePointQuery.js';
import { useShotTypeFilter } from './useShotTypeFilter.js';

export interface ArchiveMapView {
  center: LatLon;
  zoom: number;
}

export interface ArchiveWorkspaceState extends PointQueryState {
  roots: string[];
  offlineRoots: ReadonlySet<string>;
  folderClipCounts: ReadonlyMap<string, number>;
  allFlights: readonly ArchiveFlightDto[];
  flights: ArchiveFlightDto[];
  mapFlights: readonly ArchiveFlightDto[];
  libraryBounds: Bbox | null;
  durationLimitSec: number;
  totalCount: number;
  totalLibraryFlights: number;
  totalLibraryClips: number;
  offlineCount: number;
  visibleOfflineCount: number;
  scanning: boolean;
  resettingIndex: boolean;
  pruning: boolean;
  lastPrunedCount: number | null;
  scanProgress: ArchiveScanProgress | null;
  error: StructuredError | null;
  mapView: ArchiveMapView | null;
  mapBounds: Bbox | null;
  selectedClipPath: string | null;
  filtersOpen: boolean;
  search: string;
  exactTags: readonly string[];
  tagSuggestions: readonly ArchiveTagSuggestion[];
  filters: ArchiveFilterState;
  activeFilterCount: number;
  hasAnyFilter: boolean;
  exportFlightIds: string[] | undefined;
  exportClipPaths: string[] | undefined;
  setDetailViewportBbox: (bbox: Bbox | null) => void;
  setMapView: (view: ArchiveMapView | null) => void;
  setMapBounds: (bbox: Bbox | null) => void;
  setSelectedClipPath: (clipPath: string | null) => void;
  setFiltersOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  setSearch: (next: string) => void;
  addExactTag: (tag: string) => void;
  removeExactTag: (tag: string) => void;
  editTag: (edit: ArchiveTagEdit) => Promise<boolean>;
  renameFlight: (flightId: string, name: string | null) => Promise<boolean>;
  setFilters: (next: ArchiveFilterState) => void;
  clearFilters: () => void;
  addFolder: () => Promise<boolean>;
  removeFolder: (dir: string) => Promise<void>;
  rescan: (targetRoots?: string[]) => Promise<void>;
  cancelScan: () => Promise<void>;
  revealClip: (clipPath: string) => Promise<void>;
  pruneOffline: () => Promise<number | null>;
  resetIndex: () => Promise<void>;
  dismissScanStatus: () => void;
  dismissPruneStatus: () => void;
  dismissError: () => void;
}

function clearFinishedScan(prev: ArchiveScanProgress | null): ArchiveScanProgress | null {
  return prev?.phase === 'scanning' ? prev : null;
}

function computeOfflineRoots(
  roots: readonly string[],
  flights: readonly ArchiveFlightDto[],
  reportedOfflineRoots?: readonly string[],
): ReadonlySet<string> {
  const offline = new Set<string>(reportedOfflineRoots ?? []);
  const clips = flights.flatMap((flight) => flight.clips);
  for (const root of roots) {
    if (offline.has(root)) continue;
    const underRoot = clips.filter((clip) => containsPath(root, clip.path, { platform: absolutePathPlatform(root) }));
    if (underRoot.length > 0 && underRoot.every((clip) => clip.availability === 'offline')) {
      offline.add(root);
    }
  }
  return offline;
}
export function useArchiveWorkspace(onInitialRoots?: () => void): ArchiveWorkspaceState {
  const [roots, setRoots] = useState<string[]>([]);
  const [offlineRoots, setOfflineRoots] = useState<ReadonlySet<string>>(() => new Set());
  const [flights, setFlights] = useState<ArchiveFlightDto[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [offlineCount, setOfflineCount] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [resettingIndex, setResettingIndex] = useState(false);
  const [pruning, setPruning] = useState(false);
  const [lastPrunedCount, setLastPrunedCount] = useState<number | null>(null);
  const [scanProgress, setScanProgress] = useState<ArchiveScanProgress | null>(null);
  const [error, setError] = useState<StructuredError | null>(null);
  const [mapView, setMapView] = useState<ArchiveMapView | null>(null);
  const [mapBounds, setMapBoundsState] = useState<Bbox | null>(null);
  const [selectedClipPath, setSelectedClipPath] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [exactTags, setTagFilters] = useState<string[]>([]);
  const [knownTags, setKnownTags] = useState<string[]>([]);
  const tagRevision = useRef<number | undefined>(undefined);
  const [filters, setFilters] = useState<ArchiveFilterState>(DEFAULT_ARCHIVE_FILTERS);

  const mounted = useMountedRef();
  const bridgeCalls = useBridgeCall(mounted, setError);
  const pointQuery = usePointQuery(bridgeCalls);
  const { clearPointQuery } = pointQuery;
  const { detailTracksByPath, setDetailViewportBbox, reloadDetailTracks } =
    useDetailTracks(bridgeCalls);
  const locationClipPaths = useLocationFilter(filters.location, flights, bridgeCalls);
  const shotTypeClipPaths = useShotTypeFilter(filters.shotType, flights, bridgeCalls);

  const [querySequence] = useState(createRequestSequence);
  const [tagSequence] = useState(createRequestSequence);
  const rootsRef = useLatestRef(roots);
  const onInitialRootsRef = useLatestRef(onInitialRoots);

  const setMapBounds = useCallback((bbox: Bbox | null) => {
    setMapBoundsState((prev) => (bboxEqual(prev, bbox) ? prev : bbox));
  }, []);

  const syncTagState = useCallback(async () => {
    await bridgeCalls.run('archiveTagState', [tagRevision.current], {
      isLatest: tagSequence.next(),
      onValue: ({ revision, suggestions }) => {
        if (suggestions !== undefined) setKnownTags(suggestions);
        tagRevision.current = revision;
      },
    });
  }, [bridgeCalls, tagSequence]);

  const loadArchive = useCallback(
    async (nextRoots?: readonly string[]) => {
      await bridgeCalls.run('queryArchive', [], {
        isLatest: querySequence.next(),
        onValue: (result) => {
          const activeRoots = nextRoots ?? rootsRef.current;
          setFlights((prev) => reuseUnchangedClipTracks(prev, result.flights));
          setTotalCount(result.totalCount);
          setOfflineCount(result.offlineCount);
          setOfflineRoots(computeOfflineRoots(activeRoots, result.flights, result.offlineRoots));
          setSelectedClipPath((prev) => {
            if (prev === null) return null;
            return result.flights.some((f) => f.clips.some((c) => c.path === prev)) ? prev : null;
          });
          reloadDetailTracks();
        },
      });
    },
    [bridgeCalls, querySequence, reloadDetailTracks, rootsRef],
  );

  const refreshQuery = useCallback(
    async (nextRoots?: readonly string[]) => {
      await syncTagState();
      await loadArchive(nextRoots);
    },
    [loadArchive, syncTagState],
  );

  const addExactTag = useCallback((tag: string) => {
    setSearch('');
    const key = archiveTagKey(tag);
    setTagFilters((previous) => previous.some((value) => archiveTagKey(value) === key) ? previous : [...previous, tag]);
  }, []);

  const removeExactTag = useCallback((tag: string) => {
    const key = archiveTagKey(tag);
    setTagFilters((previous) => previous.filter((value) => archiveTagKey(value) !== key));
  }, []);

  const refreshTagState = useCallback(async () => {
    await bridgeCalls.run('archiveTagState', [tagRevision.current], {
      isLatest: tagSequence.next(),
      onValue: async ({ revision, suggestions }) => {
        if (suggestions !== undefined) setKnownTags(suggestions);
        if (revision === tagRevision.current) return;
        tagRevision.current = revision;
        await loadArchive();
      },
    });
  }, [bridgeCalls, loadArchive, tagSequence]);

  useEffect(() => {
    if (
      roots.length === 0 ||
      resettingIndex ||
      error?.code === 'ARCHIVE_SCHEMA_UNSUPPORTED' ||
      !tryBridgeMethod('archiveTagState')
    ) {
      return;
    }
    const refresh = () => { void refreshTagState(); };
    refresh();
    const timer = window.setInterval(refresh, 2000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
    };
  }, [error?.code, refreshTagState, resettingIndex, roots.length]);

  const editTag = useCallback(async (edit: ArchiveTagEdit): Promise<boolean> =>
    (await bridgeCalls.runAck('editArchiveTag', [edit], {
      clearError: true,
      onOk: async () => {
        await refreshTagState();
        return true;
      },
    })) ?? false, [bridgeCalls, refreshTagState]);

  const renameFlight = useCallback(async (flightId: string, name: string | null): Promise<boolean> =>
    (await bridgeCalls.runAck('setArchiveFlightName', [{ flightId, name }], {
      clearError: true,
      onOk: async () => {
        await refreshQuery();
        return true;
      },
    })) ?? false, [bridgeCalls, refreshQuery]);

  const clearFilters = useCallback(() => {
    setFilters(CLEARED_ARCHIVE_FILTERS);
    setSearch('');
    setTagFilters([]);
  }, []);

  const runScan = useCallback(
    async (targetRoots?: string[]) => {
      await bridgeCalls.runAck('scanArchive', [targetRoots], {
        clearError: true,
        onStart: () => {
          setScanning(true);
          setScanProgress(null);
          setLastPrunedCount(null);
        },
        isExpectedFailure: (failure) => failure.code === 'ARCHIVE_SCAN_CANCELED',
        onOk: () => refreshQuery(),
        onFailure: () => refreshQuery(),
        onSettled: () => setScanning(false),
      });
    },
    [bridgeCalls, refreshQuery],
  );

  useEffect(() => {
    if (!tryBridgeMethod('listArchiveRoots')) return;
    let cancelled = false;

    const offProgress = tryAppBridge()?.onArchiveScanProgress?.((progress) => {
      if (!mounted.current) return;
      setScanProgress(progress);
      setScanning(progress.phase === 'scanning');
    });

    void bridgeCalls.run('listArchiveRoots', [], {
      isLatest: () => !cancelled,
      onValue: async (initialRoots) => {
        rootsRef.current = initialRoots;
        setRoots(initialRoots);
        if (initialRoots.length > 0) {
          onInitialRootsRef.current?.();
          await refreshQuery(initialRoots);
          if (!cancelled) {
            void runScan();
          }
        }
      },
    });

    return () => {
      cancelled = true;
      offProgress?.();
    };
  }, [bridgeCalls, mounted, onInitialRootsRef, refreshQuery, rootsRef, runScan]);

  const addFolder = useCallback(async (): Promise<boolean> => {
    const added = await bridgeCalls.runAck('pickArchiveFolder', [], {
      clearError: true,
      onOk: (result) => {
        rootsRef.current = result.roots;
        setRoots(result.roots);
        void runScan([result.root]);
        return true;
      },
    });
    return added ?? false;
  }, [bridgeCalls, rootsRef, runScan]);

  const removeFolder = useCallback(
    async (dir: string): Promise<void> => {
      await bridgeCalls.runAck('removeArchiveRoot', [dir], {
        clearError: true,
        onOk: async (result) => {
          rootsRef.current = result.roots;
          setRoots(result.roots);
          setFilters((prev) =>
            prev.folderRoot && !result.roots.includes(prev.folderRoot)
              ? { ...prev, folderRoot: '' }
              : prev,
          );
          setSelectedClipPath((prev) =>
            prev !== null && containsPath(dir, prev, { platform: absolutePathPlatform(dir) }) ? null : prev,
          );
          if (result.roots.length === 0) {
            setMapView(null);
            setMapBoundsState(null);
            setScanProgress(null);
          } else {
            setScanProgress(clearFinishedScan);
          }
          clearPointQuery();
          await refreshQuery(result.roots);
        },
      });
    },
    [bridgeCalls, clearPointQuery, refreshQuery, rootsRef],
  );

  const rescan = useCallback(async (targetRoots?: string[]): Promise<void> => {
    await runScan(targetRoots);
  }, [runScan]);

  const cancelScan = useCallback(async (): Promise<void> => {
    await bridgeCalls.runAck('cancelArchiveScan', [], { onOk: () => {} });
  }, [bridgeCalls]);

  const revealClip = useCallback(
    async (clipPath: string): Promise<void> => {
      await bridgeCalls.runAck('revealArchiveClip', [clipPath], {
        clearError: true,
        onOk: () => {},
      });
    },
    [bridgeCalls],
  );

  const pruneOffline = useCallback(async (): Promise<number | null> => {
    const removed = await bridgeCalls.runAck('pruneArchiveOffline', [], {
      clearError: true,
      onStart: () => setPruning(true),
      onOk: async (result) => {
        setLastPrunedCount(result.removed);
        if (result.removed > 0) clearPointQuery();
        await refreshQuery();
        return result.removed;
      },
      onSettled: () => setPruning(false),
    });
    return removed ?? null;
  }, [bridgeCalls, clearPointQuery, refreshQuery]);

  const dismissScanStatus = useCallback(() => setScanProgress(clearFinishedScan), []);
  const dismissPruneStatus = useCallback(() => setLastPrunedCount(null), []);
  const dismissError = useCallback(() => setError(null), []);

  const resetIndex = useCallback(async (): Promise<void> => {
    await bridgeCalls.runAck('resetArchiveIndex', [], {
      clearError: true,
      onStart: () => {
        setResettingIndex(true);
        setLastPrunedCount(null);
      },
      onOk: async () => {
        tagRevision.current = undefined;
        setKnownTags([]);
        setFlights([]);
        setTotalCount(0);
        setOfflineCount(0);
        clearPointQuery();
        if (rootsRef.current.length > 0) {
          await runScan();
        } else {
          await refreshQuery();
        }
      },
      onSettled: () => setResettingIndex(false),
    });
  }, [bridgeCalls, clearPointQuery, refreshQuery, rootsRef, runScan]);

  const libraryBounds = useMemo(
    () => computeItemsBounds(extractClipSpatialItems(flights)),
    [flights],
  );
  const durationLimitSec = useMemo(
    () => flights.reduce((limit, flight) => Math.max(limit, Math.ceil(flightDurationSec(flight))), 0),
    [flights],
  );
  // Map sync narrows nothing until the map reports its first viewport and the library has flights.
  const activeFilterCount = countActiveFilters({
    ...filters,
    inMapView: filters.inMapView && mapBounds !== null && flights.length > 0,
  });
  const hasAnyFilter = activeFilterCount > 0 || search.trim() !== '' || exactTags.length > 0;
  const tagSuggestions = useMemo(() => countArchiveTags(flights, knownTags), [flights, knownTags]);
  const [stabilizeVisibleFlights] = useState(() =>
    createArrayStabilizer<ArchiveFlightDto, ArchiveFlightDto[]>(),
  );
  const folderClipCounts = useMemo(() => {
    const counts = new Map<string, number>();
    const clips = flights.flatMap((flight) => flight.clips);
    for (const root of roots) {
      const platform = absolutePathPlatform(root);
      let count = 0;
      for (const clip of clips) {
        if (containsPath(root, clip.path, { platform })) count += 1;
      }
      counts.set(root, count);
    }
    return counts;
  }, [flights, roots]);

  const viewportBounds = filters.inMapView ? mapBounds : null;
  const visibleFlights = useMemo(() => {
    const filtered =
      activeFilterCount > 0
        ? flights
            .filter((flight) =>
              flightMatchesFilters(flight, filters, viewportBounds, locationClipPaths, shotTypeClipPaths),
            )
            .map((flight) => narrowFlightClips(flight, filters, shotTypeClipPaths))
            .filter((flight) => flight.clips.length > 0)
        : flights;
    return stabilizeVisibleFlights(filtered);
  }, [
    activeFilterCount,
    filters,
    flights,
    locationClipPaths,
    shotTypeClipPaths,
    stabilizeVisibleFlights,
    viewportBounds,
  ]);
  const visibleCounts = useMemo(() => {
    if (activeFilterCount === 0) return { recordings: totalCount, offline: offlineCount };
    let recordings = 0;
    let offline = 0;
    for (const { clips } of visibleFlights) {
      recordings += clips.length;
      for (const clip of clips) {
        if (clip.availability === 'offline') offline += 1;
      }
    }
    return { recordings, offline };
  }, [activeFilterCount, offlineCount, totalCount, visibleFlights]);

  const allDisplayFlights = useMemo(() => {
    if (detailTracksByPath.size === 0) return flights;
    return flights.map((flight) => ({
      ...flight,
      clips: flight.clips.map((clip) => {
        const detailTrack = detailTracksByPath.get(clip.path);
        return detailTrack ? { ...clip, track: detailTrack } : clip;
      }),
    }));
  }, [detailTracksByPath, flights]);

  const displayFlights = useMemo(() => {
    if (detailTracksByPath.size === 0) return visibleFlights;
    return visibleFlights.map((flight) => ({
      ...flight,
      clips: flight.clips.map((clip) => {
        const detailTrack = detailTracksByPath.get(clip.path);
        return detailTrack ? { ...clip, track: detailTrack } : clip;
      }),
    }));
  }, [detailTracksByPath, visibleFlights]);

  const mapFlights = useMemo(
    () => filterFlightsBySearch(displayFlights, search, exactTags),
    [displayFlights, exactTags, search],
  );
  const exportFlightIds = useMemo(
    () => activeFilterCount > 0 ? visibleFlights.map(({ flightId }) => flightId) : undefined,
    [activeFilterCount, visibleFlights],
  );
  const exportClipPaths = useMemo(
    () =>
      search.trim() === '' && exactTags.length === 0 && (filters.shotType === '' || shotTypeClipPaths === null)
        ? undefined
        : mapFlights.flatMap(({ clips }) => clips.map(({ path }) => path)),
    [exactTags.length, filters.shotType, mapFlights, search, shotTypeClipPaths],
  );

  return {
    ...pointQuery,
    roots,
    offlineRoots,
    folderClipCounts,
    allFlights: allDisplayFlights,
    flights: displayFlights,
    mapFlights,
    libraryBounds,
    durationLimitSec,
    totalCount: visibleCounts.recordings,
    totalLibraryFlights: flights.length,
    totalLibraryClips: totalCount,
    offlineCount,
    visibleOfflineCount: visibleCounts.offline,
    scanning,
    resettingIndex,
    pruning,
    lastPrunedCount,
    scanProgress,
    error,
    mapView,
    mapBounds,
    selectedClipPath,
    filtersOpen,
    search,
    exactTags,
    tagSuggestions,
    filters,
    activeFilterCount,
    hasAnyFilter,
    exportFlightIds,
    exportClipPaths,
    setDetailViewportBbox,
    setMapView,
    setMapBounds,
    setSelectedClipPath,
    setFiltersOpen,
    setSearch,
    addExactTag,
    removeExactTag,
    editTag,
    renameFlight,
    setFilters,
    clearFilters,
    addFolder,
    removeFolder,
    rescan,
    cancelScan,
    revealClip,
    pruneOffline,
    resetIndex,
    dismissScanStatus,
    dismissPruneStatus,
    dismissError,
  };
}
