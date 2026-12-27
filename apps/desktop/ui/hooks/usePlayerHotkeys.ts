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
  const resolve = (action: HotkeyAction): (() => void) | undefined => {
    const bind = <A extends unknown[]>(
      handler: ((...args: A) => void) | undefined,
      ...args: A
    ): (() => void) | undefined => handler && (() => handler(...args));
    switch (action.type) {
      case 'togglePlay':
        return handlers.togglePlay;
      case 'step':
        return bind(handlers.stepBy, action.frames);
      case 'jump':
        return bind(handlers.stepBy, framesForSeconds(fps, action.seconds));
      case 'seekStart':
        return bind(handlers.scrubTo, 0);
      case 'seekEnd':
        return bind(handlers.scrubTo, frames - 1);
      case 'prevShot':
        return handlers.prevShot;
      case 'nextShot':
        return handlers.nextShot;
      case 'swapView':
        return handlers.swap;
      case 'cycleMapLayout':
        return handlers.cycleMapLayout ?? handlers.swap;
      case 'toggleFullscreen':
        return handlers.toggleFullscreen;
      case 'exitFullscreen':
        return handlers.exitFullscreen;
      case 'openRecording':
        return handlers.openRecording;
      case 'closeOverlay':
        return handlers.closeOverlay;
      case 'zoomStep':
        return bind(handlers.zoomStep, action.delta);
    }
  };

  const dispatch = (action: HotkeyAction): void => {
    resolve(action)?.();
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
      const run = action === null ? undefined : resolve(action);
      if (run === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      run();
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
