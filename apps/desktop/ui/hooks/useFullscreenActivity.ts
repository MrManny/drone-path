'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export const FULLSCREEN_INACTIVITY_MS = 2000;

export interface FullscreenActivityState {
  controlsHidden: boolean;
  markActivity: () => void;
  setFocusWithin: (focused: boolean) => void;
}

/** Auto-hides fullscreen overlay controls after 2 s of inactivity unless focused within. */
export function useFullscreenActivity(active: boolean): FullscreenActivityState {
  const [prevActive, setPrevActive] = useState(active);
  const [hidden, setHidden] = useState(false);
  const focusWithinRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  if (active !== prevActive) {
    setPrevActive(active);
    setHidden(false);
  }

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(() => {
    clearTimer();
    if (!active || focusWithinRef.current) return;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (!focusWithinRef.current) {
        setHidden(true);
      }
    }, FULLSCREEN_INACTIVITY_MS);
  }, [active, clearTimer]);

  const markActivity = useCallback(() => {
    if (!active) return;
    setHidden(false);
    scheduleHide();
  }, [active, scheduleHide]);

  const setFocusWithin = useCallback(
    (focused: boolean) => {
      focusWithinRef.current = focused;
      if (focused) {
        setHidden(false);
        clearTimer();
      } else if (active) {
        scheduleHide();
      }
    },
    [active, clearTimer, scheduleHide],
  );

  useEffect(() => {
    if (!active) {
      clearTimer();
      focusWithinRef.current = false;
      return;
    }
    scheduleHide();
    const onKeyDown = () => {
      markActivity();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      clearTimer();
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [active, clearTimer, markActivity, scheduleHide]);

  return {
    controlsHidden: active && hidden,
    markActivity,
    setFocusWithin,
  };
}
