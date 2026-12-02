'use client';

import { useCallback, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  Download,
  Film,
  Folder,
  FolderPlus,
  Funnel,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';

import type { RenderConfig } from 'drone-path-engine/config';
import { leafName } from '../../shared/errors.js';
import type { ArchiveFlightClipDto, ArchiveFlightDto, UiSession } from '../../shared/ipc.js';
import type { Dialogs } from '../hooks/useDialogs.js';
import type { ArchiveWorkspaceState } from '../hooks/useArchiveWorkspace.js';
import type { PlayerViewControls } from '../hooks/usePlayerView.js';
import { archiveSidebar } from '../lib/archivesidebar.js';
import type { ArchiveSort } from '../lib/archivesidebar.js';
import { useTranslation } from '../lib/i18n.js';
import type { PickState } from '../lib/pickstate.js';
import { ArchiveExportModal } from './ArchiveExportModal.js';
import type { ArchiveExportScope } from './ArchiveExportModal.js';
import { ArchiveFlightCard } from './ArchiveFlightCard.js';
import { ArchiveFilterRail } from './ArchiveFilterRail.js';
import { ArchiveMap } from './ArchiveMap.js';
import { DialogShell } from './DialogShell.js';
import { ErrorNotice } from './ErrorNotice.js';
import { Notice } from './Notice.js';
import { OpenNotice } from './OpenNotice.js';
import { PlayerPane } from './PlayerPane.js';
import { WorkspaceShell } from './WorkspaceShell.js';

export interface LoadedPlayerSession {
  id: number;
  value: UiSession;
  initialSeekSec?: number;
}

interface ArchiveWorkspaceProps {
  archive: ArchiveWorkspaceState;
  locale: string;
  loaded: LoadedPlayerSession | null;
  settings: RenderConfig;
  onSettingsChange: (config: RenderConfig) => void;
  openState: PickState;
  onOpen: () => void;
  onOpenFolder: () => void;
  onOpenClip: (path: string, seekSec?: number) => void;
  onBackToMap: () => void;
  onExportClipVideo?: (clip: ArchiveFlightClipDto) => void;
  onExportVideo: () => void;
  onExportTelemetry: () => void;
  onHelp: () => void;
  onExit: () => void;
  onDismissOpenState?: () => void;
  dialogs: Dialogs;
}

type ArchiveExportTarget = {
  scope: ArchiveExportScope;
  flightIds: string[] | undefined;
  label?: string;
};

export function ArchiveWorkspace({
  archive,
  locale,
  loaded,
  settings,
  onSettingsChange,
  openState,
  onOpen,
  onOpenFolder,
  onOpenClip,
  onBackToMap,
  onExportClipVideo,
  onExportVideo,
  onExportTelemetry,
  onHelp,
  onExit,
  onDismissOpenState,
  dialogs,
}: ArchiveWorkspaceProps) {
  const t = useTranslation();
  const sidebarId = useId();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<ArchiveSort>('oldest');
  const [hoveredFlightId, setHoveredFlightId] = useState<string | null>(null);
  const [confirmPruneOpen, setConfirmPruneOpen] = useState(false);
  const [exportModalBusy, setExportModalBusy] = useState(false);
  const playerControlsRef = useRef<PlayerViewControls | null>(null);
  const [exportTarget, setExportTarget] = useState<ArchiveExportTarget | null>(null);
  const exportModalOpen = exportTarget !== null;
  const {
    roots,
    offlineRoots,
    flights,
    durationLimitSec,
    totalCount,
    offlineCount,
    visibleOfflineCount,
    scanning,
    pruning,
    lastPrunedCount,
    scanProgress,
    error,
    mapView,
    selectedClipPath,
    filtersOpen,
    pointHits,
    pointQueryCoord,
    pointQueryLoading,
    pointQueryActive,
    filters,
    activeFilterCount,
    exportFlightIds,
    setDetailViewportBbox,
    setMapView,
    setSelectedClipPath,
    setFiltersOpen,
    togglePointQuery,
    queryAtPoint,
    clearPointQuery,
    setFilters,
    clearFilters,
    removeFolder,
    rescan,
    cancelScan,
    revealClip,
    pruneOffline,
    dismissPruneStatus,
    dismissError,
  } = archive;

  const listRef = useRef<HTMLDivElement>(null);
  const [expandedFlights, setExpandedFlights] = useState<ReadonlySet<string>>(() => new Set(
    flights.filter((flight) => flight.clips.some(({ path }) => path === selectedClipPath))
      .map(({ flightId }) => flightId),
  ));
  const [scrollTarget, setScrollTarget] = useState<{ path: string } | null>(null);
  const opening = openState.kind === 'preparing';
  const hasRecording = loaded !== null;
  const { dates, matchCount } = useMemo(() => archiveSidebar(flights, search, sort), [flights, search, sort]);
  if (hoveredFlightId !== null && !dates.some(([, items]) =>
    items.some(({ flight }) => flight.flightId === hoveredFlightId))) {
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
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>(
      '.archive-flight-button:not(:disabled), .archive-clip-row:not(:disabled)',
    )];
    if (buttons.length === 0) return;
    const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (currentIndex === -1) return;
    event.preventDefault();
    const delta = event.key === 'ArrowDown' ? 1 : -1;
    const nextIndex = (currentIndex + delta + buttons.length) % buttons.length;
    buttons[nextIndex].focus();
  }, []);

  const openMapAppearance = useCallback(() => {
    dialogs.dispatchDialog({ type: 'openMapAppearance' });
  }, [dialogs]);

  const openFlightTrackExport = useCallback((flight: ArchiveFlightDto) => {
    setExportTarget({
      scope: 'flight',
      flightIds: [flight.flightId],
      label: leafName(flight.clips[0].path),
    });
  }, []);

  const openFlightTrackExportById = useCallback(
    (flightId: string) => {
      const flight = flights.find((item) => item.flightId === flightId);
      if (flight) openFlightTrackExport(flight);
    },
    [flights, openFlightTrackExport],
  );

  function closeFoldersDialog() {
    if (pruning) return;
    if (confirmPruneOpen) setConfirmPruneOpen(false);
    else setFoldersOpen(false);
  }

  function closeExportDialog() {
    if (!exportModalBusy) setExportTarget(null);
  }

  const scanStatusText = scanning
    ? scanProgress?.currentPath
      ? t('archiveWorkspace.scanningFile', {
          count: scanProgress.scanned,
          name: leafName(scanProgress.currentPath),
        })
      : t('archiveWorkspace.scanning', { count: scanProgress?.scanned ?? 0 })
    : scanProgress?.phase === 'done'
      ? t('archiveWorkspace.scanDone', { count: scanProgress.scanned })
      : scanProgress?.phase === 'canceled'
        ? t('archiveWorkspace.scanCanceled')
        : null;

  const openNotice =
    openState.kind === 'preparing' || openState.kind === 'canceled' || openState.kind === 'error' ? (
      <OpenNotice state={openState} onDismiss={onDismissOpenState} />
    ) : null;
  const archiveErrorNotice =
    error && !foldersOpen ? <ErrorNotice error={error} onDismiss={dismissError} /> : null;
  const collapsedArchiveErrorNotice = sidebarCollapsed ? archiveErrorNotice : null;
  const collapsedMapNotices =
    sidebarCollapsed && (openNotice || collapsedArchiveErrorNotice) ? (
      <>
        {openNotice}
        {collapsedArchiveErrorNotice}
      </>
    ) : null;
  const playerNotice =
    openNotice || collapsedArchiveErrorNotice ? (
      <>
        {openNotice}
        {collapsedArchiveErrorNotice}
      </>
    ) : null;
  const playerHotkeysActive = loaded !== null && !exportModalOpen && !foldersOpen;

  return (
    <WorkspaceShell
      hasRecording={hasRecording}
      opening={opening}
      durationSec={loaded?.value.durationSec ?? null}
      dialogs={dialogs}
      onCloseLocalOverlay={
        foldersOpen ? closeFoldersDialog : exportModalOpen ? closeExportDialog : undefined
      }
      onOpen={onOpen}
      onOpenFolder={onOpenFolder}
      onHelp={onHelp}
      onExit={onExit}
      sidebarCollapsed={sidebarCollapsed}
      sidebarId={sidebarId}
      onToggleSidebar={() => setSidebarCollapsed((collapsed) => !collapsed)}
      onBackToMap={loaded ? onBackToMap : undefined}
      extraActions={{
        exportVideo: onExportVideo,
        exportTelemetry: onExportTelemetry,
        swap: () => playerControlsRef.current?.swap(),
      }}
      hotkeyHandlers={
        playerHotkeysActive
          ? {
              togglePlay: () => playerControlsRef.current?.togglePlay(),
              stepBy: (delta) => playerControlsRef.current?.stepBy(delta),
              scrubTo: (frame) => playerControlsRef.current?.scrubTo(frame),
              swap: () => playerControlsRef.current?.swap(),
              zoomStep: (delta) => playerControlsRef.current?.zoomStep(delta),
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
        <div className="archive-stage">
          <aside
            id={sidebarId}
            className={`archive-sidebar${sidebarCollapsed ? ' is-collapsed' : ''}`}
            hidden={sidebarCollapsed}
          >
            <section className="archive-clips" aria-label={t('archiveWorkspace.title')}>
              <div className="archive-clips-summary">
                <div className="archive-pane-header">
                  <div>
                    <h2 className="archive-sidebar-title">{t('archiveWorkspace.title')}</h2>
                    <div className="archive-clips-counts" role="status">
                      <span className="readout">
                        {search.trim()
                          ? t('archiveWorkspace.searchCount', { count: matchCount, total: totalCount })
                          : t('archiveWorkspace.recordingCount', { count: totalCount })}
                      </span>
                      {visibleOfflineCount > 0 ? (
                        <span className="hint">{t('archiveWorkspace.offlineCount', { count: visibleOfflineCount })}</span>
                      ) : null}
                    </div>
                  </div>
                  <button type="button" aria-haspopup="dialog" onClick={() => setFoldersOpen(true)}>
                    <Folder aria-hidden="true" />
                    {t('archiveWorkspace.folders', { count: roots.length })}
                  </button>
                </div>
                <input
                  type="search"
                  aria-label={t('archiveWorkspace.searchFilenames')}
                  placeholder={t('archiveWorkspace.searchFilenames')}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
                <div className="archive-clips-actions">
                  <button
                    type="button"
                    className="archive-filter-toggle"
                    aria-expanded={filtersOpen}
                    onClick={() => setFiltersOpen((open) => !open)}
                  >
                    <Funnel aria-hidden="true" />
                    <span>{t('archiveFilters.toggle')}</span>
                    {activeFilterCount > 0 ? (
                      <span className="archive-filter-count">{activeFilterCount}</span>
                    ) : null}
                  </button>
                  <button
                    type="button"
                    className="archive-export-trigger"
                    disabled={totalCount === 0 || scanning}
                    onClick={() =>
                      setExportTarget({
                        scope: exportFlightIds ? 'filtered' : 'all',
                        flightIds: exportFlightIds,
                      })
                    }
                  >
                    <Download aria-hidden="true" />
                    <span>{t('archiveWorkspace.exportArchive')}</span>
                  </button>
                  <select aria-label={t('archiveWorkspace.sortFlights')} value={sort}
                    onChange={(event) => setSort(event.target.value === 'newest' ? 'newest' : 'oldest')}>
                    <option value="oldest">{t('archiveWorkspace.oldestFirst')}</option>
                    <option value="newest">{t('archiveWorkspace.newestFirst')}</option>
                  </select>
                </div>
              </div>
              {filtersOpen ? (
                <ArchiveFilterRail
                  filters={filters}
                  durationLimitSec={durationLimitSec}
                  activeCount={activeFilterCount}
                  onChange={setFilters}
                  onClear={clearFilters}
                />
              ) : null}
              <div className="archive-list-scroll" ref={listRef} onKeyDown={handleClipListKeyDown}>
                {!loaded && !sidebarCollapsed ? openNotice : null}
                {!sidebarCollapsed ? archiveErrorNotice : null}
                {lastPrunedCount !== null && lastPrunedCount > 0 && !foldersOpen ? (
                  <Notice tone="info" onDismiss={dismissPruneStatus}>
                    {t('archiveWorkspace.prunedOffline', { count: lastPrunedCount })}
                  </Notice>
                ) : null}
                {dates.length === 0 ? (
                  <div className="archive-empty">
                    {roots.length === 0 ? (
                      <div className="archive-onboarding">
                        <h3 className="archive-onboarding-title">
                          {t('archiveWorkspace.emptyOnboardingTitle')}
                        </h3>
                        <p>{t('archiveWorkspace.emptyPrompt')}</p>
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
                          <p className="hint">{t('archiveWorkspace.emptyOpenPrompt')}</p>
                          <button type="button" onClick={onOpen} disabled={opening}>
                            <Film aria-hidden="true" />
                            {opening ? t('archiveWorkspace.preparing') : t('archiveWorkspace.openSingleFile')}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="hint">{search.trim()
                        ? t('archiveWorkspace.noFilenameMatches')
                        : activeFilterCount > 0
                          ? t('archiveFilters.noMatches')
                          : t('archiveWorkspace.noRecordings')}</p>
                    )}
                  </div>
                ) : (
                  <div className="archive-flights">
                    {dates.map(([day, items]) => {
                      const recordingDate = day ? dateFormat.format(new Date(day)) : t('archiveWorkspace.undated');
                      return (
                        <section key={day ?? 'undated'}>
                          <h3 className="archive-date-heading">{recordingDate}</h3>
                          <ul className="archive-flight-list">
                            {items.map(({ flight, matches }) => (
                              <ArchiveFlightCard key={flight.flightId} flight={flight} recordingDate={recordingDate}
                                onHover={setHoveredFlightId}
                                matches={matches} expanded={expandedFlights.has(flight.flightId)}
                                onToggle={() => setExpandedFlights((previous) => {
                                  const next = new Set(previous);
                                  if (!next.delete(flight.flightId)) next.add(flight.flightId);
                                  return next;
                                })}
                                opening={opening} selectedClipPath={selectedClipPath} onSelectClip={setSelectedClipPath}
                                onOpenClip={onOpenClip} onRevealClip={(path) => void revealClip(path)}
                                onExportClipVideo={onExportClipVideo}
                                onExportFlightTrack={openFlightTrackExport} />
                            ))}
                          </ul>
                        </section>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          </aside>

          <div className="explorer-main">
            {loaded ? (
              <PlayerPane
                key={loaded.id}
                session={loaded.value}
                settings={settings}
                onSettingsChange={onSettingsChange}
                initialSeekSec={loaded.initialSeekSec}
                notice={playerNotice}
                onOpenMapAppearance={openMapAppearance}
                dispatch={dispatch}
                controlsRef={playerControlsRef}
              />
            ) : (
              <section className="archive-map-pane">
                <ArchiveMap
                  flights={flights}
                  hoveredFlightId={sidebarCollapsed ? null : hoveredFlightId}
                  style={settings.style}
                  selectedClipPath={selectedClipPath}
                  onSelectClip={handleSelectClipFromMap}
                  onOpenClip={onOpenClip}
                  onExportClipVideo={onExportClipVideo}
                  onExportFlightTrack={openFlightTrackExportById}
                  onDetailViewportChange={setDetailViewportBbox}
                  initialMapView={mapView}
                  onMapViewChange={setMapView}
                  onStyleChange={(style) => onSettingsChange({ ...settings, style })}
                  pointQueryActive={pointQueryActive}
                  onTogglePointQuery={togglePointQuery}
                  pointQueryCoord={pointQueryCoord}
                  pointHits={pointHits}
                  pointQueryLoading={pointQueryLoading}
                  onPointQuery={(point, radiusM) => void queryAtPoint(point, radiusM)}
                  onClearPointQuery={clearPointQuery}
                />
                {collapsedMapNotices ? (
                  <div className="explorer-notices">{collapsedMapNotices}</div>
                ) : null}
              </section>
            )}
          </div>
          {foldersOpen ? (
            <DialogShell
              title={confirmPruneOpen
                ? t('archiveWorkspace.pruneOfflineTitle')
                : t('archiveWorkspace.watchedFolders')}
              focusKey={confirmPruneOpen ? 'prune' : 'folders'}
              blockedReason={pruning ? t('archiveWorkspace.pruningOffline') : undefined}
              closeOnBackdrop={!pruning}
              onClose={closeFoldersDialog}
            >
              {confirmPruneOpen ? (
                <>
                  {error ? <ErrorNotice error={error} onDismiss={dismissError} /> : null}
                  <Notice tone="warning">
                    {t('archiveWorkspace.pruneOfflineConfirm', { count: offlineCount })}
                  </Notice>
                  <div className="dialog-actions">
                    <button type="button" data-phase-focus disabled={pruning} onClick={() => setConfirmPruneOpen(false)}>
                      {t('archiveWorkspace.pruneOfflineCancel')}
                    </button>
                    <button type="button" className="dialog-primary" disabled={pruning || offlineCount === 0}
                      onClick={() => void pruneOffline().then((removed) => {
                        if (removed !== null) setConfirmPruneOpen(false);
                      })}>
                      {pruning ? t('archiveWorkspace.pruningOffline') : t('archiveWorkspace.pruneOfflineConfirmAction')}
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {error ? <ErrorNotice error={error} onDismiss={dismissError} /> : null}
                  {lastPrunedCount !== null && lastPrunedCount > 0 ? (
                    <Notice tone="info" onDismiss={dismissPruneStatus}>
                      {t('archiveWorkspace.prunedOffline', { count: lastPrunedCount })}
                    </Notice>
                  ) : null}
                  {roots.length === 0 ? (
                    <p className="hint">{t('archiveWorkspace.noFolders')}</p>
                  ) : (
                    <ul className="archive-folder-list">
                      {roots.map((root) => {
                        const name = leafName(root) || root;
                        const offline = offlineRoots.has(root);
                        return (
                          <li key={root} className={`archive-folder-row${offline ? ' archive-folder-row-offline' : ''}`}>
                            <div className="archive-folder-meta">
                              <div className="archive-folder-heading">
                                <span className="archive-folder-name">{name}</span>
                                {offline ? <span className="archive-badge archive-badge-offline">
                                  {t('archiveWorkspace.offlineBadge')}
                                </span> : null}
                              </div>
                              <span className="archive-folder-path hint" title={root}>{root}</span>
                            </div>
                            <button type="button" className="archive-folder-remove"
                              aria-label={t('archiveWorkspace.removeFolderLabel', { name })}
                              onClick={() => void removeFolder(root)}>
                              <Trash2 aria-hidden="true" />
                              {t('archiveWorkspace.removeFolder')}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {scanStatusText ? <p className="hint" role="status">{scanStatusText}</p> : null}
                  <div className="dialog-actions archive-folder-actions">
                    {roots.length > 0 ? (
                      <button type="button" data-phase-focus disabled={offlineCount === 0 || scanning || pruning} onClick={() => setConfirmPruneOpen(true)}>
                        <Trash2 aria-hidden="true" />
                        {t('archiveWorkspace.pruneOffline')}
                      </button>
                    ) : null}
                    {roots.length > 0 ? (
                      <button type="button" onClick={() => void (scanning ? cancelScan() : rescan())}>
                        {scanning ? <X aria-hidden="true" /> : <RefreshCw aria-hidden="true" />}
                        {scanning ? t('archiveWorkspace.cancelScan') : t('archiveWorkspace.rescan')}
                      </button>
                    ) : null}
                    <button type="button" className="dialog-primary" onClick={onOpenFolder}>
                      <FolderPlus aria-hidden="true" />
                      {t('archiveWorkspace.addFolder')}
                    </button>
                  </div>
                </>
              )}
            </DialogShell>
          ) : null}
          {exportTarget ? (
            <ArchiveExportModal
              flightIds={exportTarget.flightIds}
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
