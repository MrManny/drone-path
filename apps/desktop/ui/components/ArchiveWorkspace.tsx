'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  ChevronDown,
  Download,
  Film,
  FolderPlus,
  Funnel,
  Map as MapIcon,
  Play,
  RefreshCw,
  Search,
  Tag,
  X,
} from 'lucide-react';

import type { LatLon } from 'drone-path-core/geo';
import type { RenderConfig } from 'drone-path-engine/config';
import { DEFAULT_REVIEW_TELEMETRY_PLACEMENT } from '../../shared/ipc.js';
import type {
  ArchiveFlightDto,
  ArchivePointShotMatch,
  ArchiveShotsAtPointSort,
  ReviewTelemetryPlacement,
  UiSession,
} from '../../shared/ipc.js';
import type { Dialogs } from '../hooks/useDialogs.js';
import type { ArchiveWorkspaceState } from '../hooks/useArchiveWorkspace.js';
import type { ReviewMapMode } from '../lib/layout.js';
import type { PlayerViewControls } from '../hooks/usePlayerView.js';
import type { TimelineInitialRange } from '../hooks/useTimelineViewport.js';
import { countPopoverFilters } from '../lib/archivefilters.js';
import type { ArchiveAvailabilityFilter } from '../lib/archivefilters.js';
import { archiveSidebar } from '../lib/archivesidebar.js';
import type { ArchiveSort } from '../lib/archivesidebar.js';
import { landmarkShotKey, partitionLandmarkProximityHits } from '../lib/pointshots.js';
import type { PreviewTrackSection } from '../lib/pointshots.js';
import { useTranslation } from '../lib/i18n.js';
import type { PickState } from '../lib/pickstate.js';
import type { ShareScopeKind } from '../lib/sharetracks.js';
import { ArchiveFlightCard } from './ArchiveFlightCard.js';
import { ArchiveMap } from './ArchiveMap.js';
import { ArchiveTagCombobox } from './ArchiveTagCombobox.js';
import { ArchiveTagEditor } from './ArchiveTagEditor.js';
import { AtlasFilterPopover } from './AtlasFilterPopover.js';
import { AtlasLandmarkPanel } from './AtlasLandmarkPanel.js';
import { AtlasScanStrip } from './AtlasScanStrip.js';
import { DesktopTopBar } from './DesktopTopBar.js';
import type { WorkspaceMode } from './DesktopTopBar.js';
import { ErrorNotice } from './ErrorNotice.js';
import { Notice } from './Notice.js';
import { OpenNotice } from './OpenNotice.js';
import { PlayerPane } from './PlayerPane.js';
import { ShareConnectView } from './ShareConnectView.js';
import { WorkspaceShell } from './WorkspaceShell.js';

export interface LoadedPlayerSession {
  id: number;
  value: UiSession;
  initialSeekSec?: number;
  referencePoint?: LatLon;
  highlightRange?: TimelineInitialRange;
}

interface ArchiveWorkspaceProps {
  archive: ArchiveWorkspaceState;
  locale: string;
  loaded: LoadedPlayerSession | null;
  settings: RenderConfig;
  onSettingsChange: (config: RenderConfig) => void;
  reviewTelemetry?: boolean;
  onToggleReviewTelemetry?: () => void;
  reviewTelemetryPlacement?: ReviewTelemetryPlacement;
  onChangeReviewTelemetryPlacement?: (placement: ReviewTelemetryPlacement) => void;
  openState: PickState;
  onOpen: () => void;
  onOpenFolder: () => void;
  onOpenClip: (
    path: string,
    seekSec?: number,
    referencePoint?: LatLon,
    highlightRange?: TimelineInitialRange,
  ) => void;
  onExportTelemetry: () => void;
  onHelp: () => void;
  onOpenUpdate?: () => void;
  onReturnToMap: () => void;
  onExit: () => void;
  onDismissOpenState?: () => void;
  dialogs: Dialogs;
}

interface ShareLaunchRequest {
  scope: ShareScopeKind;
  flightIds?: readonly string[];
  nonce: number;
}

function ownClipPath(flight: ArchiveFlightDto, path: string | null): string | null {
  return path !== null && flight.clips.some((clip) => clip.path === path) ? path : null;
}

const AVAILABILITY_OPTIONS: readonly ArchiveAvailabilityFilter[] = ['all', 'online', 'offline'];

