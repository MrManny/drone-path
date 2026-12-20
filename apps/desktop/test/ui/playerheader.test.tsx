// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ArchiveFlightDto } from '../../shared/ipc.js';
import { PlayerHeader } from '../../ui/components/PlayerHeader.js';

afterEach(cleanup);

function makeFlight(): ArchiveFlightDto {
  const baseClip = {
    size: 1000,
    sizeBytes: 1000,
    mtimeMs: 1000,
    status: 'ok' as const,
    availability: 'online' as const,
    lastSeenMs: 1000,
    video: {
      fps: { num: 30, den: 1, value: 30, str: '30' },
      frames: 900,
      width: 3840,
      height: 2160,
      durationSec: 30,
    },
    cameraCreationTime: null,
    telemetry: null,
    bbox: null,
    track: [],
    error: null,
    splitFromKey: null,
  };
  return {
    flightId: 'flight-1',
    startMs: Date.UTC(2026, 6, 12),
    clips: [
      { ...baseClip, path: '/clips/DJI_0001.MP4' },
      { ...baseClip, path: '/clips/DJI_0002.MP4', availability: 'offline' },
      { ...baseClip, path: '/clips/DJI_0003.MP4' },
    ],
  };
}

describe('PlayerHeader', () => {
  it('switches clips within a multi-clip flight via buttons and dropdown', () => {
    const onSelectClip = vi.fn();
    const onReturnToAtlas = vi.fn();
    render(
      <PlayerHeader
        fileName="DJI_0002.MP4"
        filePath="/clips/DJI_0002.MP4"
        offline
        flight={makeFlight()}
        onReturnToAtlas={onReturnToAtlas}
        onSelectClip={onSelectClip}
        mapMode="sidebar"
        effectiveMapMode="sidebar"
        narrowWindow={false}
        hasMap
      />,
    );

    expect(screen.getByText('2/3')).toBeTruthy();
    expect(screen.getByText('Offline')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Previous clip' }));
    expect(onSelectClip).toHaveBeenLastCalledWith('/clips/DJI_0001.MP4');

    fireEvent.click(screen.getByRole('button', { name: 'Next clip' }));
    expect(onSelectClip).toHaveBeenLastCalledWith('/clips/DJI_0003.MP4');

    fireEvent.change(screen.getByRole('combobox', { name: 'Select clip in flight' }), {
      target: { value: '/clips/DJI_0001.MP4' },
    });
    expect(onSelectClip).toHaveBeenLastCalledWith('/clips/DJI_0001.MP4');

    fireEvent.click(screen.getByRole('button', { name: 'Back to Atlas' }));
    expect(onReturnToAtlas).toHaveBeenCalledTimes(1);
  });

  it('switches map layout modes and reflects narrow-window Side-by-Side collapse to PiP', () => {
    const onChangeMapMode = vi.fn();
    render(
      <PlayerHeader
        fileName="DJI_0001.MP4"
        filePath="/clips/DJI_0001.MP4"
        offline={false}
        mapMode="sidebar"
        effectiveMapMode="pip"
        narrowWindow
        hasMap
        onChangeMapMode={onChangeMapMode}
      />,
    );

    expect(screen.getByText('Online')).toBeTruthy();
    const sbs = screen.getByRole('button', { name: 'Side-by-Side' });
    const pip = screen.getByRole('button', { name: 'PiP' });
    const off = screen.getByRole('button', { name: 'Off' });
    expect(sbs.getAttribute('aria-pressed')).toBe('false');
    expect(pip.getAttribute('aria-pressed')).toBe('true');
    expect(sbs.getAttribute('title')).toContain('PiP');

    fireEvent.click(off);
    expect(onChangeMapMode).toHaveBeenCalledWith('off');
  });
});
