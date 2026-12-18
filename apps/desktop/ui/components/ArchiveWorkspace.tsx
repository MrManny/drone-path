'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  ChevronDown,
  Download,
  Film,
  Folder,
  FolderPlus,
  Funnel,
  Map as MapIcon,
  RefreshCw,
  Search,
  Tag,
  X,
} from 'lucide-react';

import type { LatLon } from 'drone-path-core/geo';
import type { RenderConfig } from 'drone-path-engine/config';
import { leafName } from '../../shared/errors.js';
import { DEFAULT_REVIEW_TELEMETRY_PLACEMENT } from '../../shared/ipc.js';
import type { ArchiveFlightClipDto, ArchiveFlightDto, ReviewTelemetryPlacement, UiSession } from '../../shared/ipc.js';
import type { Dialogs } from '../hooks/useDialogs.js';
import type { ArchiveWorkspaceState } from '../hooks/useArchiveWorkspace.js';
import type { ReviewMapMode } from '../lib/layout.js';
import type { PlayerViewControls } from '../hooks/usePlayerView.js';
import type { TimelineInitialRange } from '../hooks/useTimelineViewport.js';
import { archiveSidebar } from '../lib/archivesidebar.js';
import type { ArchiveGrouping, ArchiveSort } from '../lib/archivesidebar.js';
import { useTranslation } from '../lib/i18n.js';
import type { PickState } from '../lib/pickstate.js';
import { ArchiveExportModal } from './ArchiveExportModal.js';
import type { ArchiveExportScope } from './ArchiveExportModal.js';
import { ArchiveFlightCard } from './ArchiveFlightCard.js';
import { ArchiveFilterChips, ArchiveFilterRail } from './ArchiveFilterRail.js';
import { ArchiveMap } from './ArchiveMap.js';
import { ArchiveTagCombobox } from './ArchiveTagCombobox.js';
import { ArchiveTagEditor } from './ArchiveTagEditor.js';
import { DialogShell } from './DialogShell.js';
import { ErrorNotice } from './ErrorNotice.js';
import { InlineStatus } from './InlineStatus.js';
import { Notice } from './Notice.js';
import { OpenNotice } from './OpenNotice.js';
import { PlayerPane } from './PlayerPane.js';
import { describeArchiveScan, WatchedFoldersPanel } from './WatchedFoldersPanel.js';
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
  onExportMapVideo?: (clip: ArchiveFlightClipDto) => void;
  onExportVideo: () => void;
  onExportTelemetry: () => void;
  onHelp: () => void;
  onOpenUpdate?: () => void;
  onReturnToMap: () => void;
  onExit: () => void;
  onDismissOpenState?: () => void;
  dialogs: Dialogs;
}

type ArchiveExportTarget = {
  scope: ArchiveExportScope;
  flightIds: string[] | undefined;
  clipPaths?: string[];
  label?: string;
};

