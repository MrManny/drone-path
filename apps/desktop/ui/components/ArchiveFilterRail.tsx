'use client';

import { useEffect, useId, useRef } from 'react';

import { X } from 'lucide-react';
import type { ArchiveFilterState } from '../lib/archivefilters.js';
import { isDateRangeValid } from '../lib/archivefilters.js';
import { formatTime } from '../lib/frametime.js';
import { useTranslation } from '../lib/i18n.js';

export interface ArchiveFilterRailProps {
  filters: ArchiveFilterState;
  durationLimitSec: number;
  activeCount: number;
  hasSearch?: boolean;
  onDismiss?: () => void;
  resultCount?: number;
  onChange: (next: ArchiveFilterState) => void;
  onClear: () => void;
}

export function ArchiveFilterChips({
  filters, onChange, onClear,
}: Pick<ArchiveFilterRailProps, 'filters' | 'onChange' | 'onClear'>) {
  const t = useTranslation();
  const chips: [string, Partial<ArchiveFilterState>][] = [];
  if (filters.minDurationSec || filters.maxDurationSec !== null) {
    const max = filters.maxDurationSec === null ? '∞' : formatTime(filters.maxDurationSec);
    chips.push([`${formatTime(filters.minDurationSec)}–${max}`, { minDurationSec: 0, maxDurationSec: null }]);
  }
  if (filters.gps !== 'any') {
    chips.push([filters.gps === 'yes' ? t('archiveWorkspace.gpsTrack') : t('archiveWorkspace.noTelemetryBadge'), { gps: 'any' }]);
  }
  if (filters.fromDate || filters.toDate) {
    chips.push([[filters.fromDate, filters.toDate].join(' – '), { fromDate: '', toDate: '' }]);
  }
  if (filters.location.trim()) chips.push([filters.location, { location: '' }]);
  if (filters.inMapView) chips.push([t('archiveFilters.inMapView'), { inMapView: false }]);
  return (
    <div className="archive-filter-chips">
      {chips.map(([label, reset]) => (
        <button key={Object.keys(reset)[0]} type="button" className="archive-tag-chip archive-tag-chip-active"
          title={label} aria-label={t('archiveFilters.remove', { label })}
          onClick={() => onChange({ ...filters, ...reset })}>
          <span>{label}</span><X aria-hidden="true" />
        </button>
      ))}
      <button type="button" className="archive-filter-clear" onClick={onClear}>{t('archiveFilters.clearAll')}</button>
    </div>
  );
}

