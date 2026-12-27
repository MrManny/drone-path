'use client';

import { useCallback, useId, useRef } from 'react';
import type { Dispatch, KeyboardEvent, ReactNode, RefObject, SetStateAction } from 'react';

import type { ArchivePointShotMatch, ArchiveShotsAtPointSort } from '../../shared/ipc.js';
import type { ArchiveWorkspaceState } from '../hooks/useArchiveWorkspace.js';
import type { OpenClipHandler } from '../hooks/useWorkspaceMode.js';
import { clipOfPath, ownClipPath } from '../lib/archiveclips.js';
import type { ArchiveSort, archiveSidebar } from '../lib/archivesidebar.js';
import { useTranslation } from '../lib/i18n.js';
import type { ShareScopeKind } from '../lib/sharetracks.js';
import { ArchiveEmptyState } from './ArchiveEmptyState.js';
import { ArchiveFlightCard } from './ArchiveFlightCard.js';
import { ArchiveTagEditor } from './ArchiveTagEditor.js';
import { AtlasLandmarkPanel } from './AtlasLandmarkPanel.js';
import { AtlasToolbar } from './AtlasToolbar.js';
import { Notice } from './Notice.js';

export type AtlasRailTab = 'flights' | 'landmark';

type AtlasSidebarItem = ReturnType<typeof archiveSidebar>['items'][number];

interface AtlasSidebarProps {
  archive: ArchiveWorkspaceState;
  items: readonly AtlasSidebarItem[];
  railTab: AtlasRailTab;
  onRailTabChange: (tab: AtlasRailTab) => void;
  sort: ArchiveSort;
  onSortChange: (sort: ArchiveSort) => void;
  isFiltered: boolean;
  hasSearch: boolean;
  opening: boolean;
  foldersOpen: boolean;
  openNotice: ReactNode;
  archiveErrorNotice: ReactNode;
  dateFormat: Intl.DateTimeFormat;
  listRef: RefObject<HTMLDivElement | null>;
  expandedFlights: ReadonlySet<string>;
  onToggleFlight: (flightId: string) => void;
  onHoverFlight: (flightId: string | null) => void;
  tagEditorPath: string | null;
  onTagEditorPathChange: Dispatch<SetStateAction<string | null>>;
  renamingFlightId: string | null;
  onRenamingFlightIdChange: (flightId: string | null) => void;
  onOpenClip: OpenClipHandler;
  onOpen: () => void;
  onOpenFolder: () => void;
  onExport: (scope: ShareScopeKind) => void;
  onHoverShot: (shot: ArchivePointShotMatch | null) => void;
  onClearPin: () => void;
}

