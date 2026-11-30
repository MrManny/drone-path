'use client';

import { useId } from 'react';

import type { ArchiveFilterState } from '../hooks/useArchiveWorkspace.js';
import { formatTime } from '../lib/frametime.js';
import { useTranslation } from '../lib/i18n.js';

export interface ArchiveFilterRailProps {
  filters: ArchiveFilterState;
  durationLimitSec: number;
  activeCount: number;
  onChange: (next: ArchiveFilterState) => void;
  onClear: () => void;
}

export function ArchiveFilterRail({
  filters,
  durationLimitSec,
  activeCount,
  onChange,
  onClear,
}: ArchiveFilterRailProps) {
  const t = useTranslation();
  const gpsId = useId();
  const { minDurationSec, maxDurationSec } = filters;
  const durationLimit = Math.max(durationLimitSec, minDurationSec, maxDurationSec ?? 0);
  const maxDuration = maxDurationSec ?? durationLimit;
  const start = durationLimit === 0 ? 0 : (minDurationSec / durationLimit) * 100;
  const end = durationLimit === 0 ? 100 : (maxDuration / durationLimit) * 100;

  return (
    <div className="archive-filter-rail" role="region" aria-label={t('archiveFilters.heading')}>
      <fieldset className="archive-filter-duration">
        <legend className="archive-filter-label">{t('archiveFilters.duration')}</legend>
        <div className="archive-filter-readouts" aria-hidden="true">
          <span>{formatTime(minDurationSec)}</span>
          <span>{formatTime(maxDuration)}</span>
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
      <div className="archive-filter-footer">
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
        <button type="button" className="archive-filter-clear" disabled={activeCount === 0} onClick={onClear}>
          {t('archiveFilters.clear')}
        </button>
      </div>
    </div>
  );
}
