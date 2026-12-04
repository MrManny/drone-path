'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { Bbox, LatLon } from 'drone-path-core/geo';
import { classifyError, fromIpcFailure } from '../../shared/errors.js';
import type { StructuredError } from '../../shared/errors.js';
import type {
  ArchiveFlightDto,
  ArchiveNearHit,
  ArchiveScanProgress,
  ArchiveTrackPoint,
} from '../../shared/ipc.js';
import { computeItemsBounds, extractClipSpatialItems } from '../lib/archivecluster.js';
import {
  countActiveFilters,
  DEFAULT_ARCHIVE_FILTERS,
  DEFAULT_LOCATION_RADIUS_M,
  filterFlightsBySearch,
  flightDurationSec,
  flightMatchesFilters,
  parseLocationPoint,
} from '../lib/archivefilters.js';
import type { ArchiveFilterState } from '../lib/archivefilters.js';
import { createArrayStabilizer, reuseUnchangedTracks } from '../lib/archivestable.js';
import { tryAppBridge } from '../lib/backend.js';
import { useMountedRef } from './useMountedRef.js';

const DEFAULT_POINT_QUERY_RADIUS_M = 100;

export interface ArchiveMapView {
  center: LatLon;
  zoom: number;
}

export interface ArchiveWorkspaceState {
  roots: string[];
  offlineRoots: ReadonlySet<string>;
  flights: ArchiveFlightDto[];
  mapFlights: readonly ArchiveFlightDto[];
  libraryBounds: Bbox | null;
  durationLimitSec: number;
  totalCount: number;
  offlineCount: number;
  visibleOfflineCount: number;
  scanning: boolean;
  pruning: boolean;
  lastPrunedCount: number | null;
  scanProgress: ArchiveScanProgress | null;
  error: StructuredError | null;
  mapView: ArchiveMapView | null;
  mapBounds: Bbox | null;
  selectedClipPath: string | null;
  filtersOpen: boolean;
  pointHits: ArchiveNearHit[] | null;
  pointQueryCoord: LatLon | null;
  pointQueryLoading: boolean;
  pointQueryActive: boolean;
  search: string;
  filters: ArchiveFilterState;
  activeFilterCount: number;
  hasAnyFilter: boolean;
  exportFlightIds: string[] | undefined;
  setDetailViewportBbox: (bbox: Bbox | null) => void;
  setMapView: (view: ArchiveMapView | null) => void;
  setMapBounds: (bbox: Bbox | null) => void;
  setSelectedClipPath: (clipPath: string | null) => void;
  setFiltersOpen: (open: boolean | ((prev: boolean) => boolean)) => void;
  setPointQueryActive: (active: boolean) => void;
  togglePointQuery: () => void;
  queryAtPoint: (point: LatLon, radiusM?: number) => Promise<void>;
  clearPointQuery: () => void;
  setSearch: (next: string) => void;
  setFilters: (next: ArchiveFilterState) => void;
  clearFilters: () => void;
  addFolder: () => Promise<boolean>;
  removeFolder: (dir: string) => Promise<void>;
  rescan: () => Promise<void>;
  cancelScan: () => Promise<void>;
  revealClip: (clipPath: string) => Promise<void>;
  pruneOffline: () => Promise<number | null>;
  dismissPruneStatus: () => void;
  dismissError: () => void;
}

function bboxEqual(a: Bbox | null, b: Bbox | null): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  const eps = 1e-6;
  return (
    Math.abs(a.minLat - b.minLat) < eps &&
    Math.abs(a.maxLat - b.maxLat) < eps &&
    Math.abs(a.minLon - b.minLon) < eps &&
    Math.abs(a.maxLon - b.maxLon) < eps
  );
}

function normalizeForCompare(target: string): string {
  const trimmed = target.replace(/[\\/]+$/, '');
  if (trimmed === '') return target;
  return /^[a-zA-Z]:/.test(trimmed) || trimmed.startsWith('\\\\')
    ? trimmed.toLowerCase()
    : trimmed;
}

