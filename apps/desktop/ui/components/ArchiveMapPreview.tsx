'use client';

import { useState } from 'react';
import { Camera, ChevronDown, Film, Play, WifiOff } from 'lucide-react';

import { archivePosterUrlFor } from '../../shared/appurls.js';
import { leafName } from '../../shared/errors.js';
import type { ArchiveClipDto } from '../../shared/ipc.js';
import { formatTime } from '../lib/frametime.js';
import { useTranslation } from '../lib/i18n.js';

export interface ArchiveMapPreviewProps {
  clip: ArchiveClipDto;
  onOpenClip?: (clipPath: string) => void;
  onHide: () => void;
}

export function ArchiveMapPreview({ clip, onOpenClip, onHide }: ArchiveMapPreviewProps) {
  const t = useTranslation();
  const [failedId, setFailedId] = useState<string>();
  const [loadedOfflineId, setLoadedOfflineId] = useState<string>();

  const isOffline = clip.availability === 'offline';
  const isPhoto = clip.mediaType === 'photo';
  const isPortrait =
    clip.video !== null && clip.video.width > 0 && clip.video.height > clip.video.width;
  const durationSec = clip.video?.durationSec ?? null;
  const hasDuration = !isPhoto && typeof durationSec === 'number' && Number.isFinite(durationSec);
  const posterId = clip.posterId;
  const canTryPoster = posterId !== undefined && failedId !== posterId;
  const showCachedOfflineImage = isOffline && canTryPoster && loadedOfflineId === posterId;
  const showingPlaceholder = isOffline ? !showCachedOfflineImage : !canTryPoster;
  const name = leafName(clip.path);
  const canOpen = !isOffline && onOpenClip !== undefined;

  const mediaContent = (
    <>
      {isOffline ? (
        <>
          {canTryPoster ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className={`archive-map-preview-img${showCachedOfflineImage ? ' is-offline-cached' : ' is-hidden'}`}
              src={archivePosterUrlFor(posterId)}
              alt=""
              onLoad={() => setLoadedOfflineId(posterId)}
              onError={() => setFailedId(posterId)}
            />
          ) : null}
          {!showCachedOfflineImage ? (
            <span className="archive-map-preview-fallback" aria-hidden="true">
              <WifiOff size={20} aria-hidden="true" />
              <span className="archive-map-preview-fallback-label">{t('atlasLandmark.driveOffline')}</span>
            </span>
          ) : null}
        </>
      ) : canTryPoster ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className="archive-map-preview-img"
          src={archivePosterUrlFor(posterId)}
          alt=""
          onError={() => setFailedId(posterId)}
        />
      ) : (
        <span className="archive-map-preview-fallback" aria-hidden="true">
          {isPhoto ? <Camera size={22} aria-hidden="true" /> : <Film size={22} aria-hidden="true" />}
        </span>
      )}

      {isPhoto ? (
        <span className="archive-map-preview-chip" aria-hidden="true">
          <Camera size={11} aria-hidden="true" />
        </span>
      ) : hasDuration ? (
        <span className="archive-map-preview-chip readout">{formatTime(durationSec)}</span>
      ) : null}

      {canOpen ? (
        <span className="archive-map-preview-play" aria-hidden="true">
          <span className="archive-map-preview-play-badge">
            <Play size={16} fill="currentColor" aria-hidden="true" />
          </span>
        </span>
      ) : null}
    </>
  );

  return (
    <div
      className={`archive-map-preview${showingPlaceholder ? ' is-placeholder' : ''}${isPortrait ? ' is-portrait' : ''}${isOffline && !showCachedOfflineImage ? ' is-offline' : ''}`}
    >
      {canOpen ? (
        <button
          type="button"
          className="archive-map-preview-open"
          aria-label={t('archiveWorkspace.openClip', { name })}
          title={t('archiveMap.openSelected')}
          onClick={() => onOpenClip(clip.path)}
        >
          {mediaContent}
        </button>
      ) : (
        <div className="archive-map-preview-body">{mediaContent}</div>
      )}
      <button
        type="button"
        className="archive-map-preview-hide"
        aria-label={t('archiveMap.hidePreview')}
        title={t('archiveMap.hidePreview')}
        onClick={onHide}
      >
        <ChevronDown size={14} aria-hidden="true" />
      </button>
    </div>
  );
}
