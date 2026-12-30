'use client';

import { useEffect, useId, useMemo, useRef } from 'react';
import { X } from 'lucide-react';

import { archiveTagKey } from 'drone-path-archive/tags';
import { SHOT_TYPES } from 'drone-path-core/shot-segmentation';
import type { ShotType } from 'drone-path-core/shot-segmentation';
import type { ArchiveTagSuggestion } from '../lib/archivetagsuggestions.js';
import type { ArchiveAvailabilityFilter, ArchiveFilterState, ArchiveMediaTypeFilter } from '../lib/archivefilters.js';
import { countPopoverFilters, isDateRangeValid } from '../lib/archivefilters.js';
import { useTranslation } from '../lib/i18n.js';
import { shotLabel } from '../lib/timelinedata.js';
import { describeWatchedFolders } from '../lib/watchedpath.js';

const AVAILABILITY_OPTIONS: readonly ArchiveAvailabilityFilter[] = ['all', 'online', 'offline'];
const MEDIA_TYPE_OPTIONS: readonly ArchiveMediaTypeFilter[] = ['all', 'video', 'photo'];

export interface AtlasFilterPopoverProps {
  filters: ArchiveFilterState;
  onFiltersChange: (filters: ArchiveFilterState) => void;
  exactTags: readonly string[];
  tagSuggestions: readonly ArchiveTagSuggestion[];
  onToggleTag: (tag: string) => void;
  roots: readonly string[];
  anchorRef: React.RefObject<HTMLButtonElement | null>;
  onReset: () => void;
  onClose: () => void;
}

