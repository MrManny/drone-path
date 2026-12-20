// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import type { UiSession } from '../../shared/ipc.js';
import { PlayerInspector } from '../../ui/components/PlayerInspector.js';
import { createFrameStore } from '../../ui/lib/framestore.js';

afterEach(cleanup);

function makeSession(overrides: Partial<UiSession> = {}): UiSession {
  return {
    filePath: '/clips/DJI_0001.MP4',
    fileName: 'DJI_0001.MP4',
    video: { src: 'dronepath-media://clip', width: 3840, height: 2160, fps: 30, frames: 900 },
    tileBase: 'http://127.0.0.1:0/tiles',
    bbox: null,
    durationSec: 30,
    scene: {} as UiSession['scene'],
    trackDistanceM: 420,
    maxAltitudeM: 88,
    shots: [
      {
        startSec: 2,
        endSec: 9,
        durationSec: 7,
        type: 'orbit',
        smoothness: 0.9,
        exposureStable: true,
        meanSpeedMps: 5,
        meanYawRateDegPerSec: 15,
      },
      {
        startSec: 12,
        endSec: 20,
        durationSec: 8,
        type: 'smooth-glide',
        smoothness: 0.8,
        exposureStable: true,
        meanSpeedMps: 6,
        meanYawRateDegPerSec: 1,
      },
    ],
    ...overrides,
  };
}

describe('PlayerInspector', () => {
  it('lists detected shots, seeks on click, and exports selected NLE markers', () => {
    const onSeekToSec = vi.fn();
    const onExportNleMarkers = vi.fn();
    const onExportTelemetry = vi.fn();
    const frame = createFrameStore(150);

    render(
      <PlayerInspector
        session={makeSession()}
        settings={DEFAULT_CONFIG}
        onSettingsChange={vi.fn()}
        frame={frame}
        onSeekToSec={onSeekToSec}
        onExportNleMarkers={onExportNleMarkers}
        onExportTelemetry={onExportTelemetry}
      />,
    );

    expect(screen.getByText('Detected Shots (2)')).toBeTruthy();
    expect(screen.getByText('420 m')).toBeTruthy();
    expect(screen.getByText('88 m')).toBeTruthy();

    fireEvent.click(screen.getByText('Orbit'));
    expect(onSeekToSec).toHaveBeenCalledWith(2);

    fireEvent.click(screen.getByRole('button', { name: /DaVinci Resolve/ }));
    expect(onExportNleMarkers).toHaveBeenCalledWith('csv', [
      expect.objectContaining({ startSec: 2, endSec: 9 }),
      expect.objectContaining({ startSec: 12, endSec: 20 }),
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: /Final Cut Pro/ }).disabled,
    ).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Select all' }));
    fireEvent.click(screen.getByRole('button', { name: /Final Cut Pro/ }));
    expect(onExportNleMarkers).toHaveBeenLastCalledWith('fcpxml', [
      expect.objectContaining({ startSec: 2, endSec: 9 }),
      expect.objectContaining({ startSec: 12, endSec: 20 }),
    ]);

    fireEvent.click(screen.getByRole('button', { name: /Export Telemetry Data/ }));
    expect(onExportTelemetry).toHaveBeenCalledTimes(1);
  });

  it('switches to the Map Studio tab', () => {
    const onSettingsChange = vi.fn();
    render(
      <PlayerInspector
        session={makeSession({ scene: null })}
        settings={DEFAULT_CONFIG}
        onSettingsChange={onSettingsChange}
        onSeekToSec={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole('tab', { name: 'Map Studio' }));
    expect(screen.getByRole('radio', { name: 'Topographic' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Topographic' }));
    expect(onSettingsChange).toHaveBeenCalledWith(expect.objectContaining({ style: 'topo' }));
    expect(screen.getByRole('button', { name: 'Render Map Video' })).toBeTruthy();
  });
});
