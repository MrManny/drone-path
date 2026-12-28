// @vitest-environment jsdom
import { createRef } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import type { Scene } from 'drone-path-engine/renderer/scene';
import type { UiSession } from '../../shared/ipc.js';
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
  ReplayIsland: () => null,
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

describe('PlayerPane still-photo mode', () => {
  const PHOTO_SESSION: UiSession = {
    ...SESSION,
    fileName: 'DJI_0042.JPG',
    filePath: '/archive/DJI_0042.JPG',
    mediaType: 'photo',
    durationSec: 0,
    video: {
      src: '/media?v=photo',
      fps: 1,
      frames: 1,
      width: 4000,
      height: 3000,
    },
  };

  it('renders the full still photo beside the map while hiding timeline, transport, and video render controls', () => {
    const controlsRef = createRef<PlayerViewControls | null>();
    render(
      <PlayerPane
        mapMode="sidebar"
        session={PHOTO_SESSION}
        settings={DEFAULT_CONFIG}
        onSettingsChange={vi.fn()}
        notice={null}
        dispatch={vi.fn()}
        controlsRef={controlsRef}
      />,
    );

    const img = screen.getByRole<HTMLImageElement>('img', { name: 'DJI_0042.JPG' });
    expect(img).toBeTruthy();
    expect(img.getAttribute('src')).toBe('/media?v=photo');
    expect(document.querySelector('video')).toBeNull();
    expect(document.querySelector('.transport')).toBeNull();
    expect(document.querySelector('.timeline')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Shots' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Map Studio' })).toBeNull();
  });
});
