// @vitest-environment jsdom
import { createRef } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import type { Scene } from 'drone-path-engine/renderer/scene';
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

vi.mock('../../ui/components/MapIsland.js', async () => {
  const { slotMapIslandMock } = await import('./harness.js');
  return slotMapIslandMock(() => fakeScene);
});

vi.mock('../../ui/components/ReplayIsland.js', () => ({
  ReplayIsland: ({ onReady }: { onReady: (camera: object, buildings: null) => void }) => (
    <button type="button" onClick={() => onReady({}, null)}>Ready replay</button>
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
});