export function ArchiveWorkspace({
  archive,
  locale,
  loaded,
  settings,
  onSettingsChange,
  reviewTelemetry = true,
  onToggleReviewTelemetry,
  reviewTelemetryPlacement = DEFAULT_REVIEW_TELEMETRY_PLACEMENT,
  onChangeReviewTelemetryPlacement,
  openState,
  onOpen,
  onOpenFolder,
  onOpenClip,
  onExportTelemetry,
  onHelp,
  onOpenUpdate,
  onReturnToMap,
  onExit,
  onDismissOpenState,
  dialogs,
}: ArchiveWorkspaceProps) {
  const t = useTranslation();
  const [mode, setMode] = useState<WorkspaceMode>('atlas');
  const [prevLoadedId, setPrevLoadedId] = useState<number | null>(loaded?.id ?? null);
  const [studioRequest, setStudioRequest] = useState<{
    tab: 'studio';
    nonce: number;
    loadedId: number;
  } | null>(null);
  const [pendingStudioClipPath, setPendingStudioClipPath] = useState<string | null>(null);
  const currentLoadedId = loaded?.id ?? null;
  if (currentLoadedId !== prevLoadedId) {
    setPrevLoadedId(currentLoadedId);
    if (currentLoadedId !== null) {
      setMode('player');
      if (pendingStudioClipPath !== null && loaded?.value.filePath === pendingStudioClipPath) {
        setPendingStudioClipPath(null);
        setStudioRequest((prev) => ({
          tab: 'studio',
          nonce: (prev?.nonce ?? 0) + 1,
          loadedId: currentLoadedId,
        }));
      } else {
        setPendingStudioClipPath(null);
        setStudioRequest(null);
      }
    } else if (mode === 'player') {
      setMode('atlas');
      setPendingStudioClipPath(null);
      setStudioRequest(null);
    }
  }
  if (
    pendingStudioClipPath !== null &&
    (openState.kind === 'error' || openState.kind === 'canceled')
  ) {
    setPendingStudioClipPath(null);
  }

  const filterToggleRef = useRef<HTMLButtonElement>(null);
  const flightsTabRef = useRef<HTMLButtonElement>(null);
  const landmarkTabRef = useRef<HTMLButtonElement>(null);
  const sidebarId = useId();
  const flightsTabId = useId();
  const landmarkTabId = useId();
  const flightsPanelId = useId();
  const landmarkPanelId = useId();
  const [railTab, setRailTab] = useState<'flights' | 'landmark'>('flights');
  const [showCameraCones, setShowCameraCones] = useState(true);
  const [hoveredShot, setHoveredShot] = useState<ArchivePointShotMatch | null>(null);
  const [cameraViewEnabled, setCameraViewEnabled] = useState(false);
  const toggleCameraView = useCallback(() => {
    setCameraViewEnabled((enabled) => !enabled);
  }, []);
  const [mapMode, setMapMode] = useState<ReviewMapMode>('sidebar');
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [sort, setSort] = useState<ArchiveSort>('newest');
  const [hoveredFlightId, setHoveredFlightId] = useState<string | null>(null);
  const [tagEditorPath, setTagEditorPath] = useState<string | null>(null);
  const [renamingFlightId, setRenamingFlightId] = useState<string | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const playerControlsRef = useRef<PlayerViewControls | null>(null);
  const [shareLaunch, setShareLaunch] = useState<ShareLaunchRequest>({
    scope: 'all',
    nonce: 0,
  });
  const openMapStudio = useCallback(() => {
    if (loaded === null) return;
    setPendingStudioClipPath(null);
    setMode('player');
    setStudioRequest((prev) => ({
      tab: 'studio',
      nonce: (prev?.nonce ?? 0) + 1,
      loadedId: loaded.id,
    }));
  }, [loaded]);

  const {
    roots,
    offlineRoots,
    folderClipCounts,
    allFlights,
    totalLibraryFlights,
    totalLibraryClips,
    flights,
    mapFlights,
    libraryBounds,
    totalCount,
    offlineCount,
    scanning,
    resettingIndex,
    pruning,
    lastPrunedCount,
    scanProgress,
    error,
    mapView,
    selectedClipPath,
    filtersOpen,
    pointHits,
    pointShots,
    pointQueryCoord,
    pointQueryLoading,
    pointShotsLoading,
    pointShotFilters,
    nearbyClipsOpen,
    search,
    exactTags,
    tagSuggestions,
    filters,
    activeFilterCount,
    exportFlightIds,
    exportClipPaths,
    setDetailViewportBbox,
    setMapView,
    setMapBounds,
    setSelectedClipPath,
    setFiltersOpen,
    queryAtPoint,
    loadNearbyClips,
    setNearbyClipsOpen,
    setPointShotFilters,
    clearPointQuery,
    setSearch,
    addExactTag,
    removeExactTag,
    editTag,
    renameFlight,
    setFilters,
    clearFilters,
    removeFolder,
    rescan,
    cancelScan,
    revealClip,
    pruneOffline,
    resetIndex,
    dismissScanStatus,
    dismissPruneStatus,
    dismissError,
  } = archive;

  const stageRef = useRef<HTMLDivElement>(null);
  const reviewOrigin = useRef<{
    clip: string | undefined;
    result: string | undefined;
    listTop: number;
    landmarkTop: number;
  } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const returning = useRef(false);

  const openFromArchive = useCallback<ArchiveWorkspaceProps['onOpenClip']>(
    (...args) => {
      const stage = stageRef.current;
      const origin = document.activeElement instanceof HTMLElement ? document.activeElement.dataset : undefined;
      reviewOrigin.current = {
        clip: origin?.archiveClip,
        result: origin?.pointResult,
        listTop: listRef.current?.scrollTop ?? 0,
        landmarkTop: stage?.querySelector('.atlas-landmark-body')?.scrollTop ?? 0,
      };
      setPendingStudioClipPath(null);
      onOpenClip(...args);
    },
    [onOpenClip],
  );

  useEffect(() => {
    if (mode !== 'atlas' || !returning.current) return;
    returning.current = false;
    const stage = stageRef.current;
    const origin = reviewOrigin.current;
    reviewOrigin.current = null;
    if (!stage) return;
    if (origin && listRef.current) listRef.current.scrollTop = origin.listTop;
    const landmarkBody = stage.querySelector('.atlas-landmark-body');
    if (landmarkBody && origin) landmarkBody.scrollTop = origin.landmarkTop;
    const target = Array.from(stage.querySelectorAll<HTMLElement>('[data-point-result], [data-archive-clip]')).find(
      ({ dataset }) =>
        (origin?.result !== undefined && dataset.pointResult === origin.result) ||
        (origin?.clip !== undefined && dataset.archiveClip === origin.clip),
    );
    (target ?? stage.querySelector<HTMLElement>('.archive-map-canvas'))?.focus({ preventScroll: true });
  }, [mode]);

  const [expandedFlights, setExpandedFlights] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        flights
          .filter((flight) => flight.clips.some(({ path }) => path === selectedClipPath))
          .map(({ flightId }) => flightId),
      ),
  );
  const [scrollTarget, setScrollTarget] = useState<{ path: string } | null>(null);
  const opening = openState.kind === 'preparing';
  const hasRecording = loaded !== null;
  const hasGps = loaded !== null && loaded.value.scene !== null;

  const { items } = useMemo(
    () => archiveSidebar(flights, search, sort, exactTags),
    [exactTags, flights, search, sort],
  );
  const hasFolders = roots.length > 0;
  const hasSearch = search.trim() !== '' || exactTags.length > 0;
  const popoverFilterCount = countPopoverFilters(filters) + exactTags.length;

  const tagEditorClip =
    tagEditorPath === null
      ? undefined
      : flights.flatMap(({ clips }) => clips).find(({ path }) => path === tagEditorPath);

  const editor = tagEditorClip ? (
    <ArchiveTagEditor
      key={tagEditorClip.path}
      clip={tagEditorClip}
      suggestions={tagSuggestions}
      onEdit={editTag}
      onClose={() => {
        setTagEditorPath(null);
        const row = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[data-archive-clip]') ?? []).find(
          ({ dataset }) => dataset.archiveClip === tagEditorClip.path,
        );
        if (row?.disabled) row.closest<HTMLElement>('[tabindex="0"]')?.focus();
        else row?.focus();
      }}
    />
  ) : null;

  if (hoveredFlightId !== null && !items.some(({ flight }) => flight.flightId === hoveredFlightId)) {
    setHoveredFlightId(null);
  }

  const dateFormat = useMemo(
    () => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }),
    [locale],
  );

  const handleSelectClipFromMap = useCallback(
    (clipPath: string) => {
      setSelectedClipPath(clipPath);
      const flight = flights.find(({ clips }) => clips.some(({ path }) => path === clipPath));
      if (flight) {
        setExpandedFlights((previous) => new Set([...previous, flight.flightId]));
        setScrollTarget({ path: clipPath });
      }
    },
    [flights, setSelectedClipPath],
  );

  useLayoutEffect(() => {
    if (!scrollTarget) return;
    const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('[data-archive-clip]');
    const button = buttons && Array.from(buttons).find(({ dataset }) => dataset.archiveClip === scrollTarget.path);
    button?.scrollIntoView?.({ block: 'nearest' });
  }, [scrollTarget]);

  const handleClipListKeyDown = useCallback((event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const rows = [
      ...event.currentTarget.querySelectorAll<HTMLElement>(
        '.archive-flight-button:not(:disabled), .archive-clip-row:not(:disabled), .archive-clip-card[tabindex="0"]',
      ),
    ];
    const currentIndex = rows.findIndex((item) => item === document.activeElement);
    if (currentIndex === -1) return;
    event.preventDefault();
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const nextIndex = (currentIndex + delta + rows.length) % rows.length;
    rows[nextIndex].focus();
  }, []);

  const toggleFlight = useCallback((flightId: string) => {
    setExpandedFlights((previous) => {
      const next = new Set(previous);
      if (!next.delete(flightId)) next.add(flightId);
      return next;
    });
  }, []);

  const cancelRename = useCallback(() => setRenamingFlightId(null), []);

  const revealClipPath = useCallback((path: string) => void revealClip(path), [revealClip]);

  const toggleClipTagEditor = useCallback(
    (path: string) => {
      setSelectedClipPath(path);
      setTagEditorPath((previous) => (previous === path ? null : path));
    },
    [setSelectedClipPath],
  );

  const toggleExactTag = useCallback(
    (tag: string) => {
      if (exactTags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) {
        removeExactTag(tag);
      } else {
        addExactTag(tag);
      }
    },
    [addExactTag, exactTags, removeExactTag],
  );

  const openShareView = useCallback((nextScope: ShareScopeKind, flightIds?: readonly string[]) => {
    setShareLaunch((prev) => ({
      scope: nextScope,
      flightIds,
      nonce: prev.nonce + 1,
    }));
    setMode('share');
  }, []);

  const openFlightTrackExport = useCallback(
    (flightId: string) => {
      openShareView('selected', [flightId]);
    },
    [openShareView],
  );

  const handleModeChange = useCallback(
    (nextMode: WorkspaceMode) => {
      if (nextMode !== 'player' && mode === 'player') {
        playerControlsRef.current?.pause();
        if (nextMode === 'atlas') {
          returning.current = true;
        }
      }
      setMode(nextMode);
    },
    [mode],
  );

  const resetAllFilters = useCallback(() => {
    clearFilters();
    setSearch('');
    for (const tag of exactTags) {
      removeExactTag(tag);
    }
  }, [clearFilters, exactTags, removeExactTag, setSearch]);

  const exportFiltered = exportClipPaths !== undefined || exportFlightIds !== undefined;
  const exportLabel = exportFiltered ? t('archiveWorkspace.exportFiltered') : t('archiveWorkspace.exportArchive');
  const exportBlocker = scanning
    ? t('archiveWorkspace.exportWaitForScan')
    : (exportClipPaths ?? exportFlightIds)?.length === 0
      ? t('archiveWorkspace.exportNoMatches')
      : totalCount === 0
        ? t('archiveWorkspace.exportNoRecordings')
        : undefined;

  const openNotice =
    openState.kind === 'preparing' || openState.kind === 'canceled' || openState.kind === 'error' ? (
      <OpenNotice state={openState} onDismiss={onDismissOpenState} />
    ) : null;

  const errorAction =
    error?.code === 'ARCHIVE_SCHEMA_UNSUPPORTED'
      ? {
          label: resettingIndex ? t('archiveWorkspace.resettingIndex') : t('archiveWorkspace.resetIndex'),
          onClick: () => void resetIndex(),
          disabled: resettingIndex || scanning,
        }
      : undefined;

  const archiveErrorNotice =
    error && !foldersOpen ? <ErrorNotice error={error} action={errorAction} onDismiss={dismissError} /> : null;

  const pruneNotice =
    lastPrunedCount !== null && lastPrunedCount > 0 && !foldersOpen ? (
      <Notice tone="info" onDismiss={dismissPruneStatus}>
        {t('archiveWorkspace.prunedOffline', { count: lastPrunedCount })}
      </Notice>
    ) : null;

  const handleMapPointQuery = useCallback(
    (point: LatLon, radiusM: number) => {
      setHoveredShot(null);
      setShowCameraCones(true);
      setRailTab('landmark');
      void queryAtPoint(point, radiusM);
    },
    [queryAtPoint],
  );

  const handleClearPin = useCallback(() => {
    setHoveredShot(null);
    clearPointQuery();
  }, [clearPointQuery]);

  const handleLandmarkSortChange = useCallback(
    (sortBy: ArchiveShotsAtPointSort) => {
      setPointShotFilters({ ...pointShotFilters, sortBy });
    },
    [pointShotFilters, setPointShotFilters],
  );

  const landmarkProximity = useMemo(
    () => partitionLandmarkProximityHits(pointHits, pointShots),
    [pointHits, pointShots],
  );

  const previewTrackSection: PreviewTrackSection | null = hoveredShot
    ? {
        track: hoveredShot.clip.track,
        startSec: hoveredShot.startSec,
        endSec: hoveredShot.endSec,
      }
    : null;

  const handleRailTabKeyDown = useCallback((event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next = railTab === 'flights' ? 'landmark' : 'flights';
    setRailTab(next);
    (next === 'flights' ? flightsTabRef : landmarkTabRef).current?.focus();
  }, [railTab]);

  const playerHotkeysActive = mode === 'player' && loaded !== null && !foldersOpen;
  const isFiltered = activeFilterCount > 0 || hasSearch;

  return (
    <WorkspaceShell
      hasRecording={hasRecording}
      hasGps={hasGps}
      opening={opening}
      recording={loaded?.value ?? null}
      dateFormat={dateFormat}
      dialogs={dialogs}
      onCloseLocalOverlay={
        foldersOpen
          ? () => setFoldersOpen(false)
          : filtersOpen
            ? () => setFiltersOpen(false)
            : undefined
      }
      onOpen={onOpen}
      onOpenFolder={onOpenFolder}
      onHelp={onHelp}
      onOpenUpdate={onOpenUpdate}
      onExit={onExit}
      topBar={
        <DesktopTopBar
          mode={mode}
          onModeChange={handleModeChange}
          roots={roots}
          offlineRoots={offlineRoots}
          folderClipCounts={folderClipCounts}
          totalLibraryFlights={totalLibraryFlights}
          totalLibraryClips={totalLibraryClips}
          offlineCount={offlineCount}
          scanning={scanning}
          pruning={pruning}
          lastPrunedCount={lastPrunedCount}
          error={error}
          errorAction={errorAction}
          foldersOpen={foldersOpen}
          onToggleFolders={() => setFoldersOpen((open) => !open)}
          onCloseFolders={() => setFoldersOpen(false)}
          onAddFolder={onOpenFolder}
          onRemoveFolder={(root) => void removeFolder(root)}
          onRescan={(targetRoots) => void rescan(targetRoots)}
          onPruneOffline={pruneOffline}
          onDismissPruneStatus={dismissPruneStatus}
          onDismissError={dismissError}
        />
      }
      subBar={
        <AtlasScanStrip
          scanning={scanning}
          scanProgress={scanProgress}
          onCancel={() => void cancelScan()}
          onDismiss={dismissScanStatus}
        />
      }
      checkedItems={{
        mapSidebar: mapMode === 'sidebar',
        mapPip: mapMode === 'pip',
        mapOff: mapMode === 'off',
        reviewTelemetry,
        reviewTelemetryOutside: reviewTelemetryPlacement === 'outside',
        reviewTelemetryFootage: reviewTelemetryPlacement === 'footage',
        reviewTelemetryMap: reviewTelemetryPlacement === 'map',
      }}
      extraActions={{
        ...(hasGps
          ? {
              exportVideo: openMapStudio,
              settings: openMapStudio,
              exportTelemetry: onExportTelemetry,
              mapSidebar: () => setMapMode('sidebar'),
              mapPip: () => setMapMode('pip'),
              mapOff: () => setMapMode('off'),
            }
          : {}),
        ...(onToggleReviewTelemetry ? { reviewTelemetry: onToggleReviewTelemetry } : {}),
        ...(onChangeReviewTelemetryPlacement
          ? {
              reviewTelemetryOutside: () => onChangeReviewTelemetryPlacement('outside'),
              reviewTelemetryFootage: () => onChangeReviewTelemetryPlacement('footage'),
              reviewTelemetryMap: () => onChangeReviewTelemetryPlacement('map'),
            }
          : {}),
      }}
      hotkeyHandlers={
        playerHotkeysActive
          ? {
              togglePlay: () => playerControlsRef.current?.togglePlay(),
              stepBy: (delta) => playerControlsRef.current?.stepBy(delta),
              scrubTo: (frame) => playerControlsRef.current?.scrubTo(frame),
              prevShot: () => playerControlsRef.current?.prevShot(),
              nextShot: () => playerControlsRef.current?.nextShot(),
              swap: hasGps ? () => setMapMode((m) => (m === 'pip' ? 'sidebar' : 'pip')) : undefined,
              cycleMapLayout: hasGps
                ? () =>
                    setMapMode((m) =>
                      m === 'sidebar' ? 'pip' : m === 'pip' ? 'off' : 'sidebar',
                    )
                : undefined,
              toggleFullscreen: () => playerControlsRef.current?.toggleFullscreen(),
              exitFullscreen: () => playerControlsRef.current?.exitFullscreen(),
              zoomStep: (delta) => {
                if (hasGps) playerControlsRef.current?.zoomStep(delta);
              },
            }
          : undefined
      }
      hotkeyTiming={
        playerHotkeysActive ? { fps: loaded.value.video.fps, frames: loaded.value.video.frames } : undefined
      }
      showFooterControls={false}
      stage={(dispatch) => (
        <div className="archive-stage" ref={stageRef}>
          {mode === 'atlas' ? (
            <>
              <aside id={sidebarId} className="archive-sidebar">
                <section className="archive-clips" aria-label={t('archiveWorkspace.title')}>
                  {hasFolders ? (
                    <div
                      className="atlas-rail-tabs"
                      role="tablist"
                      aria-label={t('atlasLandmark.railTabsLabel')}
                    >
                      <button
                        ref={flightsTabRef}
                        id={flightsTabId}
                        type="button"
                        role="tab"
                        className={`atlas-rail-tab${railTab === 'flights' ? ' is-active' : ''}`}
                        aria-selected={railTab === 'flights'}
                        aria-controls={flightsPanelId}
                        tabIndex={railTab === 'flights' ? 0 : -1}
                        onClick={() => setRailTab('flights')}
                        onKeyDown={handleRailTabKeyDown}
                      >
                        {isFiltered
                          ? t('atlasLandmark.flightsTabFiltered', {
                              shown: items.length,
                              total: totalLibraryFlights,
                            })
                          : t('atlasLandmark.flightsTabCount', { count: items.length })}
                      </button>
                      <button
                        ref={landmarkTabRef}
                        id={landmarkTabId}
                        type="button"
                        role="tab"
                        className={`atlas-rail-tab${railTab === 'landmark' ? ' is-active' : ''}`}
                        aria-selected={railTab === 'landmark'}
                        aria-controls={landmarkPanelId}
                        tabIndex={railTab === 'landmark' ? 0 : -1}
                        onClick={() => setRailTab('landmark')}
                        onKeyDown={handleRailTabKeyDown}
                      >
                        {pointQueryCoord !== null && pointShots !== null
                          ? t('atlasLandmark.landmarkTabCount', { count: pointShots.length })
                          : t('atlasLandmark.landmarkTab')}
                      </button>
                    </div>
                  ) : null}

                  {hasFolders && railTab === 'landmark' ? (
                    <div
                      id={landmarkPanelId}
                      role="tabpanel"
                      aria-labelledby={landmarkTabId}
                      className="atlas-rail-tabpanel"
                    >
                      {openNotice}
                      <AtlasLandmarkPanel
                        coord={pointQueryCoord}
                        shots={pointShots}
                        hits={pointHits}
                        shotsLoading={pointShotsLoading}
                        hitsLoading={pointQueryLoading}
                        shotFilters={pointShotFilters}
                        nearbyClipsOpen={nearbyClipsOpen}
                        selectedShotKey={null}
                        onSortChange={handleLandmarkSortChange}
                        onClearPin={handleClearPin}
                        onShowNearbyClips={() => void loadNearbyClips()}
                        onHideNearbyClips={() => setNearbyClipsOpen(false)}
                        onHoverShot={setHoveredShot}
                        onOpenClip={openFromArchive}
                      />
                    </div>
                  ) : (
                    <div
                      id={flightsPanelId}
                      role={hasFolders ? 'tabpanel' : undefined}
                      aria-labelledby={hasFolders ? flightsTabId : undefined}
                      className="atlas-rail-tabpanel"
                    >
                      {hasFolders ? (
                        <div className="atlas-toolbar">
                      <div className="atlas-toolbar-search-row">
                        <ArchiveTagCombobox
                          inputRef={searchInput}
                          type="search"
                          label={t('atlasToolbar.searchPlaceholder')}
                          value={search}
                          suggestions={tagSuggestions}
                          excluded={exactTags}
                          leadingIcon={<Search size={14} />}
                          onChange={setSearch}
                          onPick={addExactTag}
                        />
                        <div className="atlas-sort-select">
                          <select
                            aria-label={t('archiveWorkspace.sortFlights')}
                            value={sort}
                            onChange={(event) => setSort(event.target.value as ArchiveSort)}
                          >
                            <option value="newest">{t('atlasToolbar.sortNewest')}</option>
                            <option value="oldest">{t('atlasToolbar.sortOldest')}</option>
                            <option value="longest">{t('atlasToolbar.sortLongest')}</option>
                            <option value="name">{t('atlasToolbar.sortName')}</option>
                          </select>
                          <ChevronDown size={13} className="atlas-sort-chevron" aria-hidden="true" />
                        </div>
                        <div className="atlas-filter-anchor">
                          <button
                            ref={filterToggleRef}
                            type="button"
                            className={`atlas-filter-btn${filtersOpen || popoverFilterCount > 0 ? ' is-active' : ''}`}
                            aria-haspopup="dialog"
                            aria-expanded={filtersOpen}
                            onClick={() => setFiltersOpen((open) => !open)}
                          >
                            <Funnel size={13} aria-hidden="true" />
                            <span>{t('archiveFilters.toggle')}</span>
                            {popoverFilterCount > 0 ? (
                              <span className="atlas-filter-badge">{popoverFilterCount}</span>
                            ) : null}
                          </button>
                          {filtersOpen ? (
                            <AtlasFilterPopover
                              filters={filters}
                              onFiltersChange={setFilters}
                              exactTags={exactTags}
                              tagSuggestions={tagSuggestions}
                              onToggleTag={toggleExactTag}
                              roots={roots}
                              anchorRef={filterToggleRef}
                              onReset={resetAllFilters}
                              onClose={() => setFiltersOpen(false)}
                            />
                          ) : null}
                        </div>
                        <button
                          type="button"
                          className="atlas-export-icon"
                          aria-disabled={exportBlocker !== undefined || undefined}
                          aria-label={exportLabel}
                          title={exportBlocker ?? exportLabel}
                          onClick={() => {
                            if (exportBlocker !== undefined) return;
                            openShareView(exportFiltered ? 'atlas' : 'all');
                          }}
                        >
                          <Download size={14} aria-hidden="true" />
                        </button>
                      </div>

                      <div className="atlas-toolbar-controls-row">
                        <div
                          className="atlas-availability-pills"
                          role="group"
                          aria-label={t('atlasToolbar.availabilityLabel')}
                        >
                          {AVAILABILITY_OPTIONS.map((opt) => {
                            const active = filters.availability === opt;
                            const label =
                              opt === 'all'
                                ? t('atlasToolbar.availabilityAll')
                                : opt === 'online'
                                  ? t('atlasToolbar.availabilityOnline')
                                  : t('atlasToolbar.availabilityOffline');
                            return (
                              <button
                                key={opt}
                                type="button"
                                className={`atlas-availability-pill${active ? ' is-active' : ''}`}
                                aria-pressed={active}
                                onClick={() => setFilters({ ...filters, availability: opt })}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          className={`atlas-sync-map-btn${filters.inMapView ? ' is-active' : ''}`}
                          aria-pressed={filters.inMapView}
                          onClick={() => setFilters({ ...filters, inMapView: !filters.inMapView })}
                        >
                          <MapIcon size={13} aria-hidden="true" />
                          <span>{t('atlasToolbar.syncWithMap')}</span>
                        </button>

                        <span className="atlas-result-count readout" role="status">
                          {isFiltered
                            ? t('atlasToolbar.showingOf', { shown: items.length, total: totalLibraryFlights })
                            : t('shell.flightCount', { count: items.length })}
                        </span>
                      </div>

                      {exactTags.length > 0 ? (
                        <div className="archive-tag-filter">
                          {exactTags.map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              className="archive-tag-chip archive-tag-chip-active"
                              aria-label={t('archiveTags.clearFilter', { tag })}
                              title={t('archiveTags.clearFilter', { tag })}
                              onClick={() => {
                                removeExactTag(tag);
                                searchInput.current?.focus();
                              }}
                            >
                              <Tag size={11} aria-hidden="true" />
                              <span>{tag}</span>
                              <X size={11} aria-hidden="true" />
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  <div className="archive-list-scroll" ref={listRef} onKeyDown={handleClipListKeyDown}>
                    {openNotice}
                    {archiveErrorNotice}
                    {pruneNotice}
                    {editor}

                    {items.length === 0 ? (
                      roots.length > 0 && !isFiltered && scanning ? null : (
                        <div className="archive-empty">
                          {roots.length === 0 ? (
                            <div className="archive-onboarding">
                              <h3 className="archive-onboarding-title">
                                {t('archiveWorkspace.emptyOnboardingTitle')}
                              </h3>
                              <p>{t('archiveWorkspace.emptyPrompt')}</p>
                              <div className="archive-onboarding-actions">
                                <p className="hint">{t('archiveWorkspace.emptyIndexHint')}</p>
                                <button
                                  type="button"
                                  className="primary"
                                  onClick={(event) => {
                                    event.currentTarget.focus();
                                    onOpenFolder();
                                  }}
                                  disabled={opening}
                                >
                                  <FolderPlus size={15} aria-hidden="true" />
                                  {t('archiveWorkspace.addFolder')}
                                </button>
                                <p className="hint">{t('archiveWorkspace.emptyOpenPrompt')}</p>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.currentTarget.focus();
                                    onOpen();
                                  }}
                                  disabled={opening}
                                >
                                  <Film size={15} aria-hidden="true" />
                                  {opening ? t('archiveWorkspace.preparing') : t('archiveWorkspace.openSingleFile')}
                                </button>
                              </div>
                            </div>
                          ) : isFiltered ? (
                            <div className="archive-onboarding">
                              <p className="hint">
                                {hasSearch
                                  ? exactTags.length > 0 || tagSuggestions.length > 0
                                    ? t('archiveTags.noMatches')
                                    : t('archiveWorkspace.noFilenameMatches')
                                  : t('archiveFilters.noMatches')}
                              </p>
                              <button type="button" onClick={resetAllFilters}>
                                {t('archiveFilters.clearAll')}
                              </button>
                            </div>
                          ) : (
                            <div className="archive-onboarding">
                              <p>{t('archiveWorkspace.noRecordings')}</p>
                              <div className="archive-onboarding-actions">
                                <button
                                  type="button"
                                  className="primary"
                                  onClick={onOpenFolder}
                                  disabled={opening}
                                >
                                  <FolderPlus size={15} aria-hidden="true" />
                                  {t('archiveWorkspace.addFolder')}
                                </button>
                                <button type="button" onClick={() => void rescan()}>
                                  <RefreshCw size={15} aria-hidden="true" />
                                  {t('archiveWorkspace.rescan')}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      )
                    ) : (
                      <ul className="archive-flight-list">
                        {items.map(({ flight, matches, day }) => {
                          const recordingDate = day
                            ? dateFormat.format(new Date(day))
                            : t('archiveWorkspace.undated');
                          return (
                            <ArchiveFlightCard
                              key={flight.flightId}
                              flight={flight}
                              recordingDate={recordingDate}
                              showDate
                              onHover={setHoveredFlightId}
                              matches={matches}
                              expanded={expandedFlights.has(flight.flightId)}
                              onToggle={toggleFlight}
                              opening={opening}
                              selectedClipPath={ownClipPath(flight, selectedClipPath)}
                              onSelectClip={setSelectedClipPath}
                              onOpenClip={openFromArchive}
                              onRevealClip={revealClipPath}
                              onEditTags={toggleClipTagEditor}
                              tagEditorPath={ownClipPath(flight, tagEditorPath)}
                              editor={null}
                              exactTags={exactTags}
                              onFilterTag={toggleExactTag}
                              renaming={renamingFlightId === flight.flightId}
                              onStartRename={setRenamingFlightId}
                              onCancelRename={cancelRename}
                              onRenameFlight={renameFlight}
                            />
                          );
                        })}
                      </ul>
                    )}
                  </div>
                    </div>
                  )}
                </section>
              </aside>

              <div className="explorer-main">
                <section className="archive-map-pane">
                  <ArchiveMap
                    flights={mapFlights}
                    exportFlights={flights}
                    libraryBounds={libraryBounds}
                    hoveredFlightId={hoveredFlightId}
                    style={settings.style}
                    selectedClipPath={selectedClipPath}
                    onSelectClip={handleSelectClipFromMap}
                    onOpenClip={openFromArchive}
                    onExportMapVideo={(clip) => {
                      if (loaded?.value.filePath === clip.path && !loaded.value.offline) {
                        openMapStudio();
                        return;
                      }
                      openFromArchive(clip.path);
                      setPendingStudioClipPath(clip.path);
                    }}
                    onExportFlightTrack={openFlightTrackExport}
                    onBoundsChange={setMapBounds}
                    onDetailViewportChange={setDetailViewportBbox}
                    initialMapView={mapView}
                    onMapViewChange={setMapView}
                    onStyleChange={(style) => onSettingsChange({ ...settings, style })}
                    pointQueryCoord={pointQueryCoord}
                    gazeCones={landmarkProximity.gazeCones}
                    showCameraCones={showCameraCones}
                    onToggleCameraCones={() => setShowCameraCones((on) => !on)}
                    hoveredShotKey={hoveredShot ? landmarkShotKey(hoveredShot) : null}
                    previewTrackSection={previewTrackSection}
                    onPointQuery={hasFolders ? handleMapPointQuery : undefined}
                  />
                </section>
              </div>
            </>
          ) : null}
          {loaded ? (
            <div
              className="explorer-main"
              hidden={mode !== 'player'}
              style={mode !== 'player' ? { display: 'none' } : undefined}
            >
              <PlayerPane
                key={loaded.id}
                session={loaded.value}
                flight={
                  flights.find((flight) =>
                    flight.clips.some((clip) => clip.path === loaded.value.filePath),
                  ) ?? null
                }
                mapMode={mapMode}
                onChangeMapMode={setMapMode}
                onReturnToAtlas={() => {
                  onReturnToMap();
                  setMode('atlas');
                }}
                onSelectClip={(clipPath) => openFromArchive(clipPath)}
                onOpenRecording={onOpen}
                onExportTelemetry={onExportTelemetry}
                inspectorRequest={
                  studioRequest !== null && studioRequest.loadedId === loaded.id
                    ? { tab: studioRequest.tab, nonce: studioRequest.nonce }
                    : null
                }
                settings={settings}
                onSettingsChange={onSettingsChange}
                initialSeekSec={loaded.initialSeekSec}
                referencePoint={loaded.referencePoint}
                highlightRange={loaded.highlightRange}
                showTelemetry={reviewTelemetry}
                telemetryPlacement={reviewTelemetryPlacement}
                cameraViewEnabled={cameraViewEnabled}
                onToggleCameraView={toggleCameraView}
                notice={openNotice ?? archiveErrorNotice}
                dispatch={dispatch}
                controlsRef={playerControlsRef}
                modalOpen={dialogs.modalOpen || foldersOpen || filtersOpen}
                active={mode === 'player'}
              />
            </div>
          ) : mode === 'player' ? (
            <div className="explorer-main">
              <section className="mode-empty-pane" aria-label={t('shell.modePlayer')}>
                <div className="mode-empty-card">
                  <div className="mode-empty-icon" aria-hidden="true">
                    <Play size={22} />
                  </div>
                  <h2 className="mode-empty-title">{t('shell.playerEmptyTitle')}</h2>
                  <p className="mode-empty-body">{t('shell.playerEmptyBody')}</p>
                  {openNotice ?? archiveErrorNotice}
                  <div className="mode-empty-actions">
                    <button
                      type="button"
                      className="primary"
                      onClick={() => {
                        onReturnToMap();
                        setMode('atlas');
                      }}
                    >
                      <MapIcon size={15} aria-hidden="true" />
                      <span>{t('shell.browseAtlas')}</span>
                    </button>
                    <button type="button" onClick={onOpen} disabled={opening}>
                      <Film size={15} aria-hidden="true" />
                      <span>{t('archiveWorkspace.openSingleFile')}</span>
                    </button>
                  </div>
                </div>
              </section>
            </div>
          ) : null}
          {mode === 'share' ? (
            <div className="explorer-main">
              <ShareConnectView
                allFlights={allFlights}
                atlasFlights={mapFlights}
                atlasExportFlightIds={exportFlightIds}
                atlasExportClipPaths={exportClipPaths}
                selectedClipPath={selectedClipPath}
                initialScope={shareLaunch.scope}
                initialSelectedFlightIds={shareLaunch.flightIds}
                initialRequestNonce={shareLaunch.nonce}
                scanning={scanning}
                hasFolders={hasFolders}
                mapStyle={settings.style}
                dateFormat={dateFormat}
                onAddFolder={onOpenFolder}
              />
            </div>
          ) : null}
        </div>
      )}
    />
  );
}
