'use client';

import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Film, MapPin, Navigation, Video, X } from 'lucide-react';

import type { LatLon } from 'drone-path-core/geo';
import type { GroundFootprint } from 'drone-path-core/ground-footprint';
import { SHOT_TYPES } from 'drone-path-core/shot-segmentation';
import type { ShotType } from 'drone-path-core/shot-segmentation';
import { archivePosterUrlFor } from '../../shared/appurls.js';
import { leafName } from '../../shared/errors.js';
import type {
  ArchiveNearHit,
  ArchivePointShotMatch,
  ArchiveShotsAtPointSort,
} from '../../shared/ipc.js';
import { fixed, formatNumber } from '../../shared/desktop-i18n/loader.js';
import type { Translate } from '../../shared/desktop-i18n/loader.js';
import { useLatestRef } from '../hooks/useLatestRef.js';
import type { TimelineInitialRange } from '../hooks/useTimelineViewport.js';
import { formatArchiveDistance } from '../lib/archivedistance.js';
import { formatTime } from '../lib/frametime.js';
import { useLocale, useTranslation } from '../lib/i18n.js';
import {
  countActivePointShotFilters,
  DEFAULT_POINT_SHOT_FILTERS,
} from '../lib/pointshots.js';
import type { PointShotFilterState, PointTrayTab, PreviewTrackSection } from '../lib/pointshots.js';
import { shotLabel } from '../lib/timelinedata.js';
import { InlineStatus } from './InlineStatus.js';

export interface ArchivePointPopoverProps {
  coord: LatLon;
  hits: readonly ArchiveNearHit[] | null;
  loading: boolean;
  shots?: readonly ArchivePointShotMatch[] | null;
  shotsLoading?: boolean;
  activeTab?: PointTrayTab;
  onTabChange?: (tab: PointTrayTab) => void;
  shotFilters?: PointShotFilterState;
  onShotFiltersChange?: (next: PointShotFilterState) => void;
  onClearShotFilters?: () => void;
  onOpenClip?: (
    clipPath: string,
    seekSec?: number,
    referencePoint?: LatLon,
    highlightRange?: TimelineInitialRange,
  ) => void;
  onPreviewFootprint?: (footprint: GroundFootprint | null) => void;
  onPreviewTrackSection?: (section: PreviewTrackSection | null) => void;
  changingPoint?: boolean;
  onChangePoint?: () => void;
  onClose: () => void;
}

const SMOOTHNESS_OPTIONS = [0.5, 0.7, 0.8, 0.9] as const;

function formatCoord(coord: LatLon, t: Translate): string {
  return t('archivePointPopover.coordinate', { lat: fixed(coord.lat, 5), lon: fixed(coord.lon, 5) });
}

function ShotThumbnail({ posterId }: { posterId?: string }) {
  const [failedId, setFailedId] = useState<string>();
  const activePosterId = posterId && failedId !== posterId ? posterId : undefined;
  return (
    <span className="archive-point-shot-thumb" aria-hidden="true">
      {activePosterId ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className="archive-point-shot-thumb-img"
          src={archivePosterUrlFor(activePosterId)}
          alt=""
          loading="lazy"
          onError={() => setFailedId(activePosterId)}
        />
      ) : (
        <Film aria-hidden="true" />
      )}
    </span>
  );
}

