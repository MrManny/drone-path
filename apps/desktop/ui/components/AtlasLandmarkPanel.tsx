'use client';

import { useId, useState } from 'react';
import { ArrowLeft, Film, Info, MapPin, Navigation } from 'lucide-react';

import type { LatLon } from 'drone-path-core/geo';
import { archivePosterUrlFor } from '../../shared/appurls.js';
import { formatNumber } from '../../shared/desktop-i18n/loader.js';
import { leafName } from '../../shared/errors.js';
import type {
  ArchiveNearHit,
  ArchivePointShotMatch,
  ArchiveShotsAtPointSort,
} from '../../shared/ipc.js';
import type { TimelineInitialRange } from '../hooks/useTimelineViewport.js';
import { formatArchiveDistance } from '../lib/archivedistance.js';
import { useLocale, useTranslation } from '../lib/i18n.js';
import {
  formatLandmarkCoords,
  formatLandmarkTimestamp,
  LANDMARK_PROXIMITY_RADIUS_M,
  landmarkShotKeyframeSec,
  partitionLandmarkProximityHits,
} from '../lib/pointshots.js';
import type { PointShotFilterState } from '../lib/pointshots.js';
import { shotLabel } from '../lib/timelinedata.js';
import { InlineStatus } from './InlineStatus.js';

export interface AtlasLandmarkPanelProps {
  coord: LatLon | null;
  shots: readonly ArchivePointShotMatch[] | null;
  hits: readonly ArchiveNearHit[] | null;
  shotsLoading: boolean;
  hitsLoading: boolean;
  shotFilters: PointShotFilterState;
  nearbyClipsOpen: boolean;
  onSortChange: (sortBy: ArchiveShotsAtPointSort) => void;
  onBackToFlights?: () => void;
  onClearPin: () => void;
  onShowNearbyClips: () => void;
  onHideNearbyClips: () => void;
  onHoverShot: (shot: ArchivePointShotMatch | null) => void;
  onOpenClip?: (
    clipPath: string,
    seekSec?: number,
    referencePoint?: LatLon,
    highlightRange?: TimelineInitialRange,
  ) => void;
}

const SORT_OPTIONS: readonly ArchiveShotsAtPointSort[] = [
  'closest-to-center',
  'smoothness',
  'duration',
];

function LandmarkShotThumbnail({
  posterId,
  isOffline,
  timestamp,
}: {
  posterId?: string;
  isOffline: boolean;
  timestamp: string;
}) {
  const t = useTranslation();
  const [failedId, setFailedId] = useState<string>();
  const [loadedOfflineId, setLoadedOfflineId] = useState<string>();

  const canTryPoster = posterId !== undefined && failedId !== posterId;
  const showCachedOfflineImage = isOffline && canTryPoster && loadedOfflineId === posterId;

  return (
    <span
      className={`atlas-landmark-thumb${isOffline && !showCachedOfflineImage ? ' is-offline' : ''}`}
      aria-hidden="true"
    >
      {isOffline ? (
        <>
          {canTryPoster ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className={`atlas-landmark-thumb-img${showCachedOfflineImage ? '' : ' is-hidden'}`}
              src={archivePosterUrlFor(posterId)}
              alt=""
              loading="lazy"
              onLoad={() => setLoadedOfflineId(posterId)}
              onError={() => setFailedId(posterId)}
            />
          ) : null}
          {!showCachedOfflineImage ? (
            <span className="atlas-landmark-thumb-offline-label">
              {t('atlasLandmark.driveOffline')}
            </span>
          ) : null}
        </>
      ) : canTryPoster ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className="atlas-landmark-thumb-img"
          src={archivePosterUrlFor(posterId)}
          alt=""
          loading="lazy"
          onError={() => setFailedId(posterId)}
        />
      ) : (
        <span className="atlas-landmark-thumb-fallback">
          <Film size={18} aria-hidden="true" />
        </span>
      )}
      <span className="atlas-landmark-time-chip readout">{timestamp}</span>
    </span>
  );
}

