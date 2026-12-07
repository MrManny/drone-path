// @vitest-environment jsdom
import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import type { Scene, SceneData } from 'drone-path-engine/renderer/scene';
import { PlayerPane } from '../../ui/components/PlayerPane.js';
import type { PlayerViewControls } from '../../ui/hooks/usePlayerView.js';
import { SESSION, installRafStub, installResizeObserverStub } from './harness.js';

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

beforeEach(() => {
  installRafStub();
  installResizeObserverStub();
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
    const transport = document.querySelector('.transport') as HTMLElement;
    expect(within(transport).getByRole('button', { name: 'Map credits' })).toBeTruthy();
    expect(within(transport).getByRole('link', { name: 'Imagery © Esri' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '3D' }));
    fireEvent.click(screen.getByText('Ready replay'));
    expect(within(transport).getByRole('link', { name: 'EOxCloudless by EOX' })).toBeTruthy();

    act(() => {
      controlsRef.current?.swap();
    });
    expect(document.querySelector('.stage')?.classList.contains('stage-overlay')).toBe(true);
    expect(within(transport).getByRole('button', { name: 'Map credits' })).toBeTruthy();
    expect(within(transport).getByRole('link', { name: 'EOxCloudless by EOX' })).toBeTruthy();
  });
});