export function ArchivePointPopover({
  coord,
  hits,
  loading,
  shots,
  shotsLoading = false,
  activeTab,
  onTabChange,
  shotFilters = DEFAULT_POINT_SHOT_FILTERS,
  onShotFiltersChange,
  onClearShotFilters,
  onOpenClip,
  onPreviewFootprint,
  onPreviewTrackSection,
  changingPoint = false,
  onChangePoint,
  onClose,
}: ArchivePointPopoverProps) {
  const t = useTranslation();
  const locale = useLocale();
  const hasShotsTab =
    shots !== undefined || shotsLoading || onShotFiltersChange !== undefined;
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [uncontrolledTab, setUncontrolledTab] = useState<PointTrayTab>('recordings');
  const currentTab: PointTrayTab = hasShotsTab ? (activeTab ?? uncontrolledTab) : 'recordings';
  const panelRef = useRef<HTMLDivElement>(null);
  const changePointRef = useRef<HTMLButtonElement>(null);
  const previousPoint = useRef<LatLon | null>(null);
  const recordingsTabRef = useRef<HTMLButtonElement>(null);
  const shotsTabRef = useRef<HTMLButtonElement>(null);
  const recordingsTabId = useId();
  const shotsTabId = useId();
  const recordingsPanelId = useId();
  const shotsPanelId = useId();
  const durationInputId = useId();
  const motionSelectId = useId();
  const smoothnessSelectId = useId();
  const sortSelectId = useId();
  const cardIdPrefix = useId();
  const onPreviewFootprintRef = useLatestRef(onPreviewFootprint);
  const onPreviewTrackSectionRef = useLatestRef(onPreviewTrackSection);

  useEffect(() => {
    const clear = () => {
      onPreviewFootprintRef.current?.(null);
      onPreviewTrackSectionRef.current?.(null);
    };
    clear();
    return clear;
  }, [coord.lat, coord.lon, hits, shots, currentTab, onPreviewFootprintRef, onPreviewTrackSectionRef]);

  useEffect(() => {
    const panel = panelRef.current;
    const opener = document.activeElement as HTMLElement | null;
    return () => {
      const active = document.activeElement;
      // Hand focus back only if closing dropped it; never pull it away from a control the user moved to.
      const focusLost = !active || active === document.body || (panel?.contains(active) ?? false);
      if (focusLost && opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (changingPoint) {
      previousPoint.current = coord;
      return;
    }
    const canceled = previousPoint.current === coord;
    previousPoint.current = null;
    (canceled ? changePointRef : panelRef).current?.focus({ preventScroll: true });
  }, [changingPoint, coord]);

  useEffect(() => {
    if (changingPoint) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [changingPoint, onClose]);

  const switchTab = (next: PointTrayTab) => {
    onPreviewFootprint?.(null);
    onPreviewTrackSection?.(null);
    if (activeTab === undefined) setUncontrolledTab(next);
    onTabChange?.(next);
  };

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const next: PointTrayTab = currentTab === 'recordings' ? 'shots' : 'recordings';
    switchTab(next);
    (next === 'recordings' ? recordingsTabRef : shotsTabRef).current?.focus();
  };

  const activeShotFiltersCount = countActivePointShotFilters(shotFilters);

  return (
    <div
      ref={panelRef}
      style={changingPoint ? { display: 'none' } : undefined}
      className="archive-point-popover archive-point-tray"
      role="region"
      aria-label={t('archivePointPopover.regionLabel')}
      tabIndex={-1}
    >
      <div className="archive-point-popover-head">
        <div className="archive-point-tray-bar">
          <div className="archive-point-popover-title-wrap">
            <div className="archive-point-popover-title-row">
              <MapPin size={15} aria-hidden="true" className="archive-point-popover-pin" />
              <h3 className="archive-point-popover-title">{t('archiveMap.whatFilmedHere')}</h3>
            </div>
            <span className="archive-point-popover-coord readout">{formatCoord(coord, t)}</span>
          </div>

          {onChangePoint ? (
            <button ref={changePointRef} type="button" className="archive-change-point" onClick={onChangePoint}>
              {t('archivePointTray.changePoint')}
            </button>
          ) : null}
          {hasShotsTab ? (
            <div
              className="archive-point-tray-controls"
              role="toolbar"
              aria-label={t('archivePointTray.controlsLabel')}
            >
              <div className="segmented archive-point-tabs" role="tablist" aria-label={t('archivePointTray.tabsLabel')}>
                <button
                  ref={recordingsTabRef}
                  id={recordingsTabId}
                  type="button"
                  role="tab"
                  className="segment"
                  aria-selected={currentTab === 'recordings'}
                  aria-controls={recordingsPanelId}
                  tabIndex={currentTab === 'recordings' ? 0 : -1}
                  onClick={() => switchTab('recordings')}
                  onKeyDown={handleTabKeyDown}
                >
                  {hits !== null
                    ? t('archivePointTray.recordingsTabCount', { count: hits.length })
                    : t('archivePointTray.recordingsTab')}
                </button>
                <button
                  ref={shotsTabRef}
                  id={shotsTabId}
                  type="button"
                  role="tab"
                  className="segment"
                  aria-selected={currentTab === 'shots'}
                  aria-controls={shotsPanelId}
                  tabIndex={currentTab === 'shots' ? 0 : -1}
                  onClick={() => switchTab('shots')}
                  onKeyDown={handleTabKeyDown}
                >
                  {shots !== null && shots !== undefined
                    ? t('archivePointTray.shotsTabCount', { count: shots.length })
                    : t('archivePointTray.shotsTab')}
                </button>
              </div>

              {currentTab === 'shots' && onShotFiltersChange ? (
                <div className="archive-point-shot-filters">
                  <label className="archive-point-filter-field" htmlFor={sortSelectId}>
                    <span className="archive-point-filter-label">{t('archivePointTray.sortShots')}</span>
                    <select
                      id={sortSelectId}
                      aria-label={t('archivePointTray.sortShots')}
                      value={shotFilters.sortBy}
                      onChange={(event) => {
                        const sortBy = event.currentTarget.value as ArchiveShotsAtPointSort;
                        onShotFiltersChange({ ...shotFilters, sortBy });
                      }}
                    >
                      <option value="duration">{t('archivePointTray.sortDuration')}</option>
                      <option value="smoothness">{t('archivePointTray.sortSmoothness')}</option>
                      <option value="closest-to-center">{t('archivePointTray.sortClosestToCenter')}</option>
                    </select>
                  </label>
                  <button type="button" className="archive-shot-filter-toggle" aria-expanded={filtersOpen}
                    onClick={() => setFiltersOpen((open) => !open)}>
                    {t('archiveFilters.toggle')}
                    {activeShotFiltersCount > 0 ? <span className="archive-filter-count">{activeShotFiltersCount}</span> : null}
                  </button>
                  {filtersOpen ? (
                    <div className="archive-shot-filter-fields">
                      <label className="archive-point-filter-field" htmlFor={durationInputId}>
                        <span className="archive-point-filter-label">{t('archivePointTray.minDuration')}</span>
                        <span className="archive-point-duration-wrap">
                          <input
                            id={durationInputId}
                            type="number"
                            min={0}
                            step={1}
                            placeholder="0"
                            value={shotFilters.minDurationSec === 0 ? '' : shotFilters.minDurationSec}
                            aria-label={t('archivePointTray.minDuration')}
                            onChange={(event) => {
                              const raw = event.currentTarget.valueAsNumber;
                              const minDurationSec = Number.isFinite(raw) && raw > 0 ? raw : 0;
                              onShotFiltersChange({ ...shotFilters, minDurationSec });
                            }}
                          />
                          <span className="archive-point-unit" aria-hidden="true">
                            {t('archivePointTray.secondsUnit')}
                          </span>
                        </span>
                      </label>

                      <label className="archive-point-filter-field" htmlFor={motionSelectId}>
                        <span className="archive-point-filter-label">{t('archivePointTray.motionFilter')}</span>
                        <select
                          id={motionSelectId}
                          aria-label={t('archivePointTray.motionFilter')}
                          value={shotFilters.segmentType}
                          onChange={(event) => {
                            const val = event.currentTarget.value as ShotType | '';
                            onShotFiltersChange({ ...shotFilters, segmentType: val });
                          }}
                        >
                          <option value="">{t('archivePointTray.anyMotion')}</option>
                          {SHOT_TYPES.map((type) => (
                            <option key={type} value={type}>
                              {shotLabel(type, t)}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="archive-point-filter-field" htmlFor={smoothnessSelectId}>
                        <span className="archive-point-filter-label">{t('archivePointTray.minSmoothness')}</span>
                        <select
                          id={smoothnessSelectId}
                          aria-label={t('archivePointTray.minSmoothness')}
                          value={shotFilters.minSmoothness === null ? '' : String(shotFilters.minSmoothness)}
                          onChange={(event) => {
                            const raw = event.currentTarget.value;
                            const minSmoothness = raw === '' ? null : Number(raw);
                            onShotFiltersChange({ ...shotFilters, minSmoothness });
                          }}
                        >
                          <option value="">{t('archivePointTray.anySmoothness')}</option>
                          {SMOOTHNESS_OPTIONS.map((score) => (
                            <option key={score} value={String(score)}>
                              {t('archivePointTray.smoothnessAtLeast', { value: fixed(score, 1) })}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <button
          type="button"
          className="archive-point-popover-close"
          aria-label={t('archivePointPopover.close')}
          title={t('archivePointPopover.close')}
          onClick={onClose}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>

      {currentTab === 'shots' ? (
        <div
          id={shotsPanelId}
          role="tabpanel"
          aria-labelledby={shotsTabId}
          className="archive-point-tray-panel"
        >
          {shotsLoading && (shots === null || shots === undefined) ? (
            <InlineStatus
              className="archive-point-popover-status"
              label={t('archivePointTray.searchingShots')}
            />
          ) : shots !== null && shots !== undefined && shots.length === 0 ? (
            <div className="archive-point-empty-row" role="status">
              <p className="hint archive-point-popover-status">
                {activeShotFiltersCount > 0
                  ? t('archivePointTray.emptyFiltered')
                  : hits !== null && hits.length > 0
                    ? t('archivePointTray.emptyNoCameraShots')
                    : t('archivePointTray.empty')}
              </p>
              {activeShotFiltersCount > 0 && onClearShotFilters ? (
                <button type="button" className="archive-point-clear-btn" onClick={onClearShotFilters}>
                  {t('archiveFilters.clearAll')}
                </button>
              ) : null}
            </div>
          ) : shots !== null && shots !== undefined ? (
            <ul
              className="archive-point-shot-list"
              aria-busy={shotsLoading ? 'true' : undefined}
              onMouseLeave={() => onPreviewTrackSection?.(null)}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) {
                  onPreviewTrackSection?.(null);
                }
              }}
            >
              {shots.map((shot, index) => {
                const name = leafName(shot.clip.path);
                const startText = formatTime(shot.startSec);
                const endText = formatTime(shot.endSec);
                const rangeText = t('archivePointTray.timeRange', { start: startText, end: endText });
                const durationText = t('archivePointTray.secondsValue', {
                  value: formatNumber(locale, shot.durationSec, { maxFractionDigits: 1 }),
                });
                const motionText = shotLabel(shot.motionType, t);
                const smoothnessText = t('archivePointTray.smoothnessValue', {
                  value: fixed(shot.smoothness, 2),
                });
                const isOffline = shot.availability === 'offline' || shot.clip.availability === 'offline';
                const missingCameraData = shot.meanCenterDistancePct === null;
                const centerDistanceText =
                  shot.meanCenterDistancePct !== null
                    ? t('archivePointTray.centerDistanceValue', {
                        value: formatNumber(locale, shot.meanCenterDistancePct, { maxFractionDigits: 1 }),
                      })
                    : t('archivePointTray.missingCameraData');
                const framingStabilityText =
                  shot.framingStability !== null
                    ? t('archivePointTray.framingStabilityValue', {
                        value: fixed(shot.framingStability, 2),
                      })
                    : t('archivePointTray.framingStabilityUnavailable');
                const cannotOpen = isOffline || !onOpenClip;
                const detailsId = `${cardIdPrefix}-shot-${index}`;
                const trackPreview: PreviewTrackSection = {
                  track: shot.clip.track,
                  startSec: shot.startSec,
                  endSec: shot.endSec,
                };
                const thumbnailPosterId = shot.posterId ?? shot.clip.posterId;

                return (
                  <li key={`${shot.clipKey}:${shot.startSec}:${shot.endSec}:${index}`} className="archive-point-shot-item">
                    <button
                      type="button"
                      data-point-result={JSON.stringify([shot.clip.path, shot.startSec, shot.endSec])}
                      className={`archive-point-shot-card${isOffline ? ' is-offline' : ''}${missingCameraData ? ' is-missing-camera' : ''}`}
                      aria-disabled={cannotOpen ? 'true' : undefined}
                      aria-label={
                        isOffline
                          ? t('archivePointTray.offlineShotLabel', { name, start: startText, end: endText })
                          : t('archivePointTray.openShot', { name, start: startText, end: endText })
                      }
                      aria-describedby={detailsId}
                      onMouseEnter={() => onPreviewTrackSection?.(trackPreview)}
                      onFocus={(event) => {
                        event.currentTarget.scrollIntoView?.({ inline: 'nearest', block: 'nearest' });
                        onPreviewTrackSection?.(trackPreview);
                      }}
                      onClick={() => {
                        if (!cannotOpen) {
                          onOpenClip(shot.clip.path, shot.startSec, coord, {
                            startSec: shot.startSec,
                            endSec: shot.endSec,
                          });
                        }
                      }}
                    >
                      <ShotThumbnail posterId={thumbnailPosterId} />
                      <div className="archive-point-shot-body">
                        <div className="archive-point-shot-top">
                          <span className="archive-point-hit-name" title={shot.clip.path}>
                            {name}
                          </span>
                          <span className="archive-point-hit-time readout">{rangeText}</span>
                        </div>
                        <div className="archive-point-shot-metrics readout">
                          <span>{durationText}</span>
                          <span aria-hidden="true">{' · '}</span>
                          <span>{motionText}</span>
                          <span aria-hidden="true">{' · '}</span>
                          <span>{smoothnessText}</span>
                        </div>
                        <div className="archive-point-hit-badges">
                          <span
                            className={`archive-point-match-badge${missingCameraData ? ' is-missing-camera' : ' is-gaze'}`}
                          >
                            {centerDistanceText}
                          </span>
                          {isOffline ? (
                            <span className="archive-badge archive-badge-offline">
                              {t('archiveWorkspace.offlineBadge')}
                            </span>
                          ) : null}
                        </div>
                        {isOffline ? (
                          <span className="hint archive-point-hit-reason">
                            {t('archivePointPopover.offlineReason')}
                          </span>
                        ) : null}
                        <span id={detailsId} className="sr-only">
                          {framingStabilityText}
                          {missingCameraData ? ` · ${t('archivePointTray.missingCameraDetails')}` : ''}
                          {isOffline ? ` · ${t('archivePointPopover.offlineReason')}` : ''}
                        </span>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      ) : (
        <div
          id={recordingsPanelId}
          role={hasShotsTab ? 'tabpanel' : undefined}
          aria-labelledby={hasShotsTab ? recordingsTabId : undefined}
          className="archive-point-tray-panel"
        >
          {loading ? (
            <InlineStatus
              className="archive-point-popover-status"
              label={t('archivePointPopover.searching')}
            />
          ) : hits !== null && hits.length === 0 ? (
            <p className="hint archive-point-popover-status" role="status">
              {t('archivePointPopover.empty')}
            </p>
          ) : hits !== null ? (
            <ul
              className="archive-point-hit-list"
              onMouseLeave={() => onPreviewFootprint?.(null)}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) {
                  onPreviewFootprint?.(null);
                }
              }}
            >
              {hits.map((hit, index) => {
                const name = leafName(hit.clip.path);
                const timeText = formatTime(hit.tSec);
                const distanceText = formatArchiveDistance(hit.distanceM, t);
                const isOffline = hit.clip.availability === 'offline';
                const isGaze = hit.matchType === 'gaze';
                const preview = isGaze && hit.footprint ? hit.footprint : null;
                const matchLabel = isGaze
                  ? t('archivePointPopover.matchGaze')
                  : t('archivePointPopover.matchTrack');
                const cannotOpen = isOffline || !onOpenClip;

                return (
                  <li key={`${hit.clip.path}:${hit.matchType}:${hit.tSec}:${index}`}>
                    <button
                      type="button"
                      data-point-result={JSON.stringify([hit.clip.path, hit.tSec, hit.matchType])}
                      className={`archive-point-hit${isOffline ? ' archive-point-hit-offline' : ''}`}
                      aria-disabled={cannotOpen ? 'true' : undefined}
                      aria-label={
                        isOffline
                          ? t('archivePointPopover.offlineHitLabel', { name, time: timeText })
                          : t('archivePointPopover.openHit', { name, time: timeText })
                      }
                      onMouseEnter={() => onPreviewFootprint?.(preview)}
                      onFocus={() => onPreviewFootprint?.(preview)}
                      onClick={() => {
                        if (!cannotOpen) onOpenClip(hit.clip.path, hit.tSec, coord);
                      }}
                    >
                      <div className="archive-point-hit-top">
                        <span className="archive-point-hit-name">{name}</span>
                        <span className="archive-point-hit-time readout">{timeText}</span>
                      </div>
                      <div className="archive-point-hit-badges">
                        <span className={`archive-point-match-badge${isGaze ? ' is-gaze' : ''}`}>
                          {isGaze ? (
                            <Video size={12} aria-hidden="true" />
                          ) : (
                            <Navigation size={12} aria-hidden="true" />
                          )}
                          {matchLabel}
                        </span>
                        <span className="archive-point-hit-distance readout">{distanceText}</span>
                        {isOffline ? (
                          <span className="archive-badge archive-badge-offline">
                            {t('archiveWorkspace.offlineBadge')}
                          </span>
                        ) : null}
                      </div>
                      {isOffline ? (
                        <span className="hint archive-point-hit-reason">
                          {t('archivePointPopover.offlineReason')}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      )}
    </div>
  );
}
