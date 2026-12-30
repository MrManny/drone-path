// @vitest-environment jsdom
import { createRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import type { Scene } from 'drone-path-engine/renderer/scene';
import type { UiSession } from '../../shared/ipc.js';
import { PlayerPane } from '../../ui/components/PlayerPane.js';
import type { PlayerViewControls } from '../../ui/hooks/usePlayerView.js';
import { SESSION, installRafStub, installResizeObserverStub } from './harness.js';
import { mountDesktopStyles } from './stylesheet.js';

const fakeScene = await vi.hoisted(async (): Promise<Scene> => {
  const { createFakeScene } = await import('./harness.js');
  return createFakeScene();
});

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

  function renderPhoto(
    sessionOverride: Partial<UiSession> = {},
    onExportTelemetry?: () => void,
  ) {
    const controlsRef = createRef<PlayerViewControls | null>();
    render(
      <PlayerPane
        mapMode="sidebar"
        session={{ ...PHOTO_SESSION, ...sessionOverride }}
        settings={DEFAULT_CONFIG}
        onSettingsChange={vi.fn()}
        onExportTelemetry={onExportTelemetry}
        notice={null}
        dispatch={vi.fn()}
        controlsRef={controlsRef}
      />,
    );

    return screen.getByRole<HTMLImageElement>('img', { name: 'DJI_0042.JPG' });
  }

  it('fits a high-resolution photo inside the player frame without cropping or stretching it', () => {
    const stylesheet = mountDesktopStyles();
    try {
      const photo = getComputedStyle(renderPhoto());
      expect(photo.width).toBe('100%');
      expect(photo.height).toBe('100%');
      expect(photo.objectFit).toBe('contain');
    } finally {
      stylesheet.remove();
    }
  });

  it('renders the full still photo beside the map while hiding timeline, transport, and video render controls', () => {
    const img = renderPhoto();
    expect(img.getAttribute('src')).toBe('/media?v=photo');
    expect(document.querySelector('video')).toBeNull();
    expect(document.querySelector('.transport')).toBeNull();
    expect(document.querySelector('.timeline')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Shots' })).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Studio' })).toBeNull();
  });

  it('surfaces photo track export in the right rail Telemetry tab (#1073)', () => {
    const onExportTelemetry = vi.fn();
    renderPhoto({ maxAltitudeM: 85.4 }, onExportTelemetry);

    const telemetryTab = screen.getByRole('tab', { name: 'Telemetry' });
    fireEvent.click(telemetryTab);

    expect(screen.queryByText('NLE Marker Export')).toBeNull();
    const exportBtn = screen.getByRole('button', { name: /Export Track/i });
    expect((exportBtn as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(exportBtn);
    expect(onExportTelemetry).toHaveBeenCalledTimes(1);
  });

  it('disables photo track export when the photo has no GPS fix', () => {
    const onExportTelemetry = vi.fn();
    renderPhoto({ scene: null, bbox: null }, onExportTelemetry);

    const expandBtn = screen.getByRole('button', { name: 'Show side panel' });
    fireEvent.click(expandBtn);

    const exportBtn = screen.getByRole('button', { name: /Export Track/i });
    expect((exportBtn as HTMLButtonElement).disabled).toBe(true);
  });
});
