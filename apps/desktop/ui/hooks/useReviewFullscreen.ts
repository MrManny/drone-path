'use client';

import type { RefObject } from 'react';
import { useCallback, useEffect, useState } from 'react';

export interface UseReviewFullscreenOptions {
  targetRef: RefObject<HTMLElement | null>;
  offline: boolean;
  modalOpen?: boolean;
  active?: boolean;
}

export interface ReviewFullscreenState {
  isFullscreen: boolean;
  toggleFullscreen: () => void;
  exitFullscreen: () => void;
}

function safeRequestFullscreen(element: HTMLElement): void {
  if (typeof element.requestFullscreen !== 'function') return;
  try {
    const pending = element.requestFullscreen();
    if (pending && typeof pending.catch === 'function') {
      pending.catch(() => {});
    }
  } catch {
    // Ignore synchronous fullscreen rejection so state stays synced to fullscreenchange.
  }
}

function safeExitFullscreen(): void {
  if (typeof document === 'undefined' || typeof document.exitFullscreen !== 'function') return;
  try {
    const pending = document.exitFullscreen();
    if (pending && typeof pending.catch === 'function') {
      pending.catch(() => {});
    }
  } catch {
    // Ignore synchronous exitFullscreen errors when not currently fullscreen.
  }
}

/** Tracks fullscreen state via document fullscreenchange and handles graceful exit guards. */
export function useReviewFullscreen({
  targetRef,
  offline,
  modalOpen = false,
  active = true,
}: UseReviewFullscreenOptions): ReviewFullscreenState {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const blocked = offline || modalOpen || !active;

  useEffect(() => {
    const sync = () => {
      const target = targetRef.current;
      setIsFullscreen(target !== null && document.fullscreenElement === target);
    };
    document.addEventListener('fullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
    };
  }, [targetRef]);

  useEffect(() => {
    if (!blocked) return;
    const target = targetRef.current;
    if (target !== null && document.fullscreenElement === target) {
      safeExitFullscreen();
    }
  }, [blocked, targetRef]);

  useEffect(() => {
    const target = targetRef.current;
    return () => {
      if (target !== null && document.fullscreenElement === target) {
        safeExitFullscreen();
      }
    };
  }, [targetRef]);

  const exitFullscreen = useCallback(() => {
    const target = targetRef.current;
    if (target !== null && document.fullscreenElement === target) {
      safeExitFullscreen();
    }
  }, [targetRef]);

  const toggleFullscreen = useCallback(() => {
    const target = targetRef.current;
    if (!target) return;
    if (document.fullscreenElement === target) {
      safeExitFullscreen();
      return;
    }
    if (blocked) return;
    safeRequestFullscreen(target);
  }, [blocked, targetRef]);

  return {
    isFullscreen,
    toggleFullscreen,
    exitFullscreen,
  };
}
