'use client';

import { useRef } from 'react';
import { ChevronDown, Download, Funnel, Map as MapIcon, Search, Tag, X } from 'lucide-react';

import type { ArchiveWorkspaceState } from '../hooks/useArchiveWorkspace.js';
import { countPopoverFilters } from '../lib/archivefilters.js';
import type { ArchiveAvailabilityFilter, ArchiveMediaTypeFilter } from '../lib/archivefilters.js';
import type { ArchiveSort } from '../lib/archivesidebar.js';
import { useTranslation } from '../lib/i18n.js';
import type { ShareScopeKind } from '../lib/sharetracks.js';
import { ArchiveTagCombobox } from './ArchiveTagCombobox.js';
import { AtlasFilterPopover } from './AtlasFilterPopover.js';

const AVAILABILITY_OPTIONS: readonly ArchiveAvailabilityFilter[] = ['all', 'online', 'offline'];
const MEDIA_TYPE_OPTIONS: readonly ArchiveMediaTypeFilter[] = ['all', 'video', 'photo'];

interface AtlasToolbarProps {
  archive: ArchiveWorkspaceState;
  sort: ArchiveSort;
  onSortChange: (sort: ArchiveSort) => void;
  shownCount: number;
  isFiltered: boolean;
  onToggleTag: (tag: string) => void;
  onResetFilters: () => void;
  onExport: (scope: ShareScopeKind) => void;
}

export function AtlasToolbar({
  archive,
  sort,
  onSortChange,
  shownCount,
  isFiltered,
  onToggleTag,
  onResetFilters,
  onExport,
}: AtlasToolbarProps) {
  const t = useTranslation();
  const {
    roots,
    totalLibraryFlights,
    totalCount,
    scanning,
    filtersOpen,
    search,
    exactTags,
    tagSuggestions,
    filters,
    exportFlightIds,
    exportClipPaths,
    setFiltersOpen,
    setSearch,
    addExactTag,
    removeExactTag,
    setFilters,
  } = archive;
  const filterToggleRef = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const popoverFilterCount = countPopoverFilters(filters) + exactTags.length;

  const exportFiltered = exportClipPaths !== undefined || exportFlightIds !== undefined;
  const exportLabel = exportFiltered ? t('archiveWorkspace.exportFiltered') : t('archiveWorkspace.exportArchive');
  const exportBlocker = scanning
    ? t('archiveWorkspace.exportWaitForScan')
    : (exportClipPaths ?? exportFlightIds)?.length === 0
      ? t('archiveWorkspace.exportNoMatches')
      : totalCount === 0
        ? t('archiveWorkspace.exportNoRecordings')
        : undefined;

  return (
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
            onChange={(event) => onSortChange(event.target.value as ArchiveSort)}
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
            {popoverFilterCount > 0 ? <span className="atlas-filter-badge">{popoverFilterCount}</span> : null}
          </button>
          {filtersOpen ? (
            <AtlasFilterPopover
              filters={filters}
              onFiltersChange={setFilters}
              exactTags={exactTags}
              tagSuggestions={tagSuggestions}
              onToggleTag={onToggleTag}
              roots={roots}
              anchorRef={filterToggleRef}
              onReset={onResetFilters}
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
            onExport(exportFiltered ? 'atlas' : 'all');
          }}
        >
          <Download size={14} aria-hidden="true" />
        </button>
      </div>

      <div className="atlas-toolbar-controls-row">
        <div className="atlas-availability-pills" role="group" aria-label={t('atlasToolbar.availabilityLabel')}>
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

        <div className="atlas-availability-pills" role="group" aria-label={t('atlasToolbar.mediaTypeLabel')}>
          {MEDIA_TYPE_OPTIONS.map((opt) => {
            const active = filters.mediaType === opt;
            const label =
              opt === 'all'
                ? t('atlasToolbar.mediaTypeAll')
                : opt === 'video'
                  ? t('atlasToolbar.mediaTypeVideo')
                  : t('atlasToolbar.mediaTypePhoto');
            return (
              <button
                key={opt}
                type="button"
                className={`atlas-availability-pill${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => setFilters({ ...filters, mediaType: opt })}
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
            ? t('atlasToolbar.showingOf', { shown: shownCount, total: totalLibraryFlights })
            : t('shell.flightCount', { count: shownCount })}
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
  );
}
