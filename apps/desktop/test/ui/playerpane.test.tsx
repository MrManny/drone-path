// @vitest-environment jsdom
import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import type { Scene, SceneData } from 'drone-path-engine/renderer/scene';
import { PlayerPane } from '../../ui/components/PlayerPane.js';
import type { PlayerViewControls } from '../../ui/hooks/usePlayerView.js';
import type { FakeObserver } from './harness.js';
import { SESSION, installRafStub, installResizeObserverStub, pointer } from './harness.js';

const fakeScene = vi.hoisted((): Scene => ({
  setFrame: vi.fn(() => Promise.resolve()),
  relayout: vi.fn(),
  update: vi.fn(() => Promise.resolve()),
  ready: Promise.resolve(),
  dispose: vi.fn(),
}));

const mapIslandData = vi.hoisted((): { current: SceneData | null } => ({ current: null }));

vi.mock('../../ui/components/MapIsland.js', async () => {
  const { slotMapIslandMock } = await import('./harness.js');
  const mod = slotMapIslandMock(() => fakeScene);
  return {
    MapIsland: (props: { data: SceneData; onScene: (scene: Scene) => void }) => {
      mapIslandData.current = props.data;
      return mod.MapIsland(props);
    },
  };
});

vi.mock('../../ui/components/ReplayIsland.js', () => ({
  ReplayIsland: ({ onReady }: { onReady: (camera: object, buildings: object) => void }) => (
    <button type="button" onClick={() => onReady({}, { bounds: null, display: vi.fn() })}>
      Ready replay
    </button>
  ),
}));

let observers: FakeObserver[] = [];