export function AtlasFilterPopover({
  filters,
  onFiltersChange,
  exactTags,
  tagSuggestions,
  onToggleTag,
  roots,
  anchorRef,
  onReset,
  onClose,
}: AtlasFilterPopoverProps) {
  const t = useTranslation();
  const panelRef = useRef<HTMLDivElement>(null);
  const fromDateId = useId();
  const toDateId = useId();
  const shotTypeId = useId();
  const folderId = useId();
  const locationId = useId();
  const gpsId = useId();

  const dateRangeInvalid = !isDateRangeValid(filters.fromDate, filters.toDate);
  const folderEntries = useMemo(() => describeWatchedFolders(roots), [roots]);
  const activeCount = countPopoverFilters(filters) + exactTags.length;

  useEffect(() => {
    const onMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (panelRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      onClose();
      anchorRef.current?.focus();
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [anchorRef, onClose]);

  const setField = <K extends keyof ArchiveFilterState>(key: K, value: ArchiveFilterState[K]) => {
    onFiltersChange({ ...filters, [key]: value });
  };

  return (
    <div
      ref={panelRef}
      className="popover-surface atlas-filter-popover"
      role="dialog"
      aria-label={t('atlasToolbar.filterPopoverLabel')}
    >
      <div className="atlas-filter-popover-header">
        <span className="atlas-filter-popover-title">{t('archiveFilters.toggle')}</span>
        <button
          type="button"
          className="atlas-filter-popover-close"
          aria-label={t('notice.dismiss')}
          onClick={onClose}
        >
          <X size={14} aria-hidden="true" />
        </button>
      </div>

      <div className="atlas-filter-popover-body">
        <div className="atlas-filter-group">
          <span className="atlas-filter-label">{t('atlasToolbar.availabilityLabel')}</span>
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
                  onClick={() => setField('availability', opt)}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="atlas-filter-group">
          <span className="atlas-filter-label">{t('atlasToolbar.mediaTypeLabel')}</span>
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
                  onClick={() => setField('mediaType', opt)}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="atlas-filter-group">
          <span className="atlas-filter-label">{t('archiveFilters.dateRange')}</span>
          <div className="atlas-filter-date-row">
            <label className="atlas-filter-field" htmlFor={fromDateId}>
              <span className="sr-only">{t('archiveFilters.fromDate')}</span>
              <input
                id={fromDateId}
                type="date"
                aria-label={t('archiveFilters.fromDate')}
                aria-invalid={dateRangeInvalid}
                value={filters.fromDate}
                onChange={(e) => setField('fromDate', e.currentTarget.value)}
              />
            </label>
            <span className="atlas-filter-range-sep" aria-hidden="true">–</span>
            <label className="atlas-filter-field" htmlFor={toDateId}>
              <span className="sr-only">{t('archiveFilters.toDate')}</span>
              <input
                id={toDateId}
                type="date"
                aria-label={t('archiveFilters.toDate')}
                aria-invalid={dateRangeInvalid}
                value={filters.toDate}
                onChange={(e) => setField('toDate', e.currentTarget.value)}
              />
            </label>
          </div>
          {dateRangeInvalid ? (
            <p className="archive-filter-error" role="alert">
              {t('archiveFilters.dateOrderRule')}
            </p>
          ) : null}
        </div>

        <label className="atlas-filter-group" htmlFor={shotTypeId}>
          <span className="atlas-filter-label">{t('atlasToolbar.filterShotType')}</span>
          <select
            id={shotTypeId}
            value={filters.shotType}
            onChange={(e) => setField('shotType', e.currentTarget.value as ShotType | '')}
          >
            <option value="">{t('archivePointTray.anyMotion')}</option>
            {SHOT_TYPES.map((type) => (
              <option key={type} value={type}>
                {shotLabel(type, t)}
              </option>
            ))}
          </select>
        </label>

        {folderEntries.length > 0 ? (
          <label className="atlas-filter-group" htmlFor={folderId}>
            <span className="atlas-filter-label">{t('atlasToolbar.filterFolder')}</span>
            <select
              id={folderId}
              value={filters.folderRoot}
              onChange={(e) => setField('folderRoot', e.currentTarget.value)}
            >
              <option value="">{t('atlasToolbar.allFolders')}</option>
              {folderEntries.map((entry) => (
                <option key={entry.root} value={entry.root}>
                  {entry.shortPath}
                </option>
              ))}
            </select>
          </label>
        ) : null}

        <label className="atlas-filter-group" htmlFor={gpsId}>
          <span className="atlas-filter-label">{t('archiveFilters.gps')}</span>
          <select
            id={gpsId}
            value={filters.gps}
            onChange={(e) => setField('gps', e.currentTarget.value as ArchiveFilterState['gps'])}
          >
            <option value="any">{t('archiveFilters.gpsAny')}</option>
            <option value="yes">{t('archiveFilters.gpsYes')}</option>
            <option value="no">{t('archiveFilters.gpsNo')}</option>
          </select>
        </label>

        <label className="atlas-filter-group" htmlFor={locationId}>
          <span className="atlas-filter-label">{t('archiveFilters.location')}</span>
          <input
            id={locationId}
            type="text"
            placeholder={t('archiveFilters.locationPlaceholder')}
            value={filters.location}
            onChange={(e) => setField('location', e.currentTarget.value)}
          />
        </label>

        {tagSuggestions.length > 0 ? (
          <div className="atlas-filter-group">
            <span className="atlas-filter-label">{t('archiveTags.tags')}</span>
            <div className="atlas-filter-tag-chips">
              {tagSuggestions.map(({ tag }) => {
                const active = exactTags.some((item) => archiveTagKey(item) === archiveTagKey(tag));
                return (
                  <button
                    key={archiveTagKey(tag)}
                    type="button"
                    className={`atlas-tag-pill${active ? ' is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => onToggleTag(tag)}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      <div className="atlas-filter-popover-footer">
        <button
          type="button"
          className="atlas-filter-reset"
          disabled={activeCount === 0}
          onClick={onReset}
        >
          {t('archiveFilters.clearAll')}
        </button>
        <button type="button" className="primary atlas-filter-done" onClick={onClose}>
          {t('atlasToolbar.filterDone')}
        </button>
      </div>
    </div>
  );
}
