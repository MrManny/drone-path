'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Film } from 'lucide-react';

import { archivePosterUrlFor, archivePreviewUrlFor } from '../../shared/appurls.js';

const PREVIEW_DELAY_MS = 300;
const FRAME_DELAY_MS = 400;
const FRAME_COUNT = 8;
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

export function useArchivePreview(posterId: string | undefined) {
  const [preview, setPreview] = useState<{ id: string | undefined; frame?: number | null }>({ id: posterId });
  const delay = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const playback = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const motion = useRef<MediaQueryList | undefined>(undefined);

  if (preview.id !== posterId) setPreview({ id: posterId });

  const clearTimers = useCallback(() => {
    clearTimeout(delay.current);
    clearInterval(playback.current);
    delay.current = undefined;
    playback.current = undefined;
  }, []);

  const stop = useCallback(() => {
    clearTimers();
    setPreview({ id: posterId });
  }, [clearTimers, posterId]);

  useEffect(() => {
    motion.current = window.matchMedia?.(REDUCED_MOTION);
    const query = motion.current;
    const onChange = (event: MediaQueryListEvent) => {
      if (event.matches) stop();
    };
    query?.addEventListener('change', onChange);
    return () => {
      query?.removeEventListener('change', onChange);
      clearTimers();
    };
  }, [clearTimers, stop]);

  const active = preview.id === posterId && preview.frame !== undefined ? preview : null;

  function start() {
    if (!posterId || motion.current?.matches || delay.current !== undefined || active) return;
    delay.current = setTimeout(() => {
      delay.current = undefined;
      if (!motion.current?.matches) setPreview({ id: posterId, frame: null });
    }, PREVIEW_DELAY_MS);
  }

  function play() {
    if (!active || active.frame !== null || motion.current?.matches || playback.current !== undefined) return;
    setPreview({ id: active.id, frame: 0 });
    playback.current = setInterval(() => {
      setPreview((current) => typeof current.frame === 'number'
        ? { ...current, frame: (current.frame + 1) % FRAME_COUNT }
        : current);
    }, FRAME_DELAY_MS);
  }

  return {
    start,
    stop,
    thumbnail: { previewId: active?.id, frame: active?.frame ?? null, onPreviewLoad: play, onPreviewError: stop },
  };
}

interface ArchivePreviewThumbnailProps {
  posterId?: string;
  onPosterError: () => void;
  previewId?: string;
  frame: number | null;
  onPreviewLoad: () => void;
  onPreviewError: () => void;
}

export function ArchivePreviewThumbnail({
  posterId, onPosterError, previewId, frame, onPreviewLoad, onPreviewError,
}: ArchivePreviewThumbnailProps) {
  return (
    <span className="archive-clip-poster" aria-hidden="true"
      data-preview-state={frame !== null ? 'playing' : previewId ? 'loading' : 'idle'}
      data-preview-frame={frame ?? undefined}>
      {posterId ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="archive-clip-poster-img" src={archivePosterUrlFor(posterId)} alt="" loading="lazy" onError={onPosterError} />
      ) : <Film aria-hidden="true" />}
      {previewId ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="archive-clip-preview-img" src={archivePreviewUrlFor(previewId)} alt=""
          hidden={frame === null} style={{ transform: `translateX(-${((frame ?? 0) * 100) / FRAME_COUNT}%)` }}
          onLoad={onPreviewLoad} onError={onPreviewError} />
      ) : null}
    </span>
  );
}