function isPathUnderRoot(root: string, filePath: string): boolean {
  const normRoot = normalizeForCompare(root);
  const normFile =
    /^[a-zA-Z]:/.test(filePath) || filePath.startsWith('\\\\')
      ? filePath.toLowerCase()
      : filePath;
  if (normRoot === '/' || normRoot === '\\') {
    return normFile.startsWith(normRoot) && normFile.length > 1;
  }
  if (!normFile.startsWith(normRoot)) return false;
  const next = normFile.charAt(normRoot.length);
  return next === '/' || next === '\\';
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
    const underRoot = clips.filter((clip) => isPathUnderRoot(root, clip.path));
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
  const [pruning, setPruning] = useState(false);
  const [lastPrunedCount, setLastPrunedCount] = useState<number | null>(null);
  const [scanProgress, setScanProgress] = useState<ArchiveScanProgress | null>(null);
  const [error, setError] = useState<StructuredError | null>(null);
  const [mapView, setMapView] = useState<ArchiveMapView | null>(null);
  const [mapBounds, setMapBoundsState] = useState<Bbox | null>(null);
  const [selectedClipPath, setSelectedClipPath] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [pointHits, setPointHits] = useState<ArchiveNearHit[] | null>(null);
  const [pointQueryCoord, setPointQueryCoord] = useState<LatLon | null>(null);
  const [pointQueryLoading, setPointQueryLoading] = useState(false);
  const [pointQueryActive, setPointQueryActive] = useState(false);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<ArchiveFilterState>(DEFAULT_ARCHIVE_FILTERS);
  const [detailTracksByPath, setDetailTracksByPath] = useState<
    ReadonlyMap<string, ArchiveTrackPoint[][]>
  >(() => new Map());
  const [locationMatch, setLocationMatch] = useState<{
    key: string;
    clipPaths: ReadonlySet<string>;
  } | null>(null);

  const mounted = useMountedRef();
  const detailBboxRef = useRef<Bbox | null>(null);
  const querySeqRef = useRef(0);
  const detailQuerySeqRef = useRef(0);
  const pointQuerySeqRef = useRef(0);
  const locationFilterSeqRef = useRef(0);
  const rootsRef = useRef(roots);
  useLayoutEffect(() => {
    rootsRef.current = roots;
  }, [roots]);
  const onInitialRootsRef = useRef(onInitialRoots);
  useLayoutEffect(() => {
    onInitialRootsRef.current = onInitialRoots;
  }, [onInitialRoots]);

  const fetchDetailTracks = useCallback(
    async (bbox: Bbox) => {
      const bridge = tryAppBridge();
      if (!bridge || typeof bridge.queryArchive !== 'function') return;
      const seq = (detailQuerySeqRef.current += 1);
      try {
        const result = await bridge.queryArchive({
          bbox,
          detail: 'full',
        });
        if (!mounted.current || detailQuerySeqRef.current !== seq) return;
        const next = new Map<string, ArchiveTrackPoint[][]>();
        for (const flight of result.flights) {
          for (const clip of flight.clips) {
            next.set(clip.path, clip.track);
          }
        }
        setDetailTracksByPath((prev) => reuseUnchangedTracks(prev, next));
      } catch (e) {
        if (!mounted.current || detailQuerySeqRef.current !== seq) return;
        setError(classifyError(e));
      }
    },
    [mounted],
  );

  const setMapBounds = useCallback((bbox: Bbox | null) => {
    setMapBoundsState((prev) => (bboxEqual(prev, bbox) ? prev : bbox));
  }, []);

  const refreshQuery = useCallback(
    async (nextRoots?: readonly string[]) => {
      const bridge = tryAppBridge();
      if (!bridge || typeof bridge.queryArchive !== 'function') return;
      const seq = (querySeqRef.current += 1);
      try {
        const result = await bridge.queryArchive();
        if (!mounted.current || querySeqRef.current !== seq) return;
        const activeRoots = nextRoots ?? rootsRef.current;
        setFlights(result.flights);
        setTotalCount(result.totalCount);
        setOfflineCount(result.offlineCount);
        setOfflineRoots(computeOfflineRoots(activeRoots, result.flights, result.offlineRoots));
        setSelectedClipPath((prev) => {
          if (prev === null) return null;
          return result.flights.some((f) => f.clips.some((c) => c.path === prev)) ? prev : null;
        });
        setDetailTracksByPath((prev) => (prev.size > 0 ? new Map() : prev));
        if (detailBboxRef.current !== null) {
          void fetchDetailTracks(detailBboxRef.current);
        }
      } catch (e) {
        if (!mounted.current || querySeqRef.current !== seq) return;
        setError(classifyError(e));
      }
    },
    [fetchDetailTracks, mounted],
  );

  const setDetailViewportBbox = useCallback(
    (bbox: Bbox | null) => {
      if (bbox === null) {
        detailBboxRef.current = null;
        detailQuerySeqRef.current += 1;
        setDetailTracksByPath((prev) => (prev.size > 0 ? new Map() : prev));
        return;
      }
      if (bboxEqual(detailBboxRef.current, bbox)) return;
      detailBboxRef.current = bbox;
      void fetchDetailTracks(bbox);
    },
    [fetchDetailTracks],
  );

  const clearPointQuery = useCallback(() => {
    pointQuerySeqRef.current += 1;
    setPointQueryCoord(null);
    setPointHits(null);
    setPointQueryLoading(false);
  }, []);

  const togglePointQuery = useCallback(() => {
    if (pointQueryActive) clearPointQuery();
    setPointQueryActive(!pointQueryActive);
  }, [clearPointQuery, pointQueryActive]);

  const queryAtPoint = useCallback(
    async (point: LatLon, radiusM: number = DEFAULT_POINT_QUERY_RADIUS_M): Promise<void> => {
      const bridge = tryAppBridge();
      if (!bridge || typeof bridge.findArchiveAtPoint !== 'function') return;
      const seq = (pointQuerySeqRef.current += 1);
      setPointQueryCoord(point);
      setPointHits(null);
      setPointQueryLoading(true);
      setError(null);
      try {
        const hits = await bridge.findArchiveAtPoint(point, radiusM, true);
        if (!mounted.current || pointQuerySeqRef.current !== seq) return;
        setPointHits(hits);
      } catch (e) {
        if (!mounted.current || pointQuerySeqRef.current !== seq) return;
        setPointQueryCoord(null);
        setPointHits(null);
        setError(classifyError(e));
      } finally {
        if (mounted.current && pointQuerySeqRef.current === seq) {
          setPointQueryLoading(false);
        }
      }
    },
    [mounted],
  );

  const clearFilters = useCallback(() => {
    setFilters(DEFAULT_ARCHIVE_FILTERS);
    setSearch('');
  }, []);

  const runScan = useCallback(
    async (targetRoots?: string[]) => {
      const bridge = tryAppBridge();
      if (!bridge || typeof bridge.scanArchive !== 'function') return;
      setScanning(true);
      setError(null);
      setLastPrunedCount(null);
      try {
        const result = await bridge.scanArchive(targetRoots);
        if (!mounted.current) return;
        if (!result.ok) {
          if (result.code !== 'ARCHIVE_SCAN_CANCELED') {
            setError(fromIpcFailure(result));
          }
        }
        await refreshQuery();
      } catch (e) {
        if (!mounted.current) return;
        setError(classifyError(e));
      } finally {
        if (mounted.current) setScanning(false);
      }
    },
    [mounted, refreshQuery],
  );

  useEffect(() => {
    const bridge = tryAppBridge();
    if (!bridge || typeof bridge.listArchiveRoots !== 'function') return;
    let cancelled = false;

    const offProgress = bridge.onArchiveScanProgress?.((progress) => {
      if (!mounted.current) return;
      setScanProgress(progress);
      if (progress.phase === 'scanning') {
        setScanning(true);
      } else {
        setScanning(false);
      }
    });

    void (async () => {
      try {
        const initialRoots = await bridge.listArchiveRoots();
        if (cancelled || !mounted.current) return;
        rootsRef.current = initialRoots;
        setRoots(initialRoots);
        if (initialRoots.length > 0) {
          onInitialRootsRef.current?.();
          await refreshQuery(initialRoots);
          if (!cancelled && mounted.current) {
            void runScan();
          }
        }
      } catch (e) {
        if (!cancelled && mounted.current) {
          setError(classifyError(e));
        }
      }
    })();

    return () => {
      cancelled = true;
      offProgress?.();
    };
  }, [mounted, refreshQuery, runScan]);

  const addFolder = useCallback(async (): Promise<boolean> => {
    const bridge = tryAppBridge();
    if (!bridge || typeof bridge.pickArchiveFolder !== 'function') return false;
    setError(null);
    try {
      const result = await bridge.pickArchiveFolder();
      if (!mounted.current) return false;
      if (!result.ok) {
        if (!result.canceled) setError(fromIpcFailure(result));
        return false;
      }
      rootsRef.current = result.roots;
      setRoots(result.roots);
      void runScan([result.root]);
      return true;
    } catch (e) {
      if (mounted.current) setError(classifyError(e));
      return false;
    }
  }, [mounted, runScan]);

  const removeFolder = useCallback(
    async (dir: string): Promise<void> => {
      const bridge = tryAppBridge();
      if (!bridge || typeof bridge.removeArchiveRoot !== 'function') return;
      setError(null);
      try {
        const result = await bridge.removeArchiveRoot(dir);
        if (!mounted.current) return;
        if (!result.ok) {
          setError(fromIpcFailure(result));
          return;
        }
        rootsRef.current = result.roots;
        setRoots(result.roots);
        setSelectedClipPath((prev) => (prev !== null && isPathUnderRoot(dir, prev) ? null : prev));
        if (result.roots.length === 0) {
          setMapView(null);
          setMapBoundsState(null);
          setScanProgress(null);
        }
        clearPointQuery();
        await refreshQuery(result.roots);
      } catch (e) {
        if (mounted.current) setError(classifyError(e));
      }
    },
    [clearPointQuery, mounted, refreshQuery],
  );

  const rescan = useCallback(async (): Promise<void> => {
    await runScan();
  }, [runScan]);

  const cancelScan = useCallback(async (): Promise<void> => {
    const bridge = tryAppBridge();
    if (!bridge || typeof bridge.cancelArchiveScan !== 'function') return;
    try {
      const result = await bridge.cancelArchiveScan();
      if (mounted.current && !result.ok) {
        setError(fromIpcFailure(result));
      }
    } catch (e) {
      if (mounted.current) setError(classifyError(e));
    }
  }, [mounted]);

  const revealClip = useCallback(
    async (clipPath: string): Promise<void> => {
      const bridge = tryAppBridge();
      if (!bridge || typeof bridge.revealArchiveClip !== 'function') return;
      setError(null);
      try {
        const result = await bridge.revealArchiveClip(clipPath);
        if (mounted.current && !result.ok) {
          setError(fromIpcFailure(result));
        }
      } catch (e) {
        if (mounted.current) setError(classifyError(e));
      }
    },
    [mounted],
  );

  const pruneOffline = useCallback(async (): Promise<number | null> => {
    const bridge = tryAppBridge();
    if (!bridge || typeof bridge.pruneArchiveOffline !== 'function') return null;
    setPruning(true);
    setError(null);
    try {
      const result = await bridge.pruneArchiveOffline();
      if (!mounted.current) return null;
      if (!result.ok) {
        setError(fromIpcFailure(result));
        return null;
      }
      setLastPrunedCount(result.removed);
      if (result.removed > 0) clearPointQuery();
      await refreshQuery();
      return result.removed;
    } catch (e) {
      if (mounted.current) setError(classifyError(e));
      return null;
    } finally {
      if (mounted.current) setPruning(false);
    }
  }, [clearPointQuery, mounted, refreshQuery]);

  const dismissPruneStatus = useCallback(() => setLastPrunedCount(null), []);
  const dismissError = useCallback(() => setError(null), []);

  const locationPoint = useMemo(() => parseLocationPoint(filters.location), [filters.location]);
  const locationKey = locationPoint ? `${locationPoint.lat},${locationPoint.lon}` : null;

  useEffect(() => {
    const seq = (locationFilterSeqRef.current += 1);
    if (!locationPoint || !locationKey) return;
    const bridge = tryAppBridge();
    if (!bridge || typeof bridge.findArchiveAtPoint !== 'function') return;
    let cancelled = false;
    void bridge
      .findArchiveAtPoint(locationPoint, DEFAULT_LOCATION_RADIUS_M, false)
      .then((hits) => {
        if (cancelled || !mounted.current || locationFilterSeqRef.current !== seq) return;
        setLocationMatch({
          key: locationKey,
          clipPaths: new Set(hits.map((hit) => hit.clip.path)),
        });
      })
      .catch((e) => {
        if (cancelled || !mounted.current || locationFilterSeqRef.current !== seq) return;
        setError(classifyError(e));
      });
    return () => {
      cancelled = true;
    };
  }, [flights, locationKey, locationPoint, mounted]);

  const locationClipPaths =
    locationKey && locationMatch?.key === locationKey ? locationMatch.clipPaths : null;

  const libraryBounds = useMemo(
    () => computeItemsBounds(extractClipSpatialItems(flights)),
    [flights],
  );
  const durationLimitSec = useMemo(
    () => flights.reduce((limit, flight) => Math.max(limit, Math.ceil(flightDurationSec(flight))), 0),
    [flights],
  );
  const activeFilterCount = countActiveFilters(filters);
  const hasAnyFilter = activeFilterCount > 0 || search.trim() !== '';
  const [stabilizeVisibleFlights] = useState(() =>
    createArrayStabilizer<ArchiveFlightDto, ArchiveFlightDto[]>(),
  );
  const viewportBounds = filters.inMapView ? mapBounds : null;
  const visibleFlights = useMemo(
    () =>
      stabilizeVisibleFlights(
        activeFilterCount > 0
          ? flights.filter((flight) =>
              flightMatchesFilters(flight, filters, viewportBounds, locationClipPaths),
            )
          : flights,
      ),
    [activeFilterCount, filters, flights, locationClipPaths, stabilizeVisibleFlights, viewportBounds],
  );
  const exportFlightIds = useMemo(
    () => (activeFilterCount > 0 ? visibleFlights.map(({ flightId }) => flightId) : undefined),
    [activeFilterCount, visibleFlights],
  );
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
    () => filterFlightsBySearch(displayFlights, search),
    [displayFlights, search],
  );

  return {
    roots,
    offlineRoots,
    flights: displayFlights,
    mapFlights,
    libraryBounds,
    durationLimitSec,
    totalCount: visibleCounts.recordings,
    offlineCount,
    visibleOfflineCount: visibleCounts.offline,
    scanning,
    pruning,
    lastPrunedCount,
    scanProgress,
    error,
    mapView,
    mapBounds,
    selectedClipPath,
    filtersOpen,
    pointHits,
    pointQueryCoord,
    pointQueryLoading,
    pointQueryActive,
    search,
    filters,
    activeFilterCount,
    hasAnyFilter,
    exportFlightIds,
    setDetailViewportBbox,
    setMapView,
    setMapBounds,
    setSelectedClipPath,
    setFiltersOpen,
    setPointQueryActive,
    togglePointQuery,
    queryAtPoint,
    clearPointQuery,
    setSearch,
    setFilters,
    clearFilters,
    addFolder,
    removeFolder,
    rescan,
    cancelScan,
    revealClip,
    pruneOffline,
    dismissPruneStatus,
    dismissError,
  };
}