export function AtlasLandmarkPanel({
  coord,
  shots,
  hits,
  shotsLoading,
  hitsLoading,
  shotFilters,
  nearbyClipsOpen,
  onSortChange,
  onBackToFlights,
  onClearPin,
  onShowNearbyClips,
  onHideNearbyClips,
  onHoverShot,
  onOpenClip,
}: AtlasLandmarkPanelProps) {
  const t = useTranslation();
  const locale = useLocale();
  const tooltipId = useId();
  const [tooltipOpen, setTooltipOpen] = useState(false);

  if (coord === null) {
    return (
      <div className="atlas-landmark-empty">
        <div className="atlas-landmark-empty-icon" aria-hidden="true">
          <MapPin size={20} />
        </div>
        <h3 className="atlas-landmark-empty-title">{t('atlasLandmark.emptyTitle')}</h3>
        <p className="hint atlas-landmark-empty-body">{t('atlasLandmark.emptyBody')}</p>
      </div>
    );
  }

  const formattedCoord = formatLandmarkCoords(coord, t);
  const proximity = partitionLandmarkProximityHits(hits, shots);
  const loadingInitial = shotsLoading && shots === null;

  return (
    <div className="atlas-landmark-panel">
      <div className="atlas-landmark-header">
        <div className="atlas-landmark-topbar">
          {onBackToFlights ? (
            <button
              type="button"
              className="atlas-landmark-back-btn"
              onClick={onBackToFlights}
            >
              <ArrowLeft size={14} aria-hidden="true" />
              <span>{t('atlasLandmark.backToFlights')}</span>
            </button>
          ) : null}
          <div className="atlas-landmark-title-group">
            <span className="atlas-landmark-title">{t('atlasLandmark.landmarkTab')}</span>
            <span className="atlas-landmark-info-anchor">
              <button
                type="button"
                className="atlas-landmark-info"
                aria-label={t('atlasLandmark.explainHeading')}
                aria-describedby={tooltipOpen ? tooltipId : undefined}
                aria-expanded={tooltipOpen}
                onMouseEnter={() => setTooltipOpen(true)}
                onMouseLeave={() => setTooltipOpen(false)}
                onFocus={() => setTooltipOpen(true)}
                onBlur={() => setTooltipOpen(false)}
                onClick={() => setTooltipOpen((open) => !open)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape' && tooltipOpen) {
                    event.stopPropagation();
                    setTooltipOpen(false);
                  }
                }}
              >
                <Info size={14} aria-hidden="true" />
              </button>
              {tooltipOpen ? (
                <div id={tooltipId} role="tooltip" className="atlas-landmark-tooltip">
                  <strong className="atlas-landmark-tooltip-title">
                    {t('atlasLandmark.explainHeading')}
                  </strong>
                  <p className="atlas-landmark-tooltip-body">
                    {t('atlasLandmark.explainBody')}
                  </p>
                </div>
              ) : null}
            </span>
          </div>
        </div>

        <div className="atlas-landmark-coord-row">
          <span className="atlas-landmark-pin-dot" aria-hidden="true" />
          <span className="atlas-landmark-coord readout" data-testid="landmark-coord">
            {formattedCoord}
          </span>
          <button
            type="button"
            className="atlas-landmark-clear-btn"
            onClick={onClearPin}
          >
            {t('atlasLandmark.clearPin')}
          </button>
        </div>

        <div className="atlas-landmark-sort-row">
          <span className="atlas-landmark-sort-label">{t('atlasLandmark.sortLabel')}</span>
          <div
            className="atlas-landmark-sort-group"
            role="group"
            aria-label={t('archivePointTray.sortShots')}
          >
            {SORT_OPTIONS.map((option) => {
              const active = shotFilters.sortBy === option;
              const label =
                option === 'closest-to-center'
                  ? t('atlasLandmark.sortCentered')
                  : option === 'smoothness'
                    ? t('atlasLandmark.sortSmoothest')
                    : t('atlasLandmark.sortLongest');
              return (
                <button
                  key={option}
                  type="button"
                  className={`atlas-landmark-sort-btn${active ? ' is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => onSortChange(option)}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="atlas-landmark-scroll">
        {loadingInitial ? (
          <InlineStatus
            className="atlas-landmark-status"
            label={t('archivePointTray.searchingShots')}
          />
        ) : shots !== null && shots.length === 0 ? (
          <div className="atlas-landmark-no-shots" role="status">
            <p className="hint">
              {proximity.showFallbackBanner
                ? t('atlasLandmark.noCameraShotsWithNearby')
                : t('atlasLandmark.noMatches')}
            </p>
          </div>
        ) : shots !== null ? (
          <ul
            className="atlas-landmark-list"
            aria-busy={shotsLoading ? 'true' : undefined}
            onMouseLeave={() => onHoverShot(null)}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                onHoverShot(null);
              }
            }}
          >
            {shots.map((shot, index) => {
              const shotKey = `${shot.clipKey}:${shot.startSec}:${shot.endSec}:${index}`;
              const name = leafName(shot.clip.path);
              const startText = formatLandmarkTimestamp(shot.startSec);
              const endText = formatLandmarkTimestamp(shot.endSec);
              const durationText = formatNumber(locale, shot.durationSec, { maxFractionDigits: 1 });
              const keyframeSec = landmarkShotKeyframeSec(shot);
              const keyframeText = formatLandmarkTimestamp(keyframeSec);
              const motionText = shotLabel(shot.motionType, t);
              const smoothnessPct = Math.round(shot.smoothness * 100);
              const isOffline =
                shot.availability === 'offline' || shot.clip.availability === 'offline';
              const cannotOpen = isOffline || !onOpenClip;
              const thumbnailPosterId = shot.posterId;

              return (
                <li key={shotKey} className="atlas-landmark-item">
                  <button
                    type="button"
                    data-point-result={JSON.stringify([shot.clip.path, shot.startSec, shot.endSec])}
                    className={`atlas-landmark-card${isOffline ? ' is-offline' : ''}`}
                    aria-disabled={cannotOpen ? 'true' : undefined}
                    aria-label={
                      isOffline
                        ? t('archivePointTray.offlineShotLabel', { name, start: startText, end: endText })
                        : t('archivePointTray.openShot', { name, start: startText, end: endText })
                    }
                    onMouseEnter={() => onHoverShot(shot)}
                    onFocus={() => onHoverShot(shot)}
                    onClick={() => {
                      if (cannotOpen) return;
                      onOpenClip(shot.clip.path, keyframeSec, coord, {
                        startSec: shot.startSec,
                        endSec: shot.endSec,
                      });
                    }}
                  >
                    <LandmarkShotThumbnail
                      posterId={thumbnailPosterId}
                      isOffline={isOffline}
                      timestamp={keyframeText}
                    />
                    <span className="atlas-landmark-meta">
                      <span className="atlas-landmark-title-row">
                        <span className="atlas-landmark-filename">{name}</span>
                        {isOffline ? (
                          <span className="atlas-badge atlas-badge-offline">
                            {t('archiveWorkspace.offlineBadge')}
                          </span>
                        ) : null}
                      </span>
                      <span className="atlas-landmark-range readout">
                        {t('atlasLandmark.passRange', {
                          start: startText,
                          end: endText,
                          duration: durationText,
                        })}
                      </span>
                      <span className="atlas-landmark-motion">
                        {t('atlasLandmark.motionAndSmoothness', {
                          motion: motionText,
                          smoothness: smoothnessPct,
                        })}
                      </span>
                      <span className="atlas-landmark-metrics">
                        {shot.meanCenterDistancePct !== null ? (
                          <span className="atlas-landmark-chip readout">
                            {t('atlasLandmark.offCenterPct', {
                              value: Math.round(shot.meanCenterDistancePct),
                            })}
                          </span>
                        ) : (
                          <span className="atlas-landmark-chip is-muted">
                            {t('atlasLandmark.framingUnavailable')}
                          </span>
                        )}
                        {shot.framingStability !== null ? (
                          <span className="atlas-landmark-chip readout">
                            {t('atlasLandmark.steadyPct', {
                              value: Math.round(shot.framingStability * 100),
                            })}
                          </span>
                        ) : null}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null}

        {proximity.showFallbackBanner ? (
          <div className="atlas-landmark-fallback" role="region" aria-label={t('atlasLandmark.fallbackRegionLabel')}>
            <p className="atlas-landmark-fallback-title">
              {proximity.srtNearbyHits.length > 0
                ? t('atlasLandmark.srtFallbackTitle', {
                    count: proximity.srtNearbyHits.length,
                    radius: LANDMARK_PROXIMITY_RADIUS_M,
                  })
                : t('atlasLandmark.nearbyFallbackTitle', {
                    count: proximity.allNearbyTrackHits.length,
                    radius: LANDMARK_PROXIMITY_RADIUS_M,
                  })}
            </p>
            <p className="atlas-landmark-fallback-body">
              {proximity.srtNearbyHits.length > 0
                ? t('atlasLandmark.srtFallbackBody')
                : t('atlasLandmark.nearbyFallbackBody')}
              {' '}
              <button
                type="button"
                className="atlas-landmark-fallback-action"
                onClick={nearbyClipsOpen ? onHideNearbyClips : onShowNearbyClips}
              >
                {nearbyClipsOpen
                  ? t('atlasLandmark.hideNearbyClips')
                  : t('atlasLandmark.showNearbyClips')}
              </button>
            </p>
          </div>
        ) : null}

        {nearbyClipsOpen ? (
          <div className="atlas-landmark-nearby">
            <div className="atlas-landmark-nearby-head">
              <span>{t('atlasLandmark.nearbyHeading', { radius: LANDMARK_PROXIMITY_RADIUS_M })}</span>
              {hitsLoading ? <span className="hint">{t('archivePointPopover.searching')}</span> : null}
            </div>
            {proximity.allNearbyTrackHits.length > 0 ? (
              <ul className="atlas-landmark-nearby-list">
                {proximity.allNearbyTrackHits.map((hit) => {
                  const name = leafName(hit.clip.path);
                  const timeText = formatLandmarkTimestamp(hit.tSec);
                  const isOffline = hit.clip.availability === 'offline';
                  const isSrt = hit.clip.telemetry?.source === 'srt';
                  const cannotOpen = isOffline || !onOpenClip;
                  return (
                    <li key={`${hit.clip.path}:${hit.tSec}`} className="atlas-landmark-nearby-item">
                      <button
                        type="button"
                        className={`atlas-landmark-nearby-card${isOffline ? ' is-offline' : ''}`}
                        aria-disabled={cannotOpen ? 'true' : undefined}
                        aria-label={
                          isOffline
                            ? t('archivePointPopover.offlineHitLabel', { name, time: timeText })
                            : t('archivePointPopover.openHit', { name, time: timeText })
                        }
                        onClick={() => {
                          if (cannotOpen) return;
                          onOpenClip(hit.clip.path, hit.tSec, coord);
                        }}
                      >
                        <span className="atlas-landmark-nearby-top">
                          <span className="atlas-landmark-filename">{name}</span>
                          <span className="atlas-landmark-nearby-time readout">{timeText}</span>
                        </span>
                        <span className="atlas-landmark-nearby-meta">
                          <span className="atlas-landmark-chip readout">
                            <Navigation size={10} aria-hidden="true" />
                            {formatArchiveDistance(hit.distanceM, t)}
                          </span>
                          {isSrt ? (
                            <span className="atlas-landmark-chip">
                              {t('atlasLandmark.srtBadge')}
                            </span>
                          ) : null}
                          {isOffline ? (
                            <span className="atlas-badge atlas-badge-offline">
                              {t('archiveWorkspace.offlineBadge')}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : !hitsLoading ? (
              <p className="hint atlas-landmark-status">{t('atlasLandmark.noNearbyClips')}</p>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
