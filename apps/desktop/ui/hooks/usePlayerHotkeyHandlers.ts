import type { Dispatch, RefObject, SetStateAction } from 'react';

import type { ReviewMapMode } from '../lib/layout.js';
import type { PlaybackActionHandlers } from './usePlayerHotkeys.js';
import type { PlayerViewControls } from './usePlayerView.js';

export function usePlayerHotkeyHandlers(
  controlsRef: RefObject<PlayerViewControls | null>,
  hasGps: boolean,
  setMapMode: Dispatch<SetStateAction<ReviewMapMode>>,
): Partial<PlaybackActionHandlers> {
  return {
    togglePlay: () => controlsRef.current?.togglePlay(),
    stepBy: (delta) => controlsRef.current?.stepBy(delta),
    scrubTo: (frame) => controlsRef.current?.scrubTo(frame),
    prevShot: () => controlsRef.current?.prevShot(),
    nextShot: () => controlsRef.current?.nextShot(),
    swap: hasGps ? () => setMapMode((m) => (m === 'pip' ? 'sidebar' : 'pip')) : undefined,
    cycleMapLayout: hasGps
      ? () => setMapMode((m) => (m === 'sidebar' ? 'pip' : m === 'pip' ? 'off' : 'sidebar'))
      : undefined,
    toggleFullscreen: () => controlsRef.current?.toggleFullscreen(),
    exitFullscreen: () => controlsRef.current?.exitFullscreen(),
    zoomStep: (delta) => {
      if (hasGps) controlsRef.current?.zoomStep(delta);
    },
  };
}
