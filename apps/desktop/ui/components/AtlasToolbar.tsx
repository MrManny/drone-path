'use client';

import { useMemo, useRef } from 'react';
import { ChevronDown, Search, SlidersHorizontal, Tag, X } from 'lucide-react';

import type { ArchiveWorkspaceState } from '../hooks/useArchiveWorkspace.js';
import { activeFilterChips, clearFilterChip } from '../lib/archivefilters.js';
import type { ArchiveFilterChip } from '../lib/archivefilters.js';
import type { ArchiveSort } from '../lib/archivesidebar.js';
import type { Translate } from '../../shared/desktop-i18n/loader.js';
import { useTranslation } from '../lib/i18n.js';
import { shotLabel } from '../lib/timelinedata.js';
import { describeWatchedFolders } from '../lib/watchedpath.js';
import { ArchiveTagCombobox } from './ArchiveTagCombobox.js';
import { AtlasFilterPopover } from './AtlasFilterPopover.js';

interface AtlasToolbarProps {
  archive: ArchiveWorkspaceState;
  sort: ArchiveSort;
  onSortChange: (sort: ArchiveSort) => void;
  shownCount: number;
  isFiltered: boolean;
  onToggleTag: (tag: string) => void;
  onResetFilters: () => void;
}

function chipLabel(chip: ArchiveFilterChip, t: Translate, folderNames: ReadonlyMap<string, string>): string {
  switch (chip.kind) {
    case 'date':
      if (chip.fromDate && chip.toDate) return t('archiveFilters.chipDateRange', { from: chip.fromDate, to: chip.toDate });
      return chip.fromDate
        ? t('archiveFilters.chipDateFrom', { date: chip.fromDate })
        : t('archiveFilters.chipDateTo', { date: chip.toDate });
    case 'duration':
      return t('archiveFilters.chipDuration');
    case 'gps':
      return t('archiveFilters.chipGps', {
        value: chip.value === 'yes' ? t('archiveFilters.gpsYes') : t('archiveFilters.gpsNo'),
      });
    case 'location':
      return chip.value;
    case 'folder':
      return folderNames.get(chip.root) ?? chip.root;
    case 'shotType':
      return shotLabel(chip.value, t);
    case 'availability':
      return chip.value === 'online' ? t('atlasToolbar.availabilityOnline') : t('atlasToolbar.availabilityOffline');
    case 'mediaType':
      return chip.value === 'video' ? t('atlasToolbar.mediaTypeVideo') : t('atlasToolbar.mediaTypePhoto');
  }
}

export function AtlasToolbar({
  archive,
  sort,
  onSortChange,
  shownCount,
  isFiltered,
  onToggleTag,
  onResetFilters,
}: AtlasToolbarProps) {
  const t = useTranslation();
  const {
    roots,
    totalLibraryFlights,
    filtersOpen,
    search,
    exactTags,
    tagSuggestions,
    filters,
    setFiltersOpen,
    setSearch,
    addExactTag,
    removeExactTag,
    setFilters,
  } = archive;
  const filterToggleRef = useRef<HTMLButtonElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const chips = activeFilterChips(filters);
  const filterCount = chips.length + exactTags.length;
  const folderNames = useMemo(
    () => new Map(describeWatchedFolders(roots).map(({ root, shortPath }) => [root, shortPath])),
    [roots],
  );
  const filterToggleLabel =
    filterCount > 0 ? t('archiveFilters.toggleCount', { count: filterCount }) : t('archiveFilters.toggle');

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
        <div className="atlas-filter-anchor">
          <button
            ref={filterToggleRef}
            type="button"
            className={`atlas-filter-btn${filtersOpen || filterCount > 0 ? ' is-active' : ''}`}
            aria-haspopup="dialog"
            aria-expanded={filtersOpen}
            aria-label={filterToggleLabel}
            title={filterToggleLabel}
            onClick={() => setFiltersOpen((open) => !open)}
          >
            <SlidersHorizontal size={15} aria-hidden="true" />
            {filterCount > 0 ? (
              <span className="atlas-filter-badge" aria-hidden="true">
                {filterCount}
              </span>
            ) : null}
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
      </div>

      {filterCount > 0 ? (
        <div className="atlas-filter-chips">
          {chips.map((chip) => {
            const label = chipLabel(chip, t, folderNames);
            const removeLabel = t('archiveFilters.removeChip', { filter: label });
            return (
              <button
                key={chip.kind}
                type="button"
                className="archive-tag-chip archive-tag-chip-active"
                aria-label={removeLabel}
                title={removeLabel}
                onClick={() => setFilters(clearFilterChip(filters, chip.kind))}
              >
                <span>{label}</span>
                <X size={11} aria-hidden="true" />
              </button>
            );
          })}
          {exactTags.map((tag) => (
            <button
              key={`tag:${tag}`}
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
          <button type="button" className="atlas-link-btn atlas-filter-chips-clear" onClick={onResetFilters}>
            {t('archiveFilters.clearAll')}
          </button>
        </div>
      ) : null}

      <div className="atlas-toolbar-count-row">
        <span className="atlas-result-count" role="status">
          {filters.inMapView
            ? t('atlasToolbar.inView', { count: shownCount })
            : isFiltered
              ? t('atlasToolbar.showingOf', { shown: shownCount, total: totalLibraryFlights })
              : t('shell.flightCount', { count: shownCount })}
        </span>
        <span className="atlas-result-sep" aria-hidden="true">
          ·
        </span>
        <button
          type="button"
          className="atlas-link-btn"
          title={filters.inMapView ? t('atlasToolbar.showAllHint') : t('atlasToolbar.mapOnlyHint')}
          onClick={() => setFilters({ ...filters, inMapView: !filters.inMapView })}
        >
          {filters.inMapView ? t('atlasToolbar.showAll') : t('atlasToolbar.mapOnly')}
        </button>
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
      </div>
    </div>
  );
}
