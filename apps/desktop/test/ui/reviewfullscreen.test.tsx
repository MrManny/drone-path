// @vitest-environment jsdom
import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import type { Scene } from 'drone-path-engine/renderer/scene';
import { PlayerPane } from '../../ui/components/PlayerPane.js';
import type { PlayerPaneProps } from '../../ui/components/PlayerPane.js';
import { usePlayerHotkeys } from '../../ui/hooks/usePlayerHotkeys.js';
import type { PlayerViewControls } from '../../ui/hooks/usePlayerView.js';
import { FULLSCREEN_INACTIVITY_MS } from '../../ui/hooks/useFullscreenActivity.js';
import type { FakeObserver } from './harness.js';
import { SESSION, installRafStub, installResizeObserverStub, pointer } from './harness.js';

const fakeScene = vi.hoisted((): Scene => ({
  setFrame: vi.fn(() => Promise.resolve()),
  relayout: vi.fn(),
  update: vi.fn(() => Promise.resolve()),
  ready: Promise.resolve(),
  dispose: vi.fn(),
}));

vi.mock('../../ui/components/MapIsland.js', async () => {
  const { slotMapIslandMock } = await import('./harness.js');
  return slotMapIslandMock(() => fakeScene);
});

let observers: FakeObserver[] = [];

function setFullscreenElement(el: Element | null): void {
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    value: el,
  });
  act(() => {
    document.dispatchEvent(new Event('fullscreenchange'));
  });
}

function PlayerFullscreenHarness(overrides: Partial<PlayerPaneProps> = {}) {
  const controlsRef = createRef<PlayerViewControls | null>();
  const modalOpen = overrides.modalOpen ?? false;
  const dispatch = usePlayerHotkeys(
    {
      togglePlay: () => controlsRef.current?.togglePlay(),
      stepBy: (delta) => controlsRef.current?.stepBy(delta),
      scrubTo: (frame) => controlsRef.current?.scrubTo(frame),
      swap: () => {},
      zoomStep: () => {},
      toggleFullscreen: () => controlsRef.current?.toggleFullscreen(),
      exitFullscreen: () => controlsRef.current?.exitFullscreen(),
      openRecording: () => {},
      closeOverlay: () => {},
    },
    {
      modalOpen,
      menuOpen: false,
      fps: SESSION.video.fps,
      frames: SESSION.video.frames,
    },
  );

  return (
    <PlayerPane
      mapMode="sidebar"
      session={SESSION}
      settings={DEFAULT_CONFIG}
      onSettingsChange={vi.fn()}
      showTelemetry
      telemetryPlacement="footage"
      notice={null}
      dispatch={dispatch}
      controlsRef={controlsRef}
      {...overrides}
    />
  );
}

beforeEach(() => {
  installRafStub();
  observers = installResizeObserverStub();
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    value: null,
  });
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    value: null,
  });
});

