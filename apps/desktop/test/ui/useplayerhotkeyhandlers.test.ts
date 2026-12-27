// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { usePlayerHotkeyHandlers } from '../../ui/hooks/usePlayerHotkeyHandlers.js';
import type { PlayerViewControls } from '../../ui/hooks/usePlayerView.js';
import type { ReviewMapMode } from '../../ui/lib/layout.js';

afterEach(cleanup);

function fakeControls(): PlayerViewControls {
  return {
    pause: vi.fn(),
    togglePlay: vi.fn(),
    stepBy: vi.fn(),
    scrubTo: vi.fn(),
    prevShot: vi.fn(),
    nextShot: vi.fn(),
    zoomStep: vi.fn(),
    toggleFullscreen: vi.fn(),
    exitFullscreen: vi.fn(),
  };
}

function mount(hasGps: boolean) {
  const controls = fakeControls();
  const setMapMode = vi.fn();
  const { result } = renderHook(() => usePlayerHotkeyHandlers({ current: controls }, hasGps, setMapMode));
  return { controls, setMapMode, handlers: result.current };
}

function nextMapMode(setMapMode: ReturnType<typeof vi.fn>, from: ReviewMapMode): ReviewMapMode {
  const update = setMapMode.mock.calls[0][0] as (mode: ReviewMapMode) => ReviewMapMode;
  return update(from);
}

describe('usePlayerHotkeyHandlers', () => {
  it('forwards playback hotkeys to the current player controls', () => {
    const { controls, handlers } = mount(true);
    handlers.togglePlay?.();
    handlers.stepBy?.(-1);
    handlers.scrubTo?.(12);
    handlers.prevShot?.();
    handlers.nextShot?.();
    handlers.toggleFullscreen?.();
    handlers.exitFullscreen?.();
    handlers.zoomStep?.(1);
    expect(controls.togglePlay).toHaveBeenCalledTimes(1);
    expect(controls.stepBy).toHaveBeenCalledWith(-1);
    expect(controls.scrubTo).toHaveBeenCalledWith(12);
    expect(controls.prevShot).toHaveBeenCalledTimes(1);
    expect(controls.nextShot).toHaveBeenCalledTimes(1);
    expect(controls.toggleFullscreen).toHaveBeenCalledTimes(1);
    expect(controls.exitFullscreen).toHaveBeenCalledTimes(1);
    expect(controls.zoomStep).toHaveBeenCalledWith(1);
  });

  it.each<{ from: ReviewMapMode; to: ReviewMapMode }>([
    { from: 'pip', to: 'sidebar' },
    { from: 'sidebar', to: 'pip' },
    { from: 'off', to: 'pip' },
  ])('swaps the map from $from to $to', ({ from, to }) => {
    const { setMapMode, handlers } = mount(true);
    handlers.swap?.();
    expect(nextMapMode(setMapMode, from)).toBe(to);
  });

  it.each<{ from: ReviewMapMode; to: ReviewMapMode }>([
    { from: 'sidebar', to: 'pip' },
    { from: 'pip', to: 'off' },
    { from: 'off', to: 'sidebar' },
  ])('cycles the map layout from $from to $to', ({ from, to }) => {
    const { setMapMode, handlers } = mount(true);
    handlers.cycleMapLayout?.();
    expect(nextMapMode(setMapMode, from)).toBe(to);
  });

  it('drops map hotkeys for a recording without GPS', () => {
    const { controls, handlers } = mount(false);
    handlers.zoomStep?.(1);
    expect(handlers.swap).toBeUndefined();
    expect(handlers.cycleMapLayout).toBeUndefined();
    expect(controls.zoomStep).not.toHaveBeenCalled();
  });
});
