'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';

import { framesForSeconds } from 'drone-path-core/frametime';
import type { HotkeyAction, HotkeySession } from '../lib/hotkeys.js';
import { INITIAL_SESSION, mapKey } from '../lib/hotkeys.js';

export interface ShellActionHandlers {
  openRecording: () => void;
  closeOverlay: () => void;
}

export interface PlaybackActionHandlers {
  togglePlay: () => void;
  stepBy: (deltaFrames: number) => void;
  scrubTo: (i: number) => void;
  prevShot?: () => void;
  nextShot?: () => void;
  swap: () => void;
  cycleMapLayout?: () => void;
  toggleFullscreen?: () => void;
  exitFullscreen?: () => void;
  zoomStep: (delta: 1 | -1) => void;
}

export type PlayerActionHandlers = ShellActionHandlers & PlaybackActionHandlers;
export type HotkeyHandlers = ShellActionHandlers & Partial<PlaybackActionHandlers>;

export interface PlayerActionContext {
  modalOpen: boolean;
  menuOpen: boolean;
  fullscreen?: boolean;
  fps?: number;
  frames?: number;
}

export function usePlayerHotkeys(
  handlers: HotkeyHandlers,
  ctx: PlayerActionContext,
): (action: HotkeyAction) => void {
  const fps = ctx.fps ?? 0;
  const frames = ctx.frames ?? 0;
  const dispatch = (action: HotkeyAction): void => {
    switch (action.type) {
      case 'togglePlay':
        handlers.togglePlay?.();
        return;
      case 'step':
        handlers.stepBy?.(action.frames);
        return;
      case 'jump':
        handlers.stepBy?.(framesForSeconds(fps, action.seconds));
        return;
      case 'seekStart':
        handlers.scrubTo?.(0);
        return;
      case 'seekEnd':
        handlers.scrubTo?.(frames - 1);
        return;
      case 'prevShot':
        handlers.prevShot?.();
        return;
      case 'nextShot':
        handlers.nextShot?.();
        return;
      case 'swapView':
        handlers.swap?.();
        return;
      case 'cycleMapLayout':
        (handlers.cycleMapLayout ?? handlers.swap)?.();
        return;
      case 'toggleFullscreen':
        handlers.toggleFullscreen?.();
        return;
      case 'exitFullscreen':
        handlers.exitFullscreen?.();
        return;
      case 'openRecording':
        handlers.openRecording();
        return;
      case 'closeOverlay':
        handlers.closeOverlay();
        return;
      case 'zoomStep':
        handlers.zoomStep?.(action.delta);
        return;
    }
  };

  const hasHandlerFor = (action: HotkeyAction): boolean => {
    switch (action.type) {
      case 'togglePlay':
        return Boolean(handlers.togglePlay);
      case 'step':
      case 'jump':
        return Boolean(handlers.stepBy);
      case 'seekStart':
      case 'seekEnd':
        return Boolean(handlers.scrubTo);
      case 'prevShot':
        return Boolean(handlers.prevShot);
      case 'nextShot':
        return Boolean(handlers.nextShot);
      case 'swapView':
        return Boolean(handlers.swap);
      case 'cycleMapLayout':
        return Boolean(handlers.cycleMapLayout ?? handlers.swap);
      case 'toggleFullscreen':
        return Boolean(handlers.toggleFullscreen);
      case 'exitFullscreen':
        return Boolean(handlers.exitFullscreen);
      case 'zoomStep':
        return Boolean(handlers.zoomStep);
      case 'openRecording':
      case 'closeOverlay':
        return true;
    }
  };

  const hotkeyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  const sessionRef = useRef<HotkeySession>(INITIAL_SESSION);
  useLayoutEffect(() => {
    hotkeyHandlerRef.current = (e: KeyboardEvent): void => {
      const fullscreen =
        ctx.fullscreen ?? (typeof document !== 'undefined' && document.fullscreenElement !== null);
      const { action, session } = mapKey(
        e,
        { modalOpen: ctx.modalOpen, menuOpen: ctx.menuOpen, fullscreen },
        sessionRef.current,
      );
      sessionRef.current = session;
      if (action === null || !hasHandlerFor(action)) return;
      e.preventDefault();
      e.stopPropagation();
      dispatch(action);
    };
  });

  // Capture phase so claimed keys win over the map's keyboard pan/zoom; keys
  // this player does not claim still reach whatever holds focus.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => hotkeyHandlerRef.current(e);
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, []);

  return dispatch;
}
