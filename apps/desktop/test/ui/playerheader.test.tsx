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
        flight={makeFlight()}
        onReturnToAtlas={onReturnToAtlas}
        onSelectClip={onSelectClip}
        mapMode="sidebar"
        effectiveMapMode="sidebar"
        narrowWindow={false}
        hasMap
        inspectorOpen={false}
      />,
    );

    expect(screen.getByText('2/3')).toBeTruthy();
    expect(screen.queryByText('Online')).toBeNull();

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

  it('switches map layout via dropdown, disables Side-by-Side on narrow windows, and toggles Inspector', () => {
    const onChangeMapMode = vi.fn();
    const onToggleInspector = vi.fn();
    render(
      <PlayerHeader
        fileName="DJI_0001.MP4"
        filePath="/clips/DJI_0001.MP4"
        mapMode="sidebar"
        effectiveMapMode="pip"
        narrowWindow
        hasMap
        onChangeMapMode={onChangeMapMode}
        inspectorOpen={false}
        onToggleInspector={onToggleInspector}
      />,
    );

    const layoutSelect = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Map layout' });
    expect(layoutSelect.value).toBe('pip');
    const sbsOption = screen.getByRole<HTMLOptionElement>('option', { name: 'Side-by-Side' });
    expect(sbsOption.disabled).toBe(true);

    fireEvent.change(layoutSelect, { target: { value: 'off' } });
    expect(onChangeMapMode).toHaveBeenCalledWith('off');

    const toggle = screen.getByRole('button', { name: 'Show inspector' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(onToggleInspector).toHaveBeenCalledTimes(1);
  });

  it('displays custom flight name in the breadcrumb when set', () => {
    render(
      <PlayerHeader
        fileName="DJI_0001.MP4"
        filePath="/clips/DJI_0001.MP4"
        flight={{ ...makeFlight(), name: 'Hochosterwitz Castle' }}
        onReturnToAtlas={vi.fn()}
        mapMode="sidebar"
        effectiveMapMode="sidebar"
        narrowWindow={false}
        hasMap
        inspectorOpen={false}
      />,
    );

    expect(screen.getByText('Hochosterwitz Castle')).toBeTruthy();
  });
});