export function AtlasSidebar({
  archive,
  items,
  railTab,
  onRailTabChange,
  sort,
  onSortChange,
  isFiltered,
  hasSearch,
  opening,
  foldersOpen,
  openNotice,
  archiveErrorNotice,
  dateFormat,
  listRef,
  expandedFlights,
  onToggleFlight,
  onHoverFlight,
  tagEditorPath,
  onTagEditorPathChange,
  renamingFlightId,
  onRenamingFlightIdChange,
  onOpenClip,
  onOpen,
  onOpenFolder,
  onExport,
  onHoverShot,
  onClearPin,
}: AtlasSidebarProps) {
  const t = useTranslation();
  const {
    roots,
    totalLibraryFlights,
    flights,
    scanning,
    lastPrunedCount,
    selectedClipPath,
    pointHits,
    pointShots,
    pointQueryCoord,
    pointQueryLoading,
    pointShotsLoading,
    pointShotFilters,
    nearbyClipsOpen,
    exactTags,
    tagSuggestions,
    setSelectedClipPath,
    loadNearbyClips,
    setNearbyClipsOpen,
    setPointShotFilters,
    setSearch,
    addExactTag,
    removeExactTag,
    editTag,
    renameFlight,
    clearFilters,
    rescan,
    revealClip,
    dismissPruneStatus,
  } = archive;
  const hasFolders = roots.length > 0;

  const flightsTabRef = useRef<HTMLButtonElement>(null);
  const landmarkTabRef = useRef<HTMLButtonElement>(null);
  const sidebarId = useId();
  const flightsTabId = useId();
  const landmarkTabId = useId();
  const flightsPanelId = useId();
  const landmarkPanelId = useId();

  const tagEditorClip = clipOfPath(flights, tagEditorPath);

  const editor = tagEditorClip ? (
    <ArchiveTagEditor
      key={tagEditorClip.path}
      clip={tagEditorClip}
      suggestions={tagSuggestions}
      onEdit={editTag}
      onClose={() => {
        onTagEditorPathChange(null);
        const row = Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>('[data-archive-clip]') ?? []).find(
          ({ dataset }) => dataset.archiveClip === tagEditorClip.path,
        );
        if (row?.disabled) row.closest<HTMLElement>('[tabindex="0"]')?.focus();
        else row?.focus();
      }}
    />
  ) : null;

  const pruneNotice =
    lastPrunedCount !== null && lastPrunedCount > 0 && !foldersOpen ? (
      <Notice tone="info" onDismiss={dismissPruneStatus}>
        {t('archiveWorkspace.prunedOffline', { count: lastPrunedCount })}
      </Notice>
    ) : null;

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

  const cancelRename = useCallback(() => onRenamingFlightIdChange(null), [onRenamingFlightIdChange]);

  const revealClipPath = useCallback((path: string) => void revealClip(path), [revealClip]);

  const toggleClipTagEditor = useCallback(
    (path: string) => {
      setSelectedClipPath(path);
      onTagEditorPathChange((previous) => (previous === path ? null : path));
    },
    [onTagEditorPathChange, setSelectedClipPath],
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

  const resetAllFilters = useCallback(() => {
    clearFilters();
    setSearch('');
    for (const tag of exactTags) {
      removeExactTag(tag);
    }
  }, [clearFilters, exactTags, removeExactTag, setSearch]);

  const handleLandmarkSortChange = useCallback(
    (sortBy: ArchiveShotsAtPointSort) => {
      setPointShotFilters({ ...pointShotFilters, sortBy });
    },
    [pointShotFilters, setPointShotFilters],
  );

  const handleRailTabKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const next = railTab === 'flights' ? 'landmark' : 'flights';
      onRailTabChange(next);
      (next === 'flights' ? flightsTabRef : landmarkTabRef).current?.focus();
    },
    [onRailTabChange, railTab],
  );

  return (
    <aside id={sidebarId} className="archive-sidebar">
      <section className="archive-clips" aria-label={t('archiveWorkspace.title')}>
        {hasFolders ? (
          <div className="atlas-rail-tabs" role="tablist" aria-label={t('atlasLandmark.railTabsLabel')}>
            <button
              ref={flightsTabRef}
              id={flightsTabId}
              type="button"
              role="tab"
              className={`atlas-rail-tab${railTab === 'flights' ? ' is-active' : ''}`}
              aria-selected={railTab === 'flights'}
              aria-controls={flightsPanelId}
              tabIndex={railTab === 'flights' ? 0 : -1}
              onClick={() => onRailTabChange('flights')}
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
              onClick={() => onRailTabChange('landmark')}
              onKeyDown={handleRailTabKeyDown}
            >
              {pointQueryCoord !== null && pointShots !== null
                ? t('atlasLandmark.landmarkTabCount', { count: pointShots.length })
                : t('atlasLandmark.landmarkTab')}
            </button>
          </div>
        ) : null}

        {hasFolders && railTab === 'landmark' ? (
          <div id={landmarkPanelId} role="tabpanel" aria-labelledby={landmarkTabId} className="atlas-rail-tabpanel">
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
              onClearPin={onClearPin}
              onShowNearbyClips={() => void loadNearbyClips()}
              onHideNearbyClips={() => setNearbyClipsOpen(false)}
              onHoverShot={onHoverShot}
              onOpenClip={onOpenClip}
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
              <AtlasToolbar
                archive={archive}
                sort={sort}
                onSortChange={onSortChange}
                shownCount={items.length}
                isFiltered={isFiltered}
                onToggleTag={toggleExactTag}
                onResetFilters={resetAllFilters}
                onExport={onExport}
              />
            ) : null}

            <div className="archive-list-scroll" ref={listRef} onKeyDown={handleClipListKeyDown}>
              {openNotice}
              {archiveErrorNotice}
              {pruneNotice}
              {editor}

              {items.length === 0 ? (
                <ArchiveEmptyState
                  hasFolders={hasFolders}
                  isFiltered={isFiltered}
                  hasSearch={hasSearch}
                  hasTagHints={exactTags.length > 0 || tagSuggestions.length > 0}
                  scanning={scanning}
                  opening={opening}
                  onOpen={onOpen}
                  onOpenFolder={onOpenFolder}
                  onRescan={() => void rescan()}
                  onResetFilters={resetAllFilters}
                />
              ) : (
                <ul className="archive-flight-list">
                  {items.map(({ flight, matches, day }) => {
                    const recordingDate = day ? dateFormat.format(new Date(day)) : t('archiveWorkspace.undated');
                    return (
                      <ArchiveFlightCard
                        key={flight.flightId}
                        flight={flight}
                        recordingDate={recordingDate}
                        showDate
                        onHover={onHoverFlight}
                        matches={matches}
                        expanded={expandedFlights.has(flight.flightId)}
                        onToggle={onToggleFlight}
                        opening={opening}
                        selectedClipPath={ownClipPath(flight, selectedClipPath)}
                        onSelectClip={setSelectedClipPath}
                        onOpenClip={onOpenClip}
                        onRevealClip={revealClipPath}
                        onEditTags={toggleClipTagEditor}
                        tagEditorPath={ownClipPath(flight, tagEditorPath)}
                        editor={null}
                        exactTags={exactTags}
                        onFilterTag={toggleExactTag}
                        renaming={renamingFlightId === flight.flightId}
                        onStartRename={onRenamingFlightIdChange}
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
  );
}