// Passes a shared path to a card only when it names one of that card's clips,
// so memoized cards skip re-rendering when the path moves between other cards.
function ownClipPath(flight: ArchiveFlightDto, path: string | null): string | null {
  return path !== null && flight.clips.some((clip) => clip.path === path) ? path : null;
}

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
  onExportMapVideo,
  onExportVideo,
  onExportTelemetry,
  onHelp,
  onOpenUpdate,
  onReturnToMap,
  onExit,
  onDismissOpenState,
  dialogs,
}: ArchiveWorkspaceProps) {
  const t = useTranslation();
  const [compact, setCompact] = useState(false);
  useLayoutEffect(() => {
    const resize = () => setCompact(window.innerHeight <= 720);
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  const filterToggle = useRef<HTMLButtonElement>(null);
  const sidebarId = useId();
  const [mapSidebarCollapsed, setMapSidebarCollapsed] = useState(false);
  const [cameraViewEnabled, setCameraViewEnabled] = useState(false);
  const toggleCameraView = useCallback(() => {
    setCameraViewEnabled((enabled) => !enabled);
  }, []);
  const [expandedRecordingId, setExpandedRecordingId] = useState<number | null>(null);
  const [mapMode, setMapMode] = useState<ReviewMapMode>('sidebar');
  const sidebarCollapsed = loaded ? expandedRecordingId !== loaded.id : mapSidebarCollapsed;
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [sort, setSort] = useState<ArchiveSort>('oldest');
  const [grouping, setGrouping] = useState<ArchiveGrouping>('date');
  const [hoveredFlightId, setHoveredFlightId] = useState<string | null>(null);
  const [tagEditorPath, setTagEditorPath] = useState<string | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [confirmPruneOpen, setConfirmPruneOpen] = useState(false);
  const [exportModalBusy, setExportModalBusy] = useState(false);
  const playerControlsRef = useRef<PlayerViewControls | null>(null);
  const [exportTarget, setExportTarget] = useState<ArchiveExportTarget | null>(null);
  const exportModalOpen = exportTarget !== null;
  const {
    roots,
    offlineRoots,
    flights,
    mapFlights,
    libraryBounds,
    durationLimitSec,
    totalCount,
    offlineCount,
    visibleOfflineCount,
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
    pointQueryActive,
    pointTrayTab,
    pointShotFilters,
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
    togglePointQuery,
    setPointTrayTab,
    queryAtPoint,
    setPointShotFilters,
    clearPointShotFilters,
    clearPointQuery,
    setSearch,
    addExactTag,
    removeExactTag,
    editTag,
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
    trayTop: number;
    panelTop: number;
    shotsLeft: number;
  } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const returning = useRef(false);
  const openFromArchive = useCallback<ArchiveWorkspaceProps['onOpenClip']>((...args) => {
    const stage = stageRef.current;
    const origin = document.activeElement instanceof HTMLElement ? document.activeElement.dataset : undefined;
    reviewOrigin.current = {
      clip: origin?.archiveClip,
      result: origin?.pointResult,
      listTop: listRef.current?.scrollTop ?? 0,
      trayTop: stage?.querySelector('.archive-point-tray')?.scrollTop ?? 0,
      panelTop: stage?.querySelector('.archive-point-tray-panel')?.scrollTop ?? 0,
      shotsLeft: stage?.querySelector('.archive-point-shot-list')?.scrollLeft ?? 0,
    };
    onOpenClip(...args);
  }, [onOpenClip]);

  // The point tray mounts again on return and takes focus in its own effect.
  useEffect(() => {
    if (loaded || !returning.current) return;
    returning.current = false;
    const stage = stageRef.current;
    const origin = reviewOrigin.current;
    reviewOrigin.current = null;
    if (!stage) return;
    if (origin && listRef.current) listRef.current.scrollTop = origin.listTop;
    const tray = stage.querySelector('.archive-point-tray');
    const panel = stage.querySelector('.archive-point-tray-panel');
    const shots = stage.querySelector('.archive-point-shot-list');
    if (tray && origin) tray.scrollTop = origin.trayTop;
    if (panel && origin) panel.scrollTop = origin.panelTop;
    if (shots && origin) shots.scrollLeft = origin.shotsLeft;
    const target = Array.from(stage.querySelectorAll<HTMLElement>('[data-point-result], [data-archive-clip]'))
      .find(({ dataset }) => (origin?.result !== undefined && dataset.pointResult === origin.result)
        || (origin?.clip !== undefined && dataset.archiveClip === origin.clip));
    (target ?? stage.querySelector<HTMLElement>('.archive-map-canvas'))?.focus({ preventScroll: true });
  }, [loaded]);

  const [expandedFlights, setExpandedFlights] = useState<ReadonlySet<string>>(() => new Set(
    flights.filter((flight) => flight.clips.some(({ path }) => path === selectedClipPath))
      .map(({ flightId }) => flightId),
  ));
  const [scrollTarget, setScrollTarget] = useState<{ path: string } | null>(null);
  const opening = openState.kind === 'preparing';
  const hasRecording = loaded !== null;
  const hasGps = loaded !== null && loaded.value.scene !== null;
  const { dates, items, matchCount } = useMemo(
    () => archiveSidebar(flights, search, sort, exactTags), [exactTags, flights, search, sort],
  );
  const hasFolders = roots.length > 0;
  const dismissFilters = () => {
    setFiltersOpen(false);
    filterToggle.current?.focus();
  };
  const hasSearch = search.trim() !== '' || exactTags.length > 0;
  const tagEditorClip = tagEditorPath === null ? undefined
    : flights.flatMap(({ clips }) => clips).find(({ path }) => path === tagEditorPath);
  const editor = tagEditorClip ? (
    <ArchiveTagEditor key={tagEditorClip.path} clip={tagEditorClip} suggestions={tagSuggestions}
      onEdit={editTag} onClose={() => {
        setTagEditorPath(null);
        const row = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[data-archive-clip]') ?? [])
          .find(({ dataset }) => dataset.archiveClip === tagEditorClip.path);
        if (row?.disabled) row.closest<HTMLElement>('[tabindex="0"]')?.focus();
        else row?.focus();
      }} />
  ) : null;
  if (hoveredFlightId !== null && !items.some(({ flight }) => flight.flightId === hoveredFlightId)) {
    setHoveredFlightId(null);
  }
  const dateFormat = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }), [locale]);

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
    const items = [...event.currentTarget.querySelectorAll<HTMLElement>(
      '.archive-flight-button:not(:disabled), .archive-clip-row:not(:disabled), .archive-clip-card[tabindex="0"]',
    )];
    const currentIndex = items.findIndex((item) => item === document.activeElement);
    if (currentIndex === -1) return;
    event.preventDefault();
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const nextIndex = (currentIndex + delta + items.length) % items.length;
    items[nextIndex].focus();
  }, []);

  const toggleFlight = useCallback((flightId: string) => {
    setExpandedFlights((previous) => {
      const next = new Set(previous);
      if (!next.delete(flightId)) next.add(flightId);
      return next;
    });
  }, []);

  const revealClipPath = useCallback((path: string) => void revealClip(path), [revealClip]);

  const toggleClipTagEditor = useCallback((path: string) => {
    setSelectedClipPath(path);
    setTagEditorPath((previous) => previous === path ? null : path);
  }, [setSelectedClipPath]);

  const openFlightTrackExport = useCallback(
    (flightId: string) => {
      const flight = flights.find((item) => item.flightId === flightId);
      if (!flight) return;
      setExportTarget({
        scope: 'flight',
        flightIds: [flight.flightId],
        label: leafName(flight.clips[0].path),
      });
    },
    [flights],
  );

  function closeFoldersDialog() {
    if (pruning) return;
    if (confirmPruneOpen) setConfirmPruneOpen(false);
    else setFoldersOpen(false);
  }

  function closeExportDialog() {
    if (!exportModalBusy) setExportTarget(null);
  }

  const foldersPanelVisible = foldersOpen || dialogs.active === 'settings';
  const scanDisplay = describeArchiveScan(scanning, scanProgress, t);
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
          label: resettingIndex
            ? t('archiveWorkspace.resettingIndex')
            : t('archiveWorkspace.resetIndex'),
          onClick: () => void resetIndex(),
          disabled: resettingIndex || scanning,
        }
      : undefined;
  const archiveErrorNotice =
    error && !foldersPanelVisible ? (
      <ErrorNotice error={error} action={errorAction} onDismiss={dismissError} />
    ) : null;
  const scanNotice = !foldersPanelVisible && scanDisplay?.kind === 'scanning' ? (
    <InlineStatus
      divider={!sidebarCollapsed}
      className="archive-scan-status"
      label={scanDisplay.label}
      count={scanDisplay.count}
      detail={scanDisplay.detail}
      action={{
        label: t('archiveWorkspace.cancelScan'),
        onClick: () => void cancelScan(),
      }}
    />
  ) : !foldersPanelVisible && scanDisplay?.kind === 'canceled' ? (
    <InlineStatus
      busy={false}
      divider={!sidebarCollapsed}
      className="archive-scan-status"
      label={scanDisplay.label}
      action={{ ariaLabel: t('notice.dismiss'), onClick: dismissScanStatus }}
    />
  ) : null;
  const pruneNotice = lastPrunedCount !== null && lastPrunedCount > 0 && !foldersPanelVisible ? (
    <Notice tone="info" onDismiss={dismissPruneStatus}>
      {t('archiveWorkspace.prunedOffline', { count: lastPrunedCount })}
    </Notice>
  ) : null;
  const sidebarNotices = archiveErrorNotice || pruneNotice ? (
    <>
      {archiveErrorNotice}
      {pruneNotice}
    </>
  ) : null;
  const collapsedArchiveNotices = archiveErrorNotice || scanNotice || pruneNotice ? (
    <>
      {archiveErrorNotice}
      {scanNotice}
      {pruneNotice}
    </>
  ) : null;
  const mainOpenNotice = loaded || sidebarCollapsed ? openNotice : null;
  const mainArchiveNotices = sidebarCollapsed ? collapsedArchiveNotices : null;
  const mainNotices =
    mainOpenNotice || mainArchiveNotices ? (
      <>
        {mainOpenNotice}
        {mainArchiveNotices}
      </>
    ) : null;
  const playerHotkeysActive = loaded !== null && !exportModalOpen && !foldersOpen;

  return (
    <WorkspaceShell
      hasRecording={hasRecording}
      hasGps={hasGps}
      opening={opening}
      recording={loaded?.value ?? null}
      dateFormat={dateFormat}
      dialogs={dialogs}
      onCloseLocalOverlay={
        foldersOpen ? closeFoldersDialog : exportModalOpen ? closeExportDialog
          : compact && filtersOpen && hasFolders && !sidebarCollapsed ? dismissFilters : undefined
      }
      onOpen={onOpen}
      onOpenFolder={onOpenFolder}
      onHelp={onHelp}
      onOpenUpdate={onOpenUpdate}
      onExit={onExit}
      sidebarCollapsed={sidebarCollapsed}
      sidebarId={sidebarId}
      onToggleSidebar={() => {
        if (loaded) setExpandedRecordingId((id) => id === loaded.id ? null : loaded.id);
        else setMapSidebarCollapsed((collapsed) => !collapsed);
      }}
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
              exportVideo: onExportVideo,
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
              swap: hasGps ? () => setMapMode((mode) => mode === 'pip' ? 'sidebar' : 'pip') : undefined,
              zoomStep: (delta) => {
                if (hasGps) playerControlsRef.current?.zoomStep(delta);
              },
            }
          : undefined
      }
      hotkeyTiming={
        playerHotkeysActive
          ? { fps: loaded.value.video.fps, frames: loaded.value.video.frames }
          : undefined
      }
      showFooterControls={false}
      stage={(dispatch) => (
        <div className="archive-stage" ref={stageRef}>
          <aside
            id={sidebarId}
            className={`archive-sidebar${sidebarCollapsed ? ' is-collapsed' : ''}`}
            hidden={sidebarCollapsed}
          >
            <section className="archive-clips" aria-label={t('archiveWorkspace.title')}>
              {hasFolders ? (
                <div className="archive-clips-summary">
                  <div className="archive-pane-header">
                    <div>
                      <h2 className="archive-sidebar-title">{t('archiveWorkspace.title')}</h2>
                      <div className="archive-clips-counts" role="status">
                        <span className="readout">
                          {hasSearch
                            ? t('archiveWorkspace.searchCount', { count: matchCount, total: totalCount })
                            : t('archiveWorkspace.recordingCount', { count: totalCount })}
                        </span>
                        {visibleOfflineCount > 0 ? (
                          <span className="hint">{t('archiveWorkspace.offlineCount', { count: visibleOfflineCount })}</span>
                        ) : null}
                      </div>
                    </div>
                    <div className="archive-header-actions">
                      {roots.length > 0 && !foldersOpen ? (
                        <button
                          type="button"
                          className="archive-rescan-icon"
                          disabled={scanning}
                          aria-label={t('archiveWorkspace.rescan')}
                          title={t('archiveWorkspace.rescan')}
                          onClick={() => void rescan()}
                        >
                          <RefreshCw aria-hidden="true" />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="archive-export-trigger archive-header-icon"
                        aria-disabled={exportBlocker !== undefined || undefined}
                        aria-label={exportLabel}
                        title={exportBlocker ?? exportLabel}
                        onClick={() => {
                          if (exportBlocker !== undefined) return;
                          setExportTarget({
                            scope: exportFiltered ? 'filtered' : 'all',
                            flightIds: exportFlightIds,
                            clipPaths: exportClipPaths,
                          });
                        }}
                      >
                        <Download aria-hidden="true" />
                      </button>
                      <button type="button" className="archive-folders-button" aria-haspopup="dialog" onClick={() => setFoldersOpen(true)}>
                        <Folder aria-hidden="true" />
                        {t('archiveWorkspace.folders', { count: roots.length })}
                      </button>
                    </div>
                  </div>
                  <div className="archive-clips-actions">
                    <ArchiveTagCombobox
                      inputRef={searchInput}
                      type="search"
                      label={t('archiveWorkspace.searchFilenames')}
                      value={search}
                      suggestions={tagSuggestions}
                      excluded={exactTags}
                      leadingIcon={<Search size={15} />}
                      onChange={setSearch}
                      onPick={addExactTag}
                    />
                    <button
                      type="button"
                      className={`archive-filter-toggle${filtersOpen || activeFilterCount > 0 ? ' is-active' : ''}`}
                      ref={filterToggle}
                      aria-expanded={filtersOpen}
                      onClick={() => setFiltersOpen((open) => !open)}
                    >
                      <Funnel aria-hidden="true" />
                      <span>{t('archiveFilters.toggle')}</span>
                      {activeFilterCount > 0 ? (
                        <span className="archive-filter-count">{activeFilterCount}</span>
                      ) : null}
                    </button>
                  </div>
                  {compact && activeFilterCount > 0 ? (
                    <ArchiveFilterChips filters={filters} onChange={setFilters} onClear={clearFilters} />
                  ) : null}
                  {exactTags.length > 0 ? (
                    <div className="archive-tag-filter">
                      {exactTags.map((tag) => (
                        <button key={tag} type="button" className="archive-tag-chip archive-tag-chip-active"
                          aria-label={t('archiveTags.clearFilter', { tag })}
                          title={t('archiveTags.clearFilter', { tag })}
                          onClick={() => {
                            removeExactTag(tag);
                            searchInput.current?.focus();
                          }}>
                          <Tag aria-hidden="true" /><span>{tag}</span><X aria-hidden="true" />
                        </button>
                      ))}
                    </div>
                  ) : null}
                  <div className="archive-clips-view-actions">
                    <div className="archive-quiet-select archive-quiet-select-start">
                      <select aria-label={t('archiveWorkspace.sortFlights')} value={sort}
                        onChange={(event) => setSort(event.target.value === 'newest' ? 'newest' : 'oldest')}>
                        <option value="oldest">{t('archiveWorkspace.oldestFirst')}</option>
                        <option value="newest">{t('archiveWorkspace.newestFirst')}</option>
                      </select>
                      <ChevronDown className="archive-quiet-select-chevron" aria-hidden="true" />
                    </div>
                    <div className="archive-quiet-select archive-quiet-select-end">
                      <select aria-label={t('archiveWorkspace.groupFlights')} value={grouping}
                        onChange={(event) => setGrouping(event.target.value === 'none' ? 'none' : 'date')}>
                        <option value="date">{t('archiveWorkspace.groupByDate')}</option>
                        <option value="none">{t('archiveWorkspace.noGrouping')}</option>
                      </select>
                      <ChevronDown className="archive-quiet-select-chevron" aria-hidden="true" />
                    </div>
                  </div>
                </div>
              ) : null}
              {hasFolders && filtersOpen ? (
                <ArchiveFilterRail
                  filters={filters}
                  durationLimitSec={durationLimitSec}
                  activeCount={activeFilterCount}
                  hasSearch={hasSearch}
                  onDismiss={compact ? dismissFilters : undefined}
                  resultCount={matchCount}
                  onChange={setFilters}
                  onClear={clearFilters}
                />
              ) : null}
              {!sidebarCollapsed ? scanNotice : null}
              <div className="archive-list-scroll" ref={listRef} onKeyDown={handleClipListKeyDown}>
                {!loaded && !sidebarCollapsed ? openNotice : null}
                {!sidebarCollapsed ? sidebarNotices : null}
                {!compact ? editor : null}
                {dates.length === 0 ? (
                  roots.length > 0 && !hasSearch && activeFilterCount === 0 && scanning ? null : (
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
                              <FolderPlus aria-hidden="true" />
                              {t('archiveWorkspace.addFolder')}
                            </button>
                            <p className="hint">{t('archiveWorkspace.emptyOpenPrompt')}</p>
                            <button type="button" onClick={(event) => {
                              event.currentTarget.focus();
                              onOpen();
                            }} disabled={opening}>
                              <Film aria-hidden="true" />
                              {opening ? t('archiveWorkspace.preparing') : t('archiveWorkspace.openSingleFile')}
                            </button>
                          </div>
                        </div>
                      ) : hasSearch ? (
                        <>
                          <p className="hint">{exactTags.length > 0 || tagSuggestions.length > 0
                            ? t('archiveTags.noMatches')
                            : t('archiveWorkspace.noFilenameMatches')}</p>
                          {search.trim() ? (
                            <button type="button" onClick={() => {
                              setSearch('');
                              searchInput.current?.focus();
                            }}>{t('archiveFilters.clearSearch')}</button>
                          ) : null}
                        </>
                      ) : activeFilterCount > 0 ? (
                        <p className="hint">{t('archiveFilters.noMatches')}</p>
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
                              <FolderPlus aria-hidden="true" />
                              {t('archiveWorkspace.addFolder')}
                            </button>
                            <button type="button" onClick={() => void rescan()}>
                              <RefreshCw aria-hidden="true" />
                              {t('archiveWorkspace.rescan')}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                ) : (
                  <div className="archive-flights">
                    {(() => {
                      const renderFlightCard = (
                        { flight, matches, day }: (typeof items)[number],
                        recordingDate: string = day ? dateFormat.format(new Date(day)) : t('archiveWorkspace.undated'),
                        showDate = grouping === 'none',
                      ) => (
                        <ArchiveFlightCard
                          key={flight.flightId}
                          flight={flight}
                          recordingDate={recordingDate}
                          showDate={showDate}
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
                          editor={compact && ownClipPath(flight, tagEditorPath) ? editor : null}
                          exactTags={exactTags}
                          onFilterTag={addExactTag}
                        />
                      );

                      if (grouping === 'none') {
                        return <ul className="archive-flight-list">{items.map((item) => renderFlightCard(item))}</ul>;
                      }
                      return dates.map(([day, groupItems]) => {
                        const recordingDate = day ? dateFormat.format(new Date(day)) : t('archiveWorkspace.undated');
                        const groupClipCount = groupItems.reduce(
                          (sum, item) => sum + (item.matches?.size ?? item.flight.clips.length),
                          0,
                        );
                        return (
                          <section key={day ?? 'undated'} className="archive-date-group">
                            <div className="archive-date-header">
                              <ChevronDown className="archive-date-chevron" aria-hidden="true" />
                              <h3 className="archive-date-heading">{recordingDate}</h3>
                              <span className="archive-date-count">{groupClipCount}</span>
                            </div>
                            <ul className="archive-flight-list">
                              {groupItems.map((item) => renderFlightCard(item, recordingDate, false))}
                            </ul>
                          </section>
                        );
                      });
                    })()}
                  </div>
                )}
              </div>
            </section>
            {loaded ? (
              <div className="archive-return">
                <button type="button" disabled={opening} onClick={() => {
                  playerControlsRef.current?.pause();
                  returning.current = true;
                  setMapSidebarCollapsed(false);
                  onReturnToMap();
                }}>
                  <MapIcon aria-hidden="true" />
                  {t('archiveWorkspace.returnToMap')}
                </button>
              </div>
            ) : null}
          </aside>

          <div className="explorer-main">
            {loaded ? (
              <PlayerPane
                key={loaded.id}
                session={loaded.value}
                mapMode={mapMode}
                settings={settings}
                onSettingsChange={onSettingsChange}
                initialSeekSec={loaded.initialSeekSec}
                referencePoint={loaded.referencePoint}
                highlightRange={loaded.highlightRange}
                showTelemetry={reviewTelemetry}
                telemetryPlacement={reviewTelemetryPlacement}
                cameraViewEnabled={cameraViewEnabled}
                onToggleCameraView={toggleCameraView}
                notice={mainNotices}
                dispatch={dispatch}
                controlsRef={playerControlsRef}
              />
            ) : (
              <section className="archive-map-pane">
                <ArchiveMap
                  flights={mapFlights}
                  exportFlights={flights}
                  libraryBounds={libraryBounds}
                  hoveredFlightId={sidebarCollapsed ? null : hoveredFlightId}
                  style={settings.style}
                  selectedClipPath={selectedClipPath}
                  onSelectClip={handleSelectClipFromMap}
                  onOpenClip={openFromArchive}
                  onExportMapVideo={onExportMapVideo}
                  onExportFlightTrack={openFlightTrackExport}
                  onBoundsChange={setMapBounds}
                  onDetailViewportChange={setDetailViewportBbox}
                  initialMapView={mapView}
                  onMapViewChange={setMapView}
                  onStyleChange={(style) => onSettingsChange({ ...settings, style })}
                  pointQueryActive={hasFolders && pointQueryActive}
                  onTogglePointQuery={hasFolders ? togglePointQuery : undefined}
                  pointQueryCoord={pointQueryCoord}
                  pointHits={pointHits}
                  pointShots={pointShots}
                  pointQueryLoading={pointQueryLoading}
                  pointShotsLoading={pointShotsLoading}
                  pointTrayTab={pointTrayTab}
                  onPointTrayTabChange={setPointTrayTab}
                  pointShotFilters={pointShotFilters}
                  onPointShotFiltersChange={setPointShotFilters}
                  onClearPointShotFilters={clearPointShotFilters}
                  onPointQuery={(point, radiusM) => void queryAtPoint(point, radiusM)}
                  onClearPointQuery={clearPointQuery}
                />
                {mainNotices ? (
                  <div className="explorer-notices">{mainNotices}</div>
                ) : null}
              </section>
            )}
          </div>
          {foldersOpen ? (
            <DialogShell
              title={confirmPruneOpen
                ? t('archiveWorkspace.pruneOfflineTitle')
                : t('archiveWorkspace.watchedFolders')}
              panelClass={confirmPruneOpen ? 'confirm-panel' : 'settings-dialog-panel'}
              focusKey={confirmPruneOpen ? 'prune' : 'folders'}
              blockedReason={pruning ? t('archiveWorkspace.pruningOffline') : undefined}
              closeOnBackdrop={!pruning}
              onClose={closeFoldersDialog}
            >
              <WatchedFoldersPanel
                roots={roots}
                offlineRoots={offlineRoots}
                offlineCount={offlineCount}
                scanning={scanning}
                pruning={pruning}
                lastPrunedCount={lastPrunedCount}
                scanProgress={scanProgress}
                error={error}
                errorAction={errorAction}
                confirmPruneOpen={confirmPruneOpen}
                onConfirmPruneChange={setConfirmPruneOpen}
                onAddFolder={onOpenFolder}
                onRemoveFolder={(root) => void removeFolder(root)}
                onRescan={() => void rescan()}
                onCancelScan={() => void cancelScan()}
                onPruneOffline={pruneOffline}
                onDismissPruneStatus={dismissPruneStatus}
                onDismissError={dismissError}
                onClose={closeFoldersDialog}
              />
            </DialogShell>
          ) : null}
          {exportTarget ? (
            <ArchiveExportModal
              flightIds={exportTarget.flightIds}
              clipPaths={exportTarget.clipPaths}
              scope={exportTarget.scope}
              scopeLabel={exportTarget.label}
              onClose={closeExportDialog}
              onBusyChange={setExportModalBusy}
            />
          ) : null}
        </div>
      )}
    />
  );
}
