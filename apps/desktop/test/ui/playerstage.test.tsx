// @vitest-environment jsdom
import { createRef, useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Scene, SceneData } from 'drone-path-engine/renderer/scene';
import { PlayerStage } from '../../ui/components/PlayerStage.js';
import type { FrameSource } from '../../ui/lib/framestore.js';
import type { PipRect } from '../../ui/lib/piplayout.js';
import { PIP_DEFAULT_MARGIN, PIP_DEFAULT_MAX_SIZE, PIP_MIN_HEIGHT, PIP_MIN_WIDTH } from '../../ui/lib/piplayout.js';
import type { FakeObserver } from './harness.js';
import { SESSION, installResizeObserverStub, pointer } from './harness.js';
import { mountDesktopStyles } from './stylesheet.js';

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

beforeEach(() => {
  observers = installResizeObserverStub();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const TELEMETRY_SCENE = {
  ...SESSION.scene,
  headingDeg: [135, 180],
  alt: [42.4, 55.0],
  speed: [11.2, 14.6],
} as unknown as SceneData;

const FRAME_ZERO: FrameSource = { get: () => 0, subscribe: () => () => {} };

function StageHarness({
  layout = 'split',
  mapOpen = true,
  initialWidth = null,
  initialPipRect = null,
  offline = false,
  ready = false,
  onTogglePlay,
  onOpenRecording,
  sceneData = SESSION.scene,
  showTelemetry,
  telemetryPlacement,
  frame,
}: {
  layout?: 'split' | 'overlay';
  mapOpen?: boolean;
  initialWidth?: number | null;
  initialPipRect?: PipRect | null;
  offline?: boolean;
  ready?: boolean;
  onTogglePlay?: () => void;
  onOpenRecording?: () => void;
  sceneData?: SceneData | null;
  showTelemetry?: boolean;
  telemetryPlacement?: 'outside' | 'footage' | 'map';
  frame?: FrameSource;
}) {
  const [railWidth, setRailWidth] = useState<number | null>(initialWidth);
  const [pipRect, setPipRect] = useState<PipRect | null>(initialPipRect);
  const videoRef = createRef<HTMLVideoElement>();
  return (
    <PlayerStage
      video={SESSION.video}
      offline={offline}
      ready={ready}
      fileName={SESSION.fileName}
      onOpenRecording={onOpenRecording}
      sceneData={sceneData}
      layout={layout}
      mapOpen={mapOpen}
      videoRef={videoRef}
      onScene={() => {}}
      onReplayFrame={() => {}}
      onPlayState={() => {}}
      onTogglePlay={onTogglePlay}
      notice={null}
      frame={frame}
      showTelemetry={showTelemetry}
      telemetryPlacement={telemetryPlacement}
      railWidth={railWidth}
      onRailWidthChange={setRailWidth}
      pipRect={pipRect}
      onPipRectChange={setPipRect}
    />
  );
}

function pipBox(element: HTMLElement): PipRect {
  return {
    x: Number.parseFloat(element.style.left),
    y: Number.parseFloat(element.style.top),
    width: Number.parseFloat(element.style.width),
    height: Number.parseFloat(element.style.height),
  };
}

describe('PlayerStage resizable map pane (#476)', () => {
  it('renders the accessible vertical separator in split view and hides it in overlay', () => {
    const { rerender } = render(<StageHarness layout="split" />);
    const sep = screen.getByRole('separator', { name: 'Resize map pane' });
    expect(sep.getAttribute('aria-orientation')).toBe('vertical');
    expect(sep.getAttribute('tabindex')).toBe('0');
    expect(sep.getAttribute('aria-valuemin')).toBe('280');
    expect(sep.getAttribute('aria-valuemax')).toBe('372');
    expect(sep.getAttribute('aria-valuenow')).toBe('280');

    rerender(<StageHarness layout="overlay" />);
    expect(screen.queryByRole('separator')).toBeNull();
  });

  it('hides the splitter and map card when mapOpen is false', () => {
    const { rerender, container } = render(<StageHarness layout="split" mapOpen />);
    expect(screen.getByRole('separator', { name: 'Resize map pane' })).toBeTruthy();
    const card = container.querySelector('.map-card') as HTMLElement;
    expect(card.hidden).toBe(false);

    rerender(<StageHarness layout="split" mapOpen={false} />);
    expect(screen.queryByRole('separator')).toBeNull();
    expect(card.hidden).toBe(true);
    expect(card.className).toContain('is-hidden');
  });

  it('resizes via keyboard arrows and Home/End within measured bounds', () => {
    render(<StageHarness layout="split" />);
    const stage = document.querySelector('.stage') as HTMLElement;
    vi.spyOn(stage, 'clientWidth', 'get').mockReturnValue(1600);
    act(() => {
      observers[0].cb([] as never, {} as never);
    });

    const sep = screen.getByRole('separator', { name: 'Resize map pane' });
    expect(sep.getAttribute('aria-valuemin')).toBe('372');
    expect(sep.getAttribute('aria-valuemax')).toBe('1192');
    expect(sep.getAttribute('aria-valuenow')).toBe('372');

    fireEvent.keyDown(sep, { key: 'ArrowLeft' });
    expect(sep.getAttribute('aria-valuenow')).toBe('388');
    fireEvent.keyDown(sep, { key: 'ArrowLeft', shiftKey: true });
    expect(sep.getAttribute('aria-valuenow')).toBe('436');
    fireEvent.keyDown(sep, { key: 'ArrowRight' });
    expect(sep.getAttribute('aria-valuenow')).toBe('420');
    fireEvent.keyDown(sep, { key: 'End' });
    expect(sep.getAttribute('aria-valuenow')).toBe('1192');
    fireEvent.keyDown(sep, { key: 'Home' });
    expect(sep.getAttribute('aria-valuenow')).toBe('372');
  });

  it('resizes via pointer dragging and cleans up on pointerup/pointercancel', () => {
    render(<StageHarness layout="split" />);
    const stage = document.querySelector('.stage') as HTMLElement;
    vi.spyOn(stage, 'clientWidth', 'get').mockReturnValue(1600);
    act(() => {
      observers[0].cb([] as never, {} as never);
    });

    const sep = screen.getByRole('separator', { name: 'Resize map pane' });
    pointer('pointerdown', sep, { clientX: 1200, button: 0 });
    expect(sep.className).toContain('dragging');
    pointer('pointermove', window, { clientX: 1050 });
    expect(sep.getAttribute('aria-valuenow')).toBe('522');
    pointer('pointercancel', window);
    expect(sep.className).not.toContain('dragging');
    pointer('pointermove', window, { clientX: 900 });
    expect(sep.getAttribute('aria-valuenow')).toBe('522');
  });

  it('fits to the current pane height on double-click and keeps pointer resizing available', () => {
    const { container } = render(<StageHarness />);
    const stage = container.querySelector<HTMLElement>('.stage')!;
    const pane = container.querySelector<HTMLElement>('.pane-video')!;
    const video = container.querySelector('video')!;
    vi.spyOn(stage, 'clientWidth', 'get').mockReturnValue(1600);
    const height = vi.spyOn(pane, 'clientHeight', 'get').mockReturnValue(576);
    vi.spyOn(video, 'videoWidth', 'get').mockReturnValue(1920);
    vi.spyOn(video, 'videoHeight', 'get').mockReturnValue(1080);
    fireEvent.loadedMetadata(video);
    act(() => {
      observers[0].cb([] as never, {} as never);
    });

    const sep = screen.getByRole('separator', { name: 'Resize map pane' });
    fireEvent.doubleClick(sep);
    expect(sep.getAttribute('aria-valuenow')).toBe('528');
    fireEvent.doubleClick(sep);
    expect(sep.getAttribute('aria-valuenow')).toBe('528');

    pointer('pointerdown', sep, { clientX: 1040, button: 0 });
    pointer('pointermove', window, { clientX: 1000 });
    pointer('pointerup', window);
    expect(sep.getAttribute('aria-valuenow')).toBe('568');

    height.mockReturnValue(540);
    fireEvent.doubleClick(sep);
    expect(sep.getAttribute('aria-valuenow')).toBe('592');
  });

  it('keeps the existing split when stage dimensions are unavailable', () => {
    render(<StageHarness initialWidth={340} />);
    const sep = screen.getByRole('separator', { name: 'Resize map pane' });
    fireEvent.doubleClick(sep);
    expect(sep.getAttribute('aria-valuenow')).toBe('340');
  });

  it('re-clamps custom width when the stage shrinks on ResizeObserver', () => {
    render(<StageHarness layout="split" initialWidth={900} />);
    const stage = document.querySelector('.stage') as HTMLElement;
    const widthSpy = vi.spyOn(stage, 'clientWidth', 'get').mockReturnValue(1600);
    act(() => {
      observers[0].cb([] as never, {} as never);
    });
    const sep = screen.getByRole('separator', { name: 'Resize map pane' });
    expect(sep.getAttribute('aria-valuenow')).toBe('900');

    widthSpy.mockReturnValue(1024);
    act(() => {
      observers[0].cb([] as never, {} as never);
    });
    expect(sep.getAttribute('aria-valuemin')).toBe('280');
    expect(sep.getAttribute('aria-valuemax')).toBe('616');
    expect(sep.getAttribute('aria-valuenow')).toBe('616');
  });
});

describe('PlayerStage movable and resizable PiP minimap (#659)', () => {
  function setupOverlay(width = 1400, height = 700) {
    render(<StageHarness layout="overlay" />);
    const videoPane = document.querySelector('.pane-video') as HTMLElement;
    const widthSpy = vi.spyOn(videoPane, 'clientWidth', 'get').mockReturnValue(width);
    const heightSpy = vi.spyOn(videoPane, 'clientHeight', 'get').mockReturnValue(height);
    act(() => {
      observers[observers.length - 1].cb([] as never, {} as never);
    });
    const card = screen.getByTestId('map-island').closest('.map-card') as HTMLElement;
    return { card, widthSpy, heightSpy };
  }

  it('exposes move, resize, and reset controls only in overlay layout', () => {
    const { rerender } = render(<StageHarness layout="split" />);
    expect(screen.queryByRole('group', { name: 'Move PiP map' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reset PiP layout' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Resize PiP map from left edge' })).toBeNull();

    rerender(<StageHarness layout="overlay" />);
    expect(screen.getByRole('group', { name: 'Move PiP map' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reset PiP layout' })).toBeTruthy();
    for (const label of [
      'Resize PiP map from top edge',
      'Resize PiP map from bottom edge',
      'Resize PiP map from left edge',
      'Resize PiP map from right edge',
      'Resize PiP map from top-left corner',
      'Resize PiP map from top-right corner',
      'Resize PiP map from bottom-left corner',
      'Resize PiP map from bottom-right corner',
    ]) {
      expect(screen.getByRole('group', { name: label })).toBeTruthy();
    }
  });

  it('moves via the move handle within bounds while dragging inside the map does not move it', () => {
    const { card } = setupOverlay(1400, 700);
    const initial = pipBox(card);
    expect(initial).toEqual({
      x: 1400 - PIP_DEFAULT_MAX_SIZE - PIP_DEFAULT_MARGIN,
      y: 700 - PIP_DEFAULT_MAX_SIZE - PIP_DEFAULT_MARGIN,
      width: PIP_DEFAULT_MAX_SIZE,
      height: PIP_DEFAULT_MAX_SIZE,
    });

    const moveHandle = screen.getByRole('group', { name: 'Move PiP map' });
    pointer('pointerdown', moveHandle, { clientX: 1200, clientY: 500, button: 0 });
    pointer('pointermove', window, { clientX: 1000, clientY: 380 });
    pointer('pointerup', window);

    const moved = pipBox(card);
    expect(moved).toEqual({
      x: initial.x - 200,
      y: initial.y - 120,
      width: initial.width,
      height: initial.height,
    });

    // Dragging inside the map surface must leave the PiP card in place.
    const island = screen.getByTestId('map-island');
    pointer('pointerdown', island, { clientX: 1050, clientY: 420, button: 0 });
    pointer('pointermove', window, { clientX: 900, clientY: 300 });
    pointer('pointerup', window);
    expect(pipBox(card)).toEqual(moved);

    // Dragging past the top-left edge clamps at (0, 0).
    pointer('pointerdown', moveHandle, { clientX: 1000, clientY: 380, button: 0 });
    pointer('pointermove', window, { clientX: -500, clientY: -500 });
    pointer('pointercancel', window);
    expect(pipBox(card)).toEqual({
      x: 0,
      y: 0,
      width: initial.width,
      height: initial.height,
    });
  });

  it('resizes along edges and corners, clamps to minimum size, keeps in view on shrink, and resets', () => {
    const { card, widthSpy, heightSpy } = setupOverlay(1400, 700);
    const defaultBox = pipBox(card);

    // Dragging the left edge expands only width.
    const leftEdge = screen.getByRole('group', { name: 'Resize PiP map from left edge' });
    pointer('pointerdown', leftEdge, { clientX: 1146, clientY: 550, button: 0 });
    pointer('pointermove', window, { clientX: 1046, clientY: 480 });
    pointer('pointerup', window);
    expect(pipBox(card)).toEqual({
      x: defaultBox.x - 100,
      y: defaultBox.y,
      width: defaultBox.width + 100,
      height: defaultBox.height,
    });

    // Dragging the top-left corner inward past minimum clamps at minimum width and height.
    const topLeft = screen.getByRole('group', { name: 'Resize PiP map from top-left corner' });
    pointer('pointerdown', topLeft, { clientX: 1046, clientY: 446, button: 0 });
    pointer('pointermove', window, { clientX: 1500, clientY: 900 });
    pointer('pointerup', window);
    expect(pipBox(card)).toEqual({
      x: defaultBox.x + defaultBox.width - PIP_MIN_WIDTH,
      y: defaultBox.y + defaultBox.height - PIP_MIN_HEIGHT,
      width: PIP_MIN_WIDTH,
      height: PIP_MIN_HEIGHT,
    });

    // Shrinking the video pane keeps the PiP minimap inside bounds.
    widthSpy.mockReturnValue(800);
    heightSpy.mockReturnValue(400);
    act(() => {
      observers[observers.length - 1].cb([] as never, {} as never);
    });
    const shrunk = pipBox(card);
    expect(shrunk.x + shrunk.width).toBeLessThanOrEqual(800);
    expect(shrunk.y + shrunk.height).toBeLessThanOrEqual(400);

    // Reset PiP layout restores the default position and size for the current pane.
    widthSpy.mockReturnValue(1400);
    heightSpy.mockReturnValue(700);
    act(() => {
      observers[observers.length - 1].cb([] as never, {} as never);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Reset PiP layout' }));
    expect(pipBox(card)).toEqual(defaultBox);
  });
});

describe('PlayerStage click-to-toggle playback (#926)', () => {
  it('invokes onTogglePlay on primary video click and ignores non-primary clicks', () => {
    const onTogglePlay = vi.fn();
    const { container } = render(<StageHarness ready onTogglePlay={onTogglePlay} />);
    const video = container.querySelector('video')!;

    expect(getComputedStyle(video).cursor).toBe('pointer');

    fireEvent.click(video);
    expect(onTogglePlay).toHaveBeenCalledTimes(1);

    fireEvent.click(video, { button: 1 });
    fireEvent.click(video, { button: 2 });
    expect(onTogglePlay).toHaveBeenCalledTimes(1);
  });

  it('guards click-to-toggle and uses default cursor until ready with a toggle handler', () => {
    const onTogglePlay = vi.fn();
    const { container, rerender } = render(<StageHarness ready={false} onTogglePlay={onTogglePlay} />);
    const video = container.querySelector('video')!;

    expect(getComputedStyle(video).cursor).toBe('default');
    fireEvent.click(video);
    expect(onTogglePlay).not.toHaveBeenCalled();

    rerender(<StageHarness ready />);
    expect(getComputedStyle(video).cursor).toBe('default');

    rerender(<StageHarness ready onTogglePlay={onTogglePlay} />);
    expect(getComputedStyle(video).cursor).toBe('pointer');
    fireEvent.click(video);
    expect(onTogglePlay).toHaveBeenCalledTimes(1);
  });

  it('keeps the offline placeholder card isolated and never renders a clickable video', () => {
    const onTogglePlay = vi.fn();
    const onOpenRecording = vi.fn();
    const { container } = render(
      <StageHarness offline ready onTogglePlay={onTogglePlay} onOpenRecording={onOpenRecording} />,
    );

    expect(container.querySelector('video')).toBeNull();
    const offlineHeading = screen.getByRole('heading', { name: 'Offline Metadata Mode' });
    fireEvent.click(offlineHeading);
    fireEvent.click(screen.getByRole('button', { name: 'Open local file…' }));

    expect(onOpenRecording).toHaveBeenCalledTimes(1);
    expect(onTogglePlay).not.toHaveBeenCalled();
  });

  it('lets telemetry HUD overlay clicks pass through to the video', () => {
    const onTogglePlay = vi.fn();
    const stylesheet = mountDesktopStyles();
    try {
      const { container } = render(
        <StageHarness
          ready
          onTogglePlay={onTogglePlay}
          sceneData={TELEMETRY_SCENE}
          showTelemetry
          telemetryPlacement="footage"
          frame={FRAME_ZERO}
        />,
      );

      const overlay = screen.getByRole('group', { name: 'Live telemetry' });
      expect(getComputedStyle(overlay).pointerEvents).toBe('none');

      const video = container.querySelector('video')!;
      fireEvent.click(video);
      expect(onTogglePlay).toHaveBeenCalledTimes(1);
    } finally {
      stylesheet.remove();
    }
  });

  it('isolates PiP map card clicks from video click-to-toggle', () => {
    const onTogglePlay = vi.fn();
    const { container } = render(
      <StageHarness layout="overlay" ready onTogglePlay={onTogglePlay} />,
    );

    fireEvent.click(screen.getByTestId('map-island'));
    fireEvent.click(screen.getByRole('group', { name: 'Move PiP map' }));
    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset PiP layout' }));
    expect(onTogglePlay).not.toHaveBeenCalled();

    const video = container.querySelector('video')!;
    fireEvent.click(video);
    expect(onTogglePlay).toHaveBeenCalledTimes(1);
  });
});
