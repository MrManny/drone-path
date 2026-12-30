// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ArchiveFlightClipDto, ArchiveFlightDto } from '../../shared/ipc.js';
import { ArchiveExportMenu } from '../../ui/components/ArchiveExportMenu.js';

afterEach(cleanup);

function clip(name: string, overrides: Partial<ArchiveFlightClipDto> = {}): ArchiveFlightClipDto {
  return {
    path: `E:\\Flights\\${name}`,
    size: 1000,
    mtimeMs: 1000,
    status: 'ok',
    availability: 'online',
    video: null,
    telemetry: { source: 'srt', method: 'srt-cues', fixCount: 2, noLock: 0, trackDistanceM: 120 },
    error: null,
    splitFromKey: null,
    ...overrides,
  } as ArchiveFlightClipDto;
}

const NO_GPS = { telemetry: { source: 'srt', method: 'srt-cues', fixCount: 0, noLock: 0, trackDistanceM: 0 } } as const;

function renderMenu(clips: ArchiveFlightClipDto[]) {
  const onExportFlightTrack = vi.fn();
  const onExportMapVideo = vi.fn();
  const flight: ArchiveFlightDto = { flightId: 'f1', clips };
  render(
    <ArchiveExportMenu flight={flight} onExportFlightTrack={onExportFlightTrack} onExportMapVideo={onExportMapVideo} />,
  );
  return { onExportFlightTrack, onExportMapVideo, trigger: screen.getByRole('button', { name: 'Export' }) };
}

function item(name: string) {
  return within(screen.getByRole('menu')).getByRole('menuitem', { name });
}

describe('ArchiveExportMenu', () => {
  it('opens the flight track export for the flight', () => {
    const { trigger, onExportFlightTrack } = renderMenu([clip('DJI_0001.MP4')]);
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(item('Flight track…'));

    expect(onExportFlightTrack).toHaveBeenCalledWith('f1');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('opens the map video export directly for a single recording', () => {
    const only = clip('DJI_0001.MP4');
    const { trigger, onExportMapVideo } = renderMenu([only]);

    fireEvent.click(trigger);
    fireEvent.click(item('Map video…'));

    expect(onExportMapVideo).toHaveBeenCalledWith(only);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('asks which recording to render when the flight has several', () => {
    const first = clip('DJI_0001.MP4');
    const offline = clip('DJI_0002.MP4', { availability: 'offline' });
    const { trigger, onExportMapVideo } = renderMenu([first, offline]);

    fireEvent.click(trigger);
    fireEvent.click(item('Map video…'));

    const chooser = screen.getByRole('menu', { name: 'Choose a recording for the map video' });
    const offlineRow = within(chooser).getByRole('menuitem', { name: 'DJI_0002.MP4' });
    expect(offlineRow.getAttribute('aria-disabled')).toBe('true');
    expect(offlineRow.getAttribute('title')).toContain('Offline or missing');
    fireEvent.click(offlineRow);
    expect(onExportMapVideo).not.toHaveBeenCalled();

    fireEvent.click(within(chooser).getByRole('menuitem', { name: 'DJI_0001.MP4' }));
    expect(onExportMapVideo).toHaveBeenCalledWith(first);
  });

  it('keeps flight track enabled but disables map video for an offline recording', () => {
    const { trigger, onExportMapVideo } = renderMenu([clip('DJI_0001.MP4', { availability: 'offline' })]);

    fireEvent.click(trigger);
    expect(item('Flight track…').getAttribute('aria-disabled')).toBeNull();
    const mapVideo = item('Map video…');
    expect(mapVideo.getAttribute('aria-disabled')).toBe('true');
    expect(mapVideo.getAttribute('title')).toBe(
      'Offline or missing. Reconnect the drive or rescan to export a map video.',
    );
    fireEvent.click(mapVideo);
    expect(onExportMapVideo).not.toHaveBeenCalled();
  });

  it('disables map video for an unreadable recording with the reason', () => {
    const { trigger } = renderMenu([clip('DJI_0001.MP4', { status: 'error' })]);

    fireEvent.click(trigger);
    expect(item('Map video…').getAttribute('title')).toContain('Recording could not be read');
  });

  it('disables the Export button itself when the flight has no GPS data', () => {
    const { trigger, onExportFlightTrack } = renderMenu([clip('DJI_0001.MP4', NO_GPS)]);

    expect(trigger.getAttribute('aria-disabled')).toBe('true');
    expect(trigger.getAttribute('title')).toBe('No GPS flight data');
    fireEvent.click(trigger);
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onExportFlightTrack).not.toHaveBeenCalled();
  });

  it('supports keyboard navigation, the chooser, and Escape', () => {
    const first = clip('DJI_0001.MP4');
    const second = clip('DJI_0002.MP4');
    const { trigger, onExportMapVideo } = renderMenu([first, second]);

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item('Flight track…'));
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item('Map video…'));
    fireEvent.keyDown(document.activeElement as Element, { key: 'Enter' });
    expect(document.activeElement).toBe(item('DJI_0001.MP4'));

    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(document.activeElement).toBe(item('Map video…'));
    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    fireEvent.keyDown(trigger, { key: 'ArrowUp' });
    fireEvent.keyDown(document.activeElement as Element, { key: ' ' });
    fireEvent.keyDown(document.activeElement as Element, { key: 'End' });
    fireEvent.keyDown(document.activeElement as Element, { key: 'Enter' });
    expect(onExportMapVideo).toHaveBeenCalledWith(second);
  });

  it('closes when clicking outside', () => {
    const { trigger } = renderMenu([clip('DJI_0001.MP4')]);
    fireEvent.click(trigger);
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('renders a split button with primaryAction and closes an open menu when primary is clicked', () => {
    const onPrimary = vi.fn();
    const onExportFlightTrack = vi.fn();
    render(
      <ArchiveExportMenu
        flight={{ flightId: 'f1', clips: [clip('DJI_0001.MP4')] }}
        onExportFlightTrack={onExportFlightTrack}
        onExportMapVideo={vi.fn()}
        primaryAction={{ label: 'Open', onClick: onPrimary }}
      />,
    );

    const openBtn = screen.getByRole('button', { name: 'Open' });
    const trigger = screen.getByRole('button', { name: 'Export' });
    expect(trigger.textContent).toBe('');
    expect(trigger.getAttribute('title')).toBe('Export');

    fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeTruthy();

    fireEvent.click(openBtn);
    expect(onPrimary).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('keeps the split dropdown trigger disabled with the no-GPS hint while leaving primaryAction enabled', () => {
    const onPrimary = vi.fn();
    render(
      <ArchiveExportMenu
        flight={{ flightId: 'f1', clips: [clip('DJI_0001.MP4', NO_GPS)] }}
        onExportFlightTrack={vi.fn()}
        onExportMapVideo={vi.fn()}
        primaryAction={{ label: 'Open', onClick: onPrimary }}
      />,
    );

    const trigger = screen.getByRole('button', { name: 'Export' });
    expect(trigger.getAttribute('aria-disabled')).toBe('true');
    expect(trigger.getAttribute('title')).toBe('No GPS flight data');

    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(onPrimary).toHaveBeenCalledTimes(1);
  });
});