describe('Review fullscreen playback (#927)', () => {
  it('targets .review-video-frame, syncs TransportBar via fullscreenchange, keeps telemetry HUD visible, and exits on Esc', () => {
    render(<PlayerFullscreenHarness />);

    const frame = document.querySelector('.review-video-frame') as HTMLElement;
    const requestFullscreen = vi.fn(() => {
      setFullscreenElement(frame);
      return Promise.resolve();
    });
    const exitFullscreen = vi.fn(() => {
      setFullscreenElement(null);
      return Promise.resolve();
    });
    frame.requestFullscreen = requestFullscreen;
    document.exitFullscreen = exitFullscreen;

    const transport = document.querySelector('.transport') as HTMLElement;
    const enterBtn = within(transport).getByRole('button', { name: 'Enter fullscreen' });
    fireEvent.click(enterBtn);
    expect(requestFullscreen).toHaveBeenCalledTimes(1);

    // Button icon, aria-label, and title update via fullscreenchange, and floating bar appears.
    const exitBtn = within(transport).getByRole('button', { name: 'Exit fullscreen' });
    expect(exitBtn.getAttribute('title')).toBe('Exit fullscreen (Esc / F11)');
    const floating = screen.getByRole('region', { name: 'Fullscreen playback controls' });
    expect(frame.contains(floating)).toBe(true);
    expect(screen.queryByText(/Esc to exit/i)).toBeNull();

    // Live telemetry HUD stays inside .review-video-frame while fullscreen.
    const hud = within(frame).getByRole('group', { name: 'Live telemetry' });
    expect(frame.contains(hud)).toBe(true);

    // Pressing Escape exits fullscreen via exitFullscreen and resets the UI cleanly.
    const escEvent = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(escEvent);
    });
    expect(escEvent.defaultPrevented).toBe(true);
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    expect(within(transport).getByRole('button', { name: 'Enter fullscreen' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Fullscreen playback controls' })).toBeNull();
  });

  it('toggles fullscreen via F11 with preventDefault outside modals/text inputs', () => {
    render(<PlayerFullscreenHarness />);

    const frame = document.querySelector('.review-video-frame') as HTMLElement;
    frame.requestFullscreen = vi.fn(() => {
      setFullscreenElement(frame);
      return Promise.resolve();
    });
    document.exitFullscreen = vi.fn(() => {
      setFullscreenElement(null);
      return Promise.resolve();
    });

    const enterEvent = new KeyboardEvent('keydown', { key: 'F11', bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(enterEvent);
    });
    expect(enterEvent.defaultPrevented).toBe(true);
    expect(frame.requestFullscreen).toHaveBeenCalledTimes(1);

    const exitEvent = new KeyboardEvent('keydown', { key: 'F11', bubbles: true, cancelable: true });
    act(() => {
      window.dispatchEvent(exitEvent);
    });
    expect(exitEvent.defaultPrevented).toBe(true);
    expect(document.exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('catches rejected requestFullscreen and exitFullscreen promises without stale state', async () => {
    render(<PlayerFullscreenHarness />);
    const frame = document.querySelector('.review-video-frame') as HTMLElement;
    frame.requestFullscreen = vi.fn(() => Promise.reject(new Error('denied')));
    document.exitFullscreen = vi.fn(() => Promise.reject(new Error('exit failed')));

    const transport = document.querySelector('.transport') as HTMLElement;
    fireEvent.click(within(transport).getByRole('button', { name: 'Enter fullscreen' }));
    await act(async () => {
      await Promise.resolve();
    });

    // No fullscreenchange fired, so UI remains in non-fullscreen state.
    expect(within(transport).getByRole('button', { name: 'Enter fullscreen' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Fullscreen playback controls' })).toBeNull();

    // Simulate active fullscreen then rejected exitFullscreen.
    setFullscreenElement(frame);
    fireEvent.click(within(transport).getByRole('button', { name: 'Exit fullscreen' }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(within(transport).getByRole('button', { name: 'Exit fullscreen' })).toBeTruthy();
  });

  it('auto-hides floating controls after 2 s of inactivity, reveals on activity, and stays visible on focus-within', () => {
    vi.useFakeTimers();
    render(<PlayerFullscreenHarness />);

    const frame = document.querySelector('.review-video-frame') as HTMLElement;
    setFullscreenElement(frame);

    const floating = screen.getByRole('region', { name: 'Fullscreen playback controls' });
    expect(floating.getAttribute('data-hidden')).toBe('false');

    // Still visible just before 2 s, hidden at 2 s.
    act(() => {
      vi.advanceTimersByTime(FULLSCREEN_INACTIVITY_MS - 100);
    });
    expect(floating.getAttribute('data-hidden')).toBe('false');

    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(floating.getAttribute('data-hidden')).toBe('true');

    // Pointer movement reveals immediately and restarts the 2 s timer.
    pointer('pointermove', frame, { clientX: 100, clientY: 100 });
    expect(floating.getAttribute('data-hidden')).toBe('false');

    act(() => {
      vi.advanceTimersByTime(FULLSCREEN_INACTIVITY_MS);
    });
    expect(floating.getAttribute('data-hidden')).toBe('true');

    // Click/tap reveals immediately.
    pointer('pointerdown', frame, { clientX: 120, clientY: 120, button: 0 });
    expect(floating.getAttribute('data-hidden')).toBe('false');

    act(() => {
      vi.advanceTimersByTime(FULLSCREEN_INACTIVITY_MS);
    });
    expect(floating.getAttribute('data-hidden')).toBe('true');

    // Keyboard interaction reveals immediately.
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    });
    expect(floating.getAttribute('data-hidden')).toBe('false');

    // Focus inside floating bar keeps it visible past 2 s; hides 2 s after focus leaves.
    const playBtn = within(floating).getByRole('button', { name: 'Play' });
    fireEvent.focus(playBtn);
    act(() => {
      vi.advanceTimersByTime(FULLSCREEN_INACTIVITY_MS * 2);
    });
    expect(floating.getAttribute('data-hidden')).toBe('false');

    fireEvent.blur(playBtn, { relatedTarget: document.body });
    act(() => {
      vi.advanceTimersByTime(FULLSCREEN_INACTIVITY_MS);
    });
    expect(floating.getAttribute('data-hidden')).toBe('true');
  });

  it('exits fullscreen gracefully if the recording becomes offline or a modal dialog opens', async () => {
    const exitFullscreen = vi.fn(() => {
      queueMicrotask(() => setFullscreenElement(null));
      return Promise.resolve();
    });
    document.exitFullscreen = exitFullscreen;

    const { rerender } = render(<PlayerFullscreenHarness />);
    const frame = document.querySelector('.review-video-frame') as HTMLElement;
    setFullscreenElement(frame);

    // Opening a modal dialog exits fullscreen.
    rerender(<PlayerFullscreenHarness modalOpen />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(exitFullscreen).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('region', { name: 'Fullscreen playback controls' })).toBeNull();

    // Going offline exits fullscreen and disables the fullscreen button.
    rerender(<PlayerFullscreenHarness modalOpen={false} />);
    setFullscreenElement(frame);
    rerender(<PlayerFullscreenHarness session={{ ...SESSION, offline: true }} />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(exitFullscreen).toHaveBeenCalledTimes(2);
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Enter fullscreen' }).disabled,
    ).toBe(true);
  });

  it('preserves split-rail width and PiP geometry across fullscreen enter and exit', () => {
    const { rerender } = render(<PlayerFullscreenHarness mapMode="sidebar" />);

    const stage = document.querySelector('.stage') as HTMLElement;
    vi.spyOn(stage, 'clientWidth', 'get').mockReturnValue(1600);
    act(() => {
      observers[0].cb([] as never, {} as never);
    });
    const sep = screen.getByRole('separator', { name: 'Resize map pane' });
    fireEvent.keyDown(sep, { key: 'ArrowLeft', shiftKey: true });
    const customWidth = sep.getAttribute('aria-valuenow');
    expect(customWidth).toBe('420');

    const frame = document.querySelector('.review-video-frame') as HTMLElement;
    setFullscreenElement(frame);
    setFullscreenElement(null);
    expect(screen.getByRole('separator', { name: 'Resize map pane' }).getAttribute('aria-valuenow')).toBe(
      customWidth,
    );

    // Verify PiP geometry is preserved across fullscreen enter/exit.
    rerender(<PlayerFullscreenHarness mapMode="pip" />);
    const videoPane = document.querySelector('.pane-video') as HTMLElement;
    vi.spyOn(videoPane, 'clientWidth', 'get').mockReturnValue(1200);
    vi.spyOn(videoPane, 'clientHeight', 'get').mockReturnValue(600);
    act(() => {
      for (const observer of observers) observer.cb([] as never, {} as never);
    });
    const card = screen.getByTestId('map-island').closest('.map-card') as HTMLElement;
    const moveHandle = screen.getByRole('group', { name: 'Move PiP map' });
    pointer('pointerdown', moveHandle, { clientX: 1000, clientY: 400, button: 0 });
    pointer('pointermove', window, { clientX: 850, clientY: 320 });
    pointer('pointerup', window);
    const movedLeft = card.style.left;
    const movedTop = card.style.top;

    setFullscreenElement(frame);
    setFullscreenElement(null);
    const restoredCard = screen.getByTestId('map-island').closest('.map-card') as HTMLElement;
    expect(restoredCard.style.left).toBe(movedLeft);
    expect(restoredCard.style.top).toBe(movedTop);
  });
});
