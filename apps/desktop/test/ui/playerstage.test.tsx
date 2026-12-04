// @vitest-environment jsdom
import { createRef, useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Scene } from 'drone-path-engine/renderer/scene';
import { PlayerStage } from '../../ui/components/PlayerStage.js';
import type { FakeObserver } from './harness.js';
import { SESSION, installResizeObserverStub, pointer } from './harness.js';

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

function StageHarness({
  layout = 'split',
  initialWidth = null,
}: {
  layout?: 'split' | 'overlay';
  initialWidth?: number | null;
}) {
  const [railWidth, setRailWidth] = useState<number | null>(initialWidth);
  const videoRef = createRef<HTMLVideoElement>();
  return (
    <PlayerStage
      video={SESSION.video}
      sceneData={SESSION.scene}
      layout={layout}
      onSwapLayout={() => {}}
      videoRef={videoRef}
      onScene={() => {}}
      onReplayFrame={() => {}}
      onPlayState={() => {}}
      notice={null}
      railWidth={railWidth}
      onRailWidthChange={setRailWidth}
    />
  );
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
