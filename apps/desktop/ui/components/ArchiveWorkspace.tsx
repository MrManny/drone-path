'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from 'react';
import { Film, Map as MapIcon, Play } from 'lucide-react';

import type { LatLon } from 'drone-path-core/geo';
import type { RenderConfig } from 'drone-path-engine/config';
import { DEFAULT_REVIEW_TELEMETRY_PLACEMENT } from '../../shared/ipc.js';
import type { ArchivePointShotMatch, ReviewTelemetryPlacement, UiSession } from '../../shared/ipc.js';
import type { Dialogs } from '../hooks/useDialogs.js';
import type { ArchiveWorkspaceState } from '../hooks/useArchiveWorkspace.js';
import type { ReviewMapMode } from '../lib/layout.js';
import type { PlayerViewControls } from '../hooks/usePlayerView.js';
import type { TimelineInitialRange } from '../hooks/useTimelineViewport.js';
import { useLatestRef } from '../hooks/useLatestRef.js';
import { usePlayerHotkeyHandlers } from '../hooks/usePlayerHotkeyHandlers.js';
import { useWorkspaceMode } from '../hooks/useWorkspaceMode.js';
import type { OpenClipHandler } from '../hooks/useWorkspaceMode.js';
import { flightOfClip } from '../lib/archiveclips.js';
import { archiveSidebar } from '../lib/archivesidebar.js';
import type { ArchiveSort } from '../lib/archivesidebar.js';
import { landmarkShotKey, partitionLandmarkProximityHits } from '../lib/pointshots.js';
import type { PreviewTrackSection } from '../lib/pointshots.js';
import {
  DEFAULT_ATLAS_SPLIT_BOUNDS,
  SPLIT_LARGE_STEP_PX,
  SPLIT_STEP_PX,
  atlasSplitBoundsForStage,
  clampSplitWidth,
  resolveAtlasSplitWidth,
} from '../lib/splitwidth.js';
import type { SplitBounds } from '../lib/splitwidth.js';
import { useTranslation } from '../lib/i18n.js';
import type { PickState } from '../lib/pickstate.js';
import type { ShareScopeKind } from '../lib/sharetracks.js';
import { ArchiveMap } from './ArchiveMap.js';
import { AtlasScanStrip } from './AtlasScanStrip.js';
import { AtlasSidebar } from './AtlasSidebar.js';
import { DesktopTopBar } from './DesktopTopBar.js';
import { ErrorNotice } from './ErrorNotice.js';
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
  onOpenClip: OpenClipHandler;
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
  const playerControlsRef = useRef<PlayerViewControls | null>(null);
  const {
    mode,
    setMode,
    changeMode,
    returnToAtlas,
    studioRequest,
    stageRef,
    listRef,
    openFromArchive,
    openMapStudio,
    openMapStudioForClip,
  } = useWorkspaceMode({
    loaded,
    openState,
    onOpenClip,
    onReturnToMap,
    playerControlsRef,
  });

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
  const [atlasRailWidth, setAtlasRailWidth] = useState<number | null>(null);
  const [atlasBounds, setAtlasBounds] = useState<SplitBounds>(DEFAULT_ATLAS_SPLIT_BOUNDS);
  const [atlasDragging, setAtlasDragging] = useState(false);
  const atlasDragCleanupRef = useRef<(() => void) | null>(null);
  const atlasBoundsRef = useLatestRef(atlasBounds);
  const atlasRailWidthRef = useLatestRef(atlasRailWidth);
  const currentAtlasWidth = resolveAtlasSplitWidth(atlasRailWidth, atlasBounds);
  const [shareLaunch, setShareLaunch] = useState<ShareLaunchRequest>({
    scope: 'all',
    nonce: 0,
  });

  useLayoutEffect(() => {
    if (mode !== 'atlas') return;
    const stage = stageRef.current;
    if (!stage) return;
    const syncBounds = (measuredWidth: number): void => {
      const next = atlasSplitBoundsForStage(measuredWidth);
      setAtlasBounds((prev) => (prev.min === next.min && prev.max === next.max ? prev : next));
      const custom = atlasRailWidthRef.current;
      if (measuredWidth > 0 && custom !== null) {
        const clamped = clampSplitWidth(custom, next);
        if (clamped !== custom) setAtlasRailWidth(clamped);
      }
    };
    syncBounds(stage.clientWidth);
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      const measured = stage.clientWidth || entry?.contentRect?.width || 0;
      syncBounds(measured);
    });
    observer.observe(stage);
    return () => observer.disconnect();
  }, [atlasRailWidthRef, mode, stageRef]);

  useEffect(() => () => atlasDragCleanupRef.current?.(), []);
  useEffect(() => {
    if (mode !== 'atlas') atlasDragCleanupRef.current?.();
  }, [mode]);

  const startAtlasDrag = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      if (typeof event.button === 'number' && event.button !== 0) return;
      event.preventDefault();
      atlasDragCleanupRef.current?.();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setAtlasDragging(true);
      const startX = event.clientX;
      const startWidth = currentAtlasWidth;

      const onMove = (ev: PointerEvent): void => {
        setAtlasRailWidth(clampSplitWidth(startWidth + (ev.clientX - startX), atlasBoundsRef.current));
      };
      const stop = (): void => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', stop);
        window.removeEventListener('pointercancel', stop);
        setAtlasDragging(false);
        if (atlasDragCleanupRef.current === stop) atlasDragCleanupRef.current = null;
      };
      atlasDragCleanupRef.current = stop;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', stop);
      window.addEventListener('pointercancel', stop);
    },
    [atlasBoundsRef, currentAtlasWidth],
  );

  const handleAtlasSeparatorKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>): void => {
      const step = event.shiftKey ? SPLIT_LARGE_STEP_PX : SPLIT_STEP_PX;
      let next: number | null = null;
      if (event.key === 'ArrowRight') next = clampSplitWidth(currentAtlasWidth + step, atlasBounds);
      else if (event.key === 'ArrowLeft') next = clampSplitWidth(currentAtlasWidth - step, atlasBounds);
      else if (event.key === 'Home') next = atlasBounds.min;
      else if (event.key === 'End') next = atlasBounds.max;
      if (next !== null) {
        event.preventDefault();
        setAtlasRailWidth(next);
      }
    },
    [atlasBounds, currentAtlasWidth],
  );

  const resetAtlasWidth = useCallback(() => setAtlasRailWidth(null), []);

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
    search,
    exactTags,
    activeFilterCount,
    exportFlightIds,
    exportClipPaths,
    setDetailViewportBbox,
    setMapView,
    setMapBounds,
    setSelectedClipPath,
    setFiltersOpen,
    queryAtPoint,
    clearPointQuery,
    removeFolder,
    rescan,
    cancelScan,
    pruneOffline,
    resetIndex,
    dismissScanStatus,
    dismissPruneStatus,
    dismissError,
  } = archive;

  const [expandedFlights, setExpandedFlights] = useState<ReadonlySet<string>>(() => {
    const flight = flightOfClip(flights, selectedClipPath);
    return new Set(flight ? [flight.flightId] : []);
  });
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
      const flight = flightOfClip(flights, clipPath);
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
  }, [listRef, scrollTarget]);

  const toggleFlight = useCallback((flightId: string) => {
    setExpandedFlights((previous) => {
      const next = new Set(previous);
      if (!next.delete(flightId)) next.add(flightId);
      return next;
    });
  }, []);

  const openShareView = useCallback(
    (nextScope: ShareScopeKind, flightIds?: readonly string[]) => {
      setShareLaunch((prev) => ({
        scope: nextScope,
        flightIds,
        nonce: prev.nonce + 1,
      }));
      setMode('share');
    },
    [setMode],
  );

  const openFlightTrackExport = useCallback(
    (flightId: string) => {
      openShareView('selected', [flightId]);
    },
    [openShareView],
  );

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

  const handleMapPointQuery = useCallback(
    (point: LatLon, radiusM: number) => {
      setHoveredShot(null);
      setShowCameraCones(true);
      void queryAtPoint(point, radiusM);
    },
    [queryAtPoint],
  );

  const handleClearPin = useCallback(() => {
    setHoveredShot(null);
    clearPointQuery();
  }, [clearPointQuery]);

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

  const playerHotkeysActive = mode === 'player' && loaded !== null && !foldersOpen;
  const playerHotkeyHandlers = usePlayerHotkeyHandlers(playerControlsRef, hasGps, setMapMode);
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
          onModeChange={changeMode}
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
      hotkeyHandlers={playerHotkeysActive ? playerHotkeyHandlers : undefined}
      hotkeyTiming={
        playerHotkeysActive ? { fps: loaded.value.video.fps, frames: loaded.value.video.frames } : undefined
      }
      showFooterControls={false}
      stage={(dispatch) => (
        <div
          className="archive-stage"
          ref={stageRef}
          style={mode === 'atlas' ? ({ '--atlas-rail-w': `${currentAtlasWidth}px` } as CSSProperties) : undefined}
        >
          {mode === 'atlas' ? (
            <>
              <AtlasSidebar
                archive={archive}
                items={items}
                sort={sort}
                onSortChange={setSort}
                isFiltered={isFiltered}
                hasSearch={hasSearch}
                opening={opening}
                foldersOpen={foldersOpen}
                openNotice={openNotice}
                archiveErrorNotice={archiveErrorNotice}
                dateFormat={dateFormat}
                listRef={listRef}
                expandedFlights={expandedFlights}
                onToggleFlight={toggleFlight}
                onHoverFlight={setHoveredFlightId}
                tagEditorPath={tagEditorPath}
                onTagEditorPathChange={setTagEditorPath}
                renamingFlightId={renamingFlightId}
                onRenamingFlightIdChange={setRenamingFlightId}
                onOpenClip={openFromArchive}
                onOpen={onOpen}
                onOpenFolder={onOpenFolder}
                onHoverShot={setHoveredShot}
                onClearPin={handleClearPin}
              />

              <div
                className={`stage-splitter atlas-stage-splitter${atlasDragging ? ' dragging' : ''}`}
                role="separator"
                aria-orientation="vertical"
                aria-label={t('archiveWorkspace.resizeFlightsPane')}
                aria-valuemin={atlasBounds.min}
                aria-valuemax={atlasBounds.max}
                aria-valuenow={currentAtlasWidth}
                tabIndex={0}
                onPointerDown={startAtlasDrag}
                onDoubleClick={resetAtlasWidth}
                onKeyDown={handleAtlasSeparatorKeyDown}
              >
                <div className="stage-splitter-thumb" aria-hidden="true">
                  <span className="stage-splitter-dot" />
                  <span className="stage-splitter-dot" />
                  <span className="stage-splitter-dot" />
                </div>
              </div>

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
                    onExportMapVideo={(clip) => openMapStudioForClip(clip.path)}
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
                flight={flightOfClip(flights, loaded.value.filePath) ?? null}
                mapMode={mapMode}
                onChangeMapMode={setMapMode}
                onReturnToAtlas={returnToAtlas}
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
                      onClick={returnToAtlas}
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
