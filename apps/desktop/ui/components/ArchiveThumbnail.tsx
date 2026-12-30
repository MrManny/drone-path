'use client';

import { useState } from 'react';
import { Camera, Film, Play, WifiOff } from 'lucide-react';

import type { MediaType } from 'drone-path-archive/scanner';
import { archivePosterUrlFor } from '../../shared/appurls.js';
import { formatTime } from '../lib/frametime.js';

export interface ArchiveThumbnailProps {
  posterId?: string;
  mediaType: MediaType;
  isOffline: boolean;
  durationSec?: number | null;
  size?: 'flight' | 'clip';
  stacked?: boolean;
  showPlayOverlay?: boolean;
}

export function ArchiveThumbnail({
  posterId,
  mediaType,
  isOffline,
  durationSec = null,
  size = 'flight',
  stacked = false,
  showPlayOverlay = false,
}: ArchiveThumbnailProps) {
  const [failedId, setFailedId] = useState<string>();
  const [loadedOfflineId, setLoadedOfflineId] = useState<string>();

  const canTryPoster = posterId !== undefined && failedId !== posterId;
  const showCachedOfflineImage = isOffline && canTryPoster && loadedOfflineId === posterId;
  const iconSize = size === 'clip' ? 12 : 15;
  const hasDuration = mediaType !== 'photo' && typeof durationSec === 'number' && Number.isFinite(durationSec);

  return (
    <span className={`archive-thumb-wrap${size === 'clip' ? ' is-clip' : ''}${stacked ? ' is-stacked' : ''}`}>
      <span className={`archive-thumb${isOffline && !showCachedOfflineImage ? ' is-offline' : ''}`}>
        {isOffline ? (
          <>
            {canTryPoster ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                className={`archive-thumb-img${showCachedOfflineImage ? ' is-offline-cached' : ' is-hidden'}`}
                src={archivePosterUrlFor(posterId)}
                alt=""
                aria-hidden="true"
                loading="lazy"
                onLoad={() => setLoadedOfflineId(posterId)}
                onError={() => setFailedId(posterId)}
              />
            ) : null}
            {!showCachedOfflineImage ? (
              <span className="archive-thumb-fallback" aria-hidden="true">
                <WifiOff size={iconSize} aria-hidden="true" />
              </span>
            ) : null}
          </>
        ) : canTryPoster ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            className="archive-thumb-img"
            src={archivePosterUrlFor(posterId)}
            alt=""
            aria-hidden="true"
            loading="lazy"
            onError={() => setFailedId(posterId)}
          />
        ) : (
          <span className="archive-thumb-fallback" aria-hidden="true">
            {mediaType === 'photo' ? <Camera size={iconSize} aria-hidden="true" /> : <Film size={iconSize} aria-hidden="true" />}
          </span>
        )}

        {mediaType === 'photo' ? (
          <span className="archive-thumb-chip archive-thumb-chip-photo" aria-hidden="true">
            <Camera size={size === 'clip' ? 9 : 10} aria-hidden="true" />
          </span>
        ) : hasDuration ? (
          <span className="archive-thumb-chip readout">{formatTime(durationSec)}</span>
        ) : null}

        {!isOffline && showPlayOverlay ? (
          <span className="archive-thumb-play" aria-hidden="true">
            <span className="archive-thumb-play-badge">
              <Play size={size === 'clip' ? 9 : 11} fill="currentColor" aria-hidden="true" />
            </span>
          </span>
        ) : null}
      </span>
    </span>
  );
}
