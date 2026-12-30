// @vitest-environment jsdom
import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import type { Scene, SceneData } from 'drone-path-engine/renderer/scene';
import type { ArchivePointFramingSample } from '../../shared/ipc.js';
import { PlayerPane } from '../../ui/components/PlayerPane.js';
import type { PlayerPaneProps } from '../../ui/components/PlayerPane.js';
import type { PlayerViewControls } from '../../ui/hooks/usePlayerView.js';
import type { FakeObserver } from './harness.js';
import { SESSION, installBridge, installRafStub, installResizeObserverStub, pointer } from './harness.js';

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
    const player = (mapMode: PlayerPaneProps['mapMode']) => (
      <PlayerPane
        mapMode={mapMode}
        session={SESSION}
        settings={DEFAULT_CONFIG}
        onSettingsChange={vi.fn()}
        notice={null}
        dispatch={dispatch}
        controlsRef={controlsRef}
      />
    );
    const { unmount, rerender } = render(player('sidebar'));

    expect(document.querySelector('.explorer-player')).not.toBeNull();
    expect(document.querySelector('.stage')).not.toBeNull();
    expect(document.querySelector('.transport')).not.toBeNull();
    expect(document.querySelector('.timeline')).not.toBeNull();
    expect(controlsRef.current).not.toBeNull();

    const stage = document.querySelector('.stage') as HTMLElement;
    expect(stage.classList.contains('stage-overlay')).toBe(false);
    rerender(player('pip'));
    expect(stage.classList.contains('stage-overlay')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(dispatch).toHaveBeenCalledWith({ type: 'togglePlay' });

    unmount();
    expect(controlsRef.current).toBeNull();
  });

  it.for([
    { limit: 'maximum', zoom: 19, name: 'Zoom in', notice: 'Already zoomed all the way in' },
    { limit: 'minimum', zoom: 2, name: 'Zoom out', notice: 'Already zoomed all the way out' },
  ])('announces a refused step at the $limit zoom', ({ zoom, name, notice }) => {
    const onSettingsChange = vi.fn();
    render(
      <PlayerPane
        mapMode="sidebar"
        session={{ ...SESSION, scene: { ...SESSION.scene, zoom } }}
        settings={{ ...DEFAULT_CONFIG, zoom }}
        onSettingsChange={onSettingsChange}
        notice={null}
        dispatch={vi.fn()}
        controlsRef={createRef<PlayerViewControls | null>()}
      />,
    );

    const stepper = screen.getByRole('group', { name: 'Zoom level' });
    fireEvent.click(within(stepper).getByRole('button', { name }));
    expect(onSettingsChange).not.toHaveBeenCalled();
    expect(screen.getByText(notice).getAttribute('role')).toBe('status');
  });

  it('keeps map credits in the playback bar across 2D, 3D, and PiP layouts (#658)', () => {
    const controlsRef = createRef<PlayerViewControls | null>();
    const player = (mapMode: PlayerPaneProps['mapMode']) => (
      <PlayerPane
        mapMode={mapMode}
        session={SESSION}
        settings={DEFAULT_CONFIG}
        onSettingsChange={vi.fn()}
        notice={null}
        dispatch={vi.fn()}
        controlsRef={controlsRef}
      />
    );
    const { rerender } = render(player('sidebar'));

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

    rerender(player('pip'));
    expect(screen.getByRole('group', { name: 'Move PiP map' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Map credits' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'EOxCloudless by EOX' })).toBeTruthy();
  });

  it('preserves custom PiP position across split swaps and restores defaults on Reset PiP layout (#659)', () => {
    const controlsRef = createRef<PlayerViewControls | null>();
    const player = (mapMode: PlayerPaneProps['mapMode']) => (
      <PlayerPane
        mapMode={mapMode}
        session={SESSION}
        settings={DEFAULT_CONFIG}
        onSettingsChange={vi.fn()}
        notice={null}
        dispatch={vi.fn()}
        controlsRef={controlsRef}
      />
    );
    const { rerender } = render(player('sidebar'));

    const videoPane = document.querySelector('.pane-video') as HTMLElement;
    vi.spyOn(videoPane, 'clientWidth', 'get').mockReturnValue(1200);
    vi.spyOn(videoPane, 'clientHeight', 'get').mockReturnValue(600);
    rerender(player('pip'));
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

    rerender(player('sidebar'));
    rerender(player('pip'));
    expect((screen.getByTestId('map-island').closest('.map-card') as HTMLElement).style.left).toBe(movedLeft);

    fireEvent.click(screen.getByRole('button', { name: 'Reset PiP layout' }));
    expect((screen.getByTestId('map-island').closest('.map-card') as HTMLElement).style.left).toBe(defaultLeft);
  });

  it('plays video without a map pane, splitter, or map credits when session has no GPS (#684)', () => {
    const controlsRef = createRef<PlayerViewControls | null>();
    const dispatch = vi.fn();
    const player = (mapMode: PlayerPaneProps['mapMode']) => (
      <PlayerPane
        mapMode={mapMode}
        session={{ ...SESSION, scene: null, bbox: null }}
        settings={DEFAULT_CONFIG}
        onSettingsChange={vi.fn()}
        notice={null}
        dispatch={dispatch}
        controlsRef={controlsRef}
      />
    );
    render(player('pip'));

    expect(document.querySelector('.pane-video video')).not.toBeNull();
    expect(document.querySelector('.map-card')).toBeNull();
    expect(screen.queryByRole('separator', { name: 'Resize map pane' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Map credits' })).toBeNull();

    const playBtn = screen.getByRole<HTMLButtonElement>('button', { name: 'Play' });
    expect(playBtn.disabled).toBe(false);
    fireEvent.click(playBtn);
    expect(dispatch).toHaveBeenCalledWith({ type: 'togglePlay' });

    const stage = document.querySelector('.stage') as HTMLElement;

    expect(stage.classList.contains('stage-overlay')).toBe(false);
  });

  it('preserves referencePoint, drops stale readArchivePointFraming responses, and stays paused when switching shots', async () => {
    const controlsRef = createRef<PlayerViewControls | null>();
    let resolveFirst!: (samples: ArchivePointFramingSample[]) => void;
    let resolveSecond!: (samples: ArchivePointFramingSample[]) => void;
    const readArchivePointFraming = vi.fn()
      .mockImplementationOnce(() => new Promise<ArchivePointFramingSample[]>((r) => { resolveFirst = r; }))
      .mockImplementationOnce(() => new Promise<ArchivePointFramingSample[]>((r) => { resolveSecond = r; }));
    installBridge({ readArchivePointFraming });

    try {
      const { rerender } = render(
        <PlayerPane
          key={1}
          mapMode="sidebar"
          session={SESSION}
          settings={DEFAULT_CONFIG}
          onSettingsChange={vi.fn()}
          initialSeekSec={1}
          referencePoint={{ lat: 46.61, lon: 14.26 }}
          highlightRange={{ startSec: 1, endSec: 2 }}
          notice={null}
          dispatch={vi.fn()}
          controlsRef={controlsRef}
        />,
      );
      expect(mapIslandData.current?.referencePoint).toEqual({ lat: 46.61, lon: 14.26 });

      // Simulate playback running before opening a different shot.
      const video1 = document.querySelector<HTMLVideoElement>('.pane-video video')!;
      fireEvent.play(video1);
      expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy();

      rerender(
        <PlayerPane
          key={2}
          mapMode="sidebar"
          session={{ ...SESSION, filePath: '/clips/second.mp4', video: { ...SESSION.video, src: '/video-2' } }}
          settings={DEFAULT_CONFIG}
          onSettingsChange={vi.fn()}
          initialSeekSec={2}
          referencePoint={{ lat: 46.62, lon: 14.27 }}
          highlightRange={{ startSec: 1.5, endSec: 2.5 }}
          notice={null}
          dispatch={vi.fn()}
          controlsRef={controlsRef}
        />,
      );

      // Opening a new shot resets playback to paused.
      expect(screen.getByRole('button', { name: 'Play' })).toBeTruthy();
      expect(mapIslandData.current?.referencePoint).toEqual({ lat: 46.62, lon: 14.27 });

      // Stale framing response from the first point must be ignored.
      await act(async () => {
        resolveFirst([{ tSec: 0, inFrame: true, x: 0.9, y: 0.9, centerDistancePct: 90 }]);
      });
      expect(screen.queryByRole('group', { name: 'Distance from frame center' })).toBeNull();

      await act(async () => {
        resolveSecond([{ tSec: 1.5, inFrame: true, x: 0.1, y: -0.1, centerDistancePct: 12 }]);
      });
      expect(await screen.findByRole('group', { name: 'Distance from frame center' })).toBeTruthy();
    } finally {
      delete window.dronepath;
    }
  });

  it('switches between Map, Shots, and Studio in the unified right rail and collapses/expands via the layout menu (#1057)', () => {
    const onChangeMapMode = vi.fn();
    render(
      <PlayerPane
        mapMode="sidebar"
        onChangeMapMode={onChangeMapMode}
        session={SESSION}
        settings={DEFAULT_CONFIG}
        onSettingsChange={vi.fn()}
        notice={null}
        dispatch={vi.fn()}
        controlsRef={createRef<PlayerViewControls | null>()}
      />,
    );

    const rail = screen.getByRole('region', { name: 'Player companion rail' });
    const mapTab = within(rail).getByRole('tab', { name: 'Map' });
    const shotsTab = within(rail).getByRole('tab', { name: 'Shots' });
    const studioTab = within(rail).getByRole('tab', { name: 'Studio' });

    // Opens to Map by default when GPS is present in sidebar layout.
    expect(mapTab.getAttribute('aria-selected')).toBe('true');
    expect(shotsTab.getAttribute('aria-selected')).toBe('false');
    expect(studioTab.getAttribute('aria-selected')).toBe('false');
    expect(screen.queryByRole('complementary', { name: 'Player inspector' })).toBeNull();

    // Clicking Studio switches the rail to Map Studio.
    fireEvent.click(studioTab);
    expect(studioTab.getAttribute('aria-selected')).toBe('true');
    expect(mapTab.getAttribute('aria-selected')).toBe('false');
    expect(screen.getByRole('complementary', { name: 'Player inspector' })).toBeTruthy();

    // Clicking Shots switches to Shots without collapsing.
    fireEvent.click(shotsTab);
    expect(shotsTab.getAttribute('aria-selected')).toBe('true');
    expect(studioTab.getAttribute('aria-selected')).toBe('false');

    // Clicking Map returns to the Map view.
    fireEvent.click(mapTab);
    expect(mapTab.getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('complementary', { name: 'Player inspector' })).toBeNull();

    // Panel layout menu switches to PiP or hides the panel.
    fireEvent.click(within(rail).getByRole('button', { name: 'Panel layout' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Picture-in-picture' }));
    expect(onChangeMapMode).toHaveBeenLastCalledWith('pip');

    fireEvent.click(within(rail).getByRole('button', { name: 'Panel layout' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Hide panel' }));
    expect(onChangeMapMode).toHaveBeenLastCalledWith('off');
    expect(screen.queryByRole('region', { name: 'Player companion rail' })).toBeNull();

    // Collapsed rail exposes a restore button.
    fireEvent.click(screen.getByRole('button', { name: 'Show side panel' }));
    expect(screen.getByRole('region', { name: 'Player companion rail' })).toBeTruthy();
  });

  it('toggles play and pause when clicking the video surface once ready, and stays inert offline (#926)', () => {
    const { container, rerender } = render(
      <PlayerPane
        mapMode="sidebar"
        session={{ ...SESSION, scene: null, bbox: null }}
        settings={DEFAULT_CONFIG}
        onSettingsChange={vi.fn()}
        notice={null}
        dispatch={vi.fn()}
        controlsRef={createRef<PlayerViewControls | null>()}
      />,
    );

    const video = container.querySelector<HTMLVideoElement>('.pane-video video')!;
    let paused = true;
    const play = vi.spyOn(video, 'play').mockImplementation(() => {
      paused = false;
      return Promise.resolve();
    });
    const pause = vi.spyOn(video, 'pause').mockImplementation(() => {
      paused = true;
    });
    Object.defineProperty(video, 'paused', { get: () => paused, configurable: true });

    expect(getComputedStyle(video).cursor).toBe('pointer');
    fireEvent.click(video);
    expect(play).toHaveBeenCalledTimes(1);
    expect(pause).not.toHaveBeenCalled();

    fireEvent.click(video);
    expect(pause).toHaveBeenCalledTimes(1);

    const onOpenRecording = vi.fn();
    rerender(
      <PlayerPane
        mapMode="sidebar"
        session={{ ...SESSION, offline: true }}
        settings={DEFAULT_CONFIG}
        onSettingsChange={vi.fn()}
        onOpenRecording={onOpenRecording}
        notice={null}
        dispatch={vi.fn()}
        controlsRef={createRef<PlayerViewControls | null>()}
      />,
    );

    expect(container.querySelector('.pane-video video')).toBeNull();
    fireEvent.click(screen.getByRole('heading', { name: 'Offline Metadata Mode' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open local file…' }));
    expect(onOpenRecording).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledTimes(1);
    expect(pause).toHaveBeenCalledTimes(1);
  });
});