beforeEach(() => {
  installRafStub();
  observers = installResizeObserverStub();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('PlayerPane', () => {
  it('renders PlayerStage, TransportBar, and TimelinePanel and registers player controls', () => {
    const controlsRef = createRef<PlayerViewControls | null>();
    const dispatch = vi.fn();
    const onOpenMapAppearance = vi.fn();
    const { unmount } = render(
      <PlayerPane
        session={SESSION}
        settings={DEFAULT_CONFIG}
        onSettingsChange={vi.fn()}
        notice={null}
        onOpenMapAppearance={onOpenMapAppearance}
        dispatch={dispatch}
        controlsRef={controlsRef}
      />,
    );

    expect(document.querySelector('.explorer-player')).not.toBeNull();
    expect(document.querySelector('.stage')).not.toBeNull();
    expect(document.querySelector('.transport')).not.toBeNull();
    expect(document.querySelector('.timeline')).not.toBeNull();
    expect(controlsRef.current).not.toBeNull();

    const stage = document.querySelector('.stage') as HTMLElement;
    expect(stage.classList.contains('stage-overlay')).toBe(false);
    act(() => {
      controlsRef.current?.swap();
    });
    expect(stage.classList.contains('stage-overlay')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(dispatch).toHaveBeenCalledWith({ type: 'togglePlay' });

    unmount();
    expect(controlsRef.current).toBeNull();
  });

  it('keeps map credits in the playback bar across 2D, 3D, and PiP layouts (#658)', () => {
    const controlsRef = createRef<PlayerViewControls | null>();
    render(
      <PlayerPane
        session={SESSION}
        settings={DEFAULT_CONFIG}
        onSettingsChange={vi.fn()}
        notice={null}
        onOpenMapAppearance={vi.fn()}
        dispatch={vi.fn()}
        controlsRef={controlsRef}
      />,
    );

    expect(mapIslandData.current?.attributionOnMap).toBe(false);
    const creditsBtn = screen.getByRole('button', { name: 'Map credits' });
    expect(screen.getByRole('link', { name: 'Imagery © Esri' })).toBeTruthy();

    fireEvent.click(creditsBtn);
    const popover2d = screen.getByRole('region', { name: 'Map credits' });
    expect(within(popover2d).getByRole('link', { name: 'Esri' })).toBeTruthy();
    fireEvent.click(creditsBtn);

    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    fireEvent.click(screen.getByText('Ready replay'));
    expect(screen.getByRole('link', { name: 'EOxCloudless by EOX' })).toBeTruthy();

    act(() => {
      controlsRef.current?.swap();
    });
    expect(screen.getByRole('button', { name: 'Picture in picture' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: 'Map credits' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'EOxCloudless by EOX' })).toBeTruthy();
  });

  it('preserves custom PiP position across split swaps and restores defaults on Reset PiP layout (#659)', () => {
    const controlsRef = createRef<PlayerViewControls | null>();
    render(
      <PlayerPane
        session={SESSION}
        settings={DEFAULT_CONFIG}
        onSettingsChange={vi.fn()}
        notice={null}
        onOpenMapAppearance={vi.fn()}
        dispatch={vi.fn()}
        controlsRef={controlsRef}
      />,
    );

    const videoPane = document.querySelector('.pane-video') as HTMLElement;
    vi.spyOn(videoPane, 'clientWidth', 'get').mockReturnValue(1200);
    vi.spyOn(videoPane, 'clientHeight', 'get').mockReturnValue(600);
    act(() => {
      controlsRef.current?.swap();
    });
    act(() => {
      for (const observer of observers) observer.cb([] as never, {} as never);
    });

    const card = screen.getByTestId('map-island').closest('.map-card') as HTMLElement;
    const defaultLeft = card.style.left;

    const moveHandle = screen.getByRole('group', { name: 'Move PiP map' });
    pointer('pointerdown', moveHandle, { clientX: 1000, clientY: 400, button: 0 });
    pointer('pointermove', window, { clientX: 850, clientY: 320 });
    pointer('pointerup', window);
    const movedLeft = card.style.left;
    expect(movedLeft).not.toBe(defaultLeft);

    act(() => {
      controlsRef.current?.swap();
    });
    act(() => {
      controlsRef.current?.swap();
    });
    expect((screen.getByTestId('map-island').closest('.map-card') as HTMLElement).style.left).toBe(movedLeft);

    fireEvent.click(screen.getByRole('button', { name: 'Reset PiP layout' }));
    expect((screen.getByTestId('map-island').closest('.map-card') as HTMLElement).style.left).toBe(defaultLeft);
  });

  it('plays video without a map pane, splitter, or map credits when session has no GPS (#684)', () => {
    const controlsRef = createRef<PlayerViewControls | null>();
    const dispatch = vi.fn();
    render(
      <PlayerPane
        session={{ ...SESSION, scene: null, bbox: null }}
        settings={DEFAULT_CONFIG}
        onSettingsChange={vi.fn()}
        notice={null}
        onOpenMapAppearance={vi.fn()}
        dispatch={dispatch}
        controlsRef={controlsRef}
      />,
    );

    expect(document.querySelector('.pane-video video')).not.toBeNull();
    expect(document.querySelector('.map-card')).toBeNull();
    expect(screen.queryByRole('separator', { name: 'Resize map pane' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Map credits' })).toBeNull();

    const playBtn = screen.getByRole<HTMLButtonElement>('button', { name: 'Play' });
    expect(playBtn.disabled).toBe(false);
    fireEvent.click(playBtn);
    expect(dispatch).toHaveBeenCalledWith({ type: 'togglePlay' });

    const stage = document.querySelector('.stage') as HTMLElement;
    act(() => {
      controlsRef.current?.swap();
    });
    expect(stage.classList.contains('stage-overlay')).toBe(false);
  });

  it('toggles the map pane open and closed from the transport bar and reopens in PiP on swap', () => {
    const controlsRef = createRef<PlayerViewControls | null>();
    const { container } = render(
      <PlayerPane
        session={SESSION}
        settings={DEFAULT_CONFIG}
        onSettingsChange={vi.fn()}
        notice={null}
        onOpenMapAppearance={vi.fn()}
        dispatch={vi.fn()}
        controlsRef={controlsRef}
      />,
    );

    const mapBtn = screen.getByRole('button', { name: 'Map' });
    const mapCard = container.querySelector('.map-card') as HTMLElement;
    expect(mapBtn.getAttribute('aria-pressed')).toBe('true');
    expect(mapCard.hidden).toBe(false);

    fireEvent.click(mapBtn);
    expect(mapBtn.getAttribute('aria-pressed')).toBe('false');
    expect(mapCard.hidden).toBe(true);
    expect(screen.queryByRole('separator')).toBeNull();

    act(() => {
      controlsRef.current?.swap();
    });
    expect(mapBtn.getAttribute('aria-pressed')).toBe('true');
    expect(mapCard.hidden).toBe(false);
    expect((container.querySelector('.stage') as HTMLElement).classList.contains('stage-overlay')).toBe(true);
  });
});