export function ArchiveFilterRail({
  filters,
  durationLimitSec,
  activeCount,
  hasSearch = false,
  onDismiss,
  resultCount,
  onChange,
  onClear,
}: ArchiveFilterRailProps) {
  const t = useTranslation();
  const railRef = useRef<HTMLDivElement>(null);
  const floating = Boolean(onDismiss);
  useEffect(() => {
    if (floating) railRef.current?.focus();
  }, [floating]);
  const gpsId = useId();
  const fromDateId = useId();
  const toDateId = useId();
  const locationId = useId();
  const { minDurationSec, maxDurationSec } = filters;
  const durationLimit = Math.max(durationLimitSec, minDurationSec, maxDurationSec ?? 0);
  const maxDuration = maxDurationSec ?? durationLimit;
  const start = durationLimit === 0 ? 0 : (minDurationSec / durationLimit) * 100;
  const end = durationLimit === 0 ? 100 : (maxDuration / durationLimit) * 100;
  const dateRangeOk = isDateRangeValid(filters.fromDate, filters.toDate);
  const canClear = activeCount > 0 || hasSearch;

  return (
    <div className="archive-filter-rail" role="region" aria-label={t('archiveFilters.heading')}
      ref={railRef} tabIndex={floating ? -1 : undefined}>
      {onDismiss ? (
        <div className="archive-filter-footer">
          <strong>{t('archiveFilters.heading')}</strong>
          <button type="button" onClick={onDismiss}>{t('dialogClose.close')}</button>
        </div>
      ) : null}
      <fieldset className="archive-filter-duration" aria-label={t('archiveFilters.duration')}>
        <div className="archive-filter-duration-head">
          <span className="archive-filter-label">{t('archiveFilters.duration')}</span>
          <div className="archive-filter-readouts" aria-hidden="true">
            <span>{formatTime(minDurationSec)}</span>
            <span className="archive-filter-readout-sep">–</span>
            <span>{formatTime(maxDuration)}</span>
          </div>
        </div>
        <div className="archive-filter-range" data-overlap={minDurationSec === maxDuration}>
          <div className="archive-filter-range-track" aria-hidden="true">
            <div className="archive-filter-range-fill" style={{ left: `${start}%`, right: `${100 - end}%` }} />
          </div>
          <input
            type="range"
            data-native-range-keys
            aria-label={t('archiveFilters.minDuration')}
            aria-valuemax={maxDuration}
            aria-valuetext={formatTime(minDurationSec)}
            min={0}
            max={durationLimit}
            value={minDurationSec}
            disabled={durationLimit === 0}
            onChange={(event) => onChange({
              ...filters,
              minDurationSec: Math.min(maxDuration, event.currentTarget.valueAsNumber),
            })}
          />
          <input
            type="range"
            data-native-range-keys
            aria-label={t('archiveFilters.maxDuration')}
            aria-valuemin={minDurationSec}
            aria-valuetext={formatTime(maxDuration)}
            min={0}
            max={durationLimit}
            value={maxDuration}
            disabled={durationLimit === 0}
            onChange={(event) => {
              const next = Math.max(minDurationSec, event.currentTarget.valueAsNumber);
              onChange({ ...filters, maxDurationSec: next === durationLimit ? null : next });
            }}
          />
        </div>
      </fieldset>
      <fieldset className="archive-filter-dates">
        <legend className="archive-filter-label">{t('archiveFilters.dateRange')}</legend>
        <div className="archive-filter-date-row">
          <label className="archive-filter-field" htmlFor={fromDateId}>
            <span className="archive-filter-sublabel">{t('archiveFilters.fromDate')}</span>
            <input
              id={fromDateId}
              type="date"
              value={filters.fromDate}
              max={filters.toDate || undefined}
              aria-invalid={!dateRangeOk}
              onChange={(event) => onChange({ ...filters, fromDate: event.currentTarget.value })}
            />
          </label>
          <label className="archive-filter-field" htmlFor={toDateId}>
            <span className="archive-filter-sublabel">{t('archiveFilters.toDate')}</span>
            <input
              id={toDateId}
              type="date"
              value={filters.toDate}
              min={filters.fromDate || undefined}
              aria-invalid={!dateRangeOk}
              onChange={(event) => onChange({ ...filters, toDate: event.currentTarget.value })}
            />
          </label>
        </div>
        {!dateRangeOk ? (
          <span className="field-message" role="alert">
            {t('field.mustBe', { rule: t('archiveFilters.dateOrderRule') })}
          </span>
        ) : null}
      </fieldset>
      <div className="archive-filter-row-2col">
        <label className="archive-filter-field" htmlFor={locationId}>
          <span className="archive-filter-label">{t('archiveFilters.location')}</span>
          <input
            id={locationId}
            type="search"
            placeholder={t('archiveFilters.locationPlaceholder')}
            value={filters.location}
            onChange={(event) => onChange({ ...filters, location: event.currentTarget.value })}
          />
        </label>
        <label className="archive-filter-field" htmlFor={gpsId}>
          <span className="archive-filter-label">{t('archiveFilters.gps')}</span>
          <select id={gpsId} value={filters.gps} onChange={(event) => {
            const gps = event.currentTarget.value;
            if (gps === 'any' || gps === 'yes' || gps === 'no') onChange({ ...filters, gps });
          }}>
            <option value="any">{t('archiveFilters.gpsAny')}</option>
            <option value="yes">{t('archiveFilters.gpsYes')}</option>
            <option value="no">{t('archiveFilters.gpsNo')}</option>
          </select>
        </label>
      </div>
      <div className="archive-filter-footer">
        <label className="archive-filter-toggle-row">
          <input
            type="checkbox"
            className="toggle"
            checked={filters.inMapView}
            onChange={(event) => onChange({ ...filters, inMapView: event.currentTarget.checked })}
          />
          <span>{t('archiveFilters.inMapView')}</span>
        </label>
        <button type="button" className="archive-filter-clear" disabled={!canClear} onClick={onClear}>
          {t('archiveFilters.clearAll')}
        </button>
      </div>
      {onDismiss ? (
        <div className="archive-filter-footer">
          <span role="status">{t('archiveWorkspace.recordingCount', { count: resultCount ?? 0 })}</span>
          <button type="button" className="primary" onClick={onDismiss}>{t('archiveFilters.showResults')}</button>
        </div>
      ) : null}
    </div>
  );
}
