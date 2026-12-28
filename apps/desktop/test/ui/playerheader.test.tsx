// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ArchiveFlightDto } from '../../shared/ipc.js';
import { PlayerHeader } from '../../ui/components/PlayerHeader.js';

afterEach(cleanup);

function makeFlight(): ArchiveFlightDto {
  const baseClip = {
    mediaType: 'video' as const,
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
        activeInspectorTab={null}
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

  it('switches map layout via dropdown, disables Side-by-Side on narrow windows, and toggles Shots and Map Studio', () => {
    const onChangeMapMode = vi.fn();
    const onToggleInspectorTab = vi.fn();
    const { rerender } = render(
      <PlayerHeader
        fileName="DJI_0001.MP4"
        filePath="/clips/DJI_0001.MP4"
        mapMode="sidebar"
        effectiveMapMode="pip"
        narrowWindow
        hasMap
        onChangeMapMode={onChangeMapMode}
        activeInspectorTab={null}
        onToggleInspectorTab={onToggleInspectorTab}
      />,
    );

    const layoutSelect = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Map layout' });
    expect(layoutSelect.value).toBe('pip');
    const sbsOption = screen.getByRole<HTMLOptionElement>('option', { name: 'Side-by-Side' });
    expect(sbsOption.disabled).toBe(true);

    fireEvent.change(layoutSelect, { target: { value: 'off' } });
    expect(onChangeMapMode).toHaveBeenCalledWith('off');

    const shotsBtn = screen.getByRole('button', { name: 'Shots' });
    const studioBtn = screen.getByRole('button', { name: 'Map Studio' });
    expect(shotsBtn.getAttribute('aria-expanded')).toBe('false');
    expect(shotsBtn.getAttribute('aria-pressed')).toBe('false');
    expect(studioBtn.getAttribute('aria-expanded')).toBe('false');
    expect(studioBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(shotsBtn);
    expect(onToggleInspectorTab).toHaveBeenLastCalledWith('shots');

    fireEvent.click(studioBtn);
    expect(onToggleInspectorTab).toHaveBeenLastCalledWith('studio');

    rerender(
      <PlayerHeader
        fileName="DJI_0001.MP4"
        filePath="/clips/DJI_0001.MP4"
        mapMode="sidebar"
        effectiveMapMode="pip"
        narrowWindow
        hasMap
        onChangeMapMode={onChangeMapMode}
        activeInspectorTab="studio"
        onToggleInspectorTab={onToggleInspectorTab}
      />,
    );
    expect(shotsBtn.getAttribute('aria-pressed')).toBe('false');
    expect(studioBtn.getAttribute('aria-pressed')).toBe('true');
    expect(studioBtn.getAttribute('aria-expanded')).toBe('true');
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
        activeInspectorTab={null}
      />,
    );

    expect(screen.getByText('Hochosterwitz Castle')).toBeTruthy();
  });
});
