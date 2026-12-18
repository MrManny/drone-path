// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ArchivePointPopover } from '../../ui/components/ArchivePointPopover.js';
import { LanguageProvider } from '../../ui/lib/i18n.js';
import type { ArchiveNearHit, ArchivePointShotMatch } from '../../shared/ipc.js';
import { DEFAULT_POINT_SHOT_FILTERS } from '../../ui/lib/pointshots.js';

afterEach(cleanup);

const COORD = { lat: 46.605, lon: 14.205 };

function Host({ outside = false }: { outside?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Opener
      </button>
      {outside ? <button type="button">Elsewhere</button> : null}
      {open ? (
        <ArchivePointPopover coord={COORD} hits={[]} loading={false} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

const region = () => screen.queryByRole('region', { name: 'Recordings at selected point' });

function openFromOpener(): HTMLElement {
  const opener = screen.getByRole('button', { name: 'Opener' });
  opener.focus();
  fireEvent.click(opener);
  expect(document.activeElement).toBe(region());
  return opener;
}

describe('ArchivePointPopover focus', () => {
  it.each<{ how: string; close: () => void }>([
    { how: 'Escape', close: () => fireEvent.keyDown(document, { key: 'Escape' }) },
    { how: 'the header Close button', close: () => fireEvent.click(screen.getByRole('button', { name: 'Close' })) },
  ])('returns focus to the opener when closed with $how', ({ close }) => {
    render(<Host />);
    const opener = openFromOpener();
    close();
    expect(region()).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('leaves focus alone when the user already moved it outside the popover', () => {
    render(<Host outside />);
    openFromOpener();
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
    elsewhere.focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(region()).toBeNull();
    expect(document.activeElement).toBe(elsewhere);
  });

  it('offers a single Close action in the empty state', () => {
    render(<Host />);
    openFromOpener();
    expect(screen.getByText('No recordings passed near or filmed this spot.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
  });
});

describe('ArchivePointPopover readouts', () => {
  const HIT = {
    clip: { path: '/clips/DJI_0001.mp4', availability: 'online' },
    matchType: 'track',
    tSec: 12,
    distanceM: 1540,
  } as unknown as ArchiveNearHit;

  it.for([
    { locale: 'en', coord: '46.60500, 14.20500', distance: '1.5 km' },
    { locale: 'de', coord: '46,60500; 14,20500', distance: '1,5 km' },
  ] as const)('formats the coordinate and distance for $locale', async ({ locale, coord, distance }) => {
    const { container } = render(
      <LanguageProvider locale={locale}>
        <ArchivePointPopover coord={COORD} hits={[HIT]} loading={false} onClose={() => {}} />
      </LanguageProvider>,
    );
    expect(await screen.findByText(coord)).toBeTruthy();
    expect(container.querySelector('.archive-point-hit-distance')?.textContent).toBe(distance);
  });
});

describe('ArchivePointPopover gaze preview', () => {
  const FOOTPRINT = [
    { lat: 46.604, lon: 14.204 },
    { lat: 46.604, lon: 14.206 },
    { lat: 46.606, lon: 14.206 },
    { lat: 46.606, lon: 14.204 },
  ];
  const GAZE_HIT = {
    clip: { path: '/clips/DJI_0001.mp4', availability: 'online' },
    matchType: 'gaze',
    tSec: 49,
    distanceM: 0,
    footprint: FOOTPRINT,
  } as unknown as ArchiveNearHit;
  const TRACK_HIT = {
    clip: { path: '/clips/DJI_0002.mp4', availability: 'online' },
    matchType: 'track',
    tSec: 12,
    distanceM: 18,
  } as unknown as ArchiveNearHit;
  const OFFLINE_GAZE_HIT = {
    clip: { path: '/clips/DJI_0003.mp4', availability: 'offline' },
    matchType: 'gaze',
    tSec: 19,
    distanceM: 0,
    footprint: FOOTPRINT,
  } as unknown as ArchiveNearHit;

  it('previews gaze footprints on hover and focus, clears on track focus or blur, and passes coord on open', () => {
    const onPreviewFootprint = vi.fn();
    const onOpenClip = vi.fn();
    render(
      <ArchivePointPopover
        coord={COORD}
        hits={[GAZE_HIT, TRACK_HIT, OFFLINE_GAZE_HIT]}
        loading={false}
        onOpenClip={onOpenClip}
        onPreviewFootprint={onPreviewFootprint}
        onClose={() => {}}
      />,
    );

    const gazeBtn = screen.getByRole('button', { name: 'Open DJI_0001.mp4 at 0:49 in Review' });
    const trackBtn = screen.getByRole('button', { name: 'Open DJI_0002.mp4 at 0:12 in Review' });
    const offlineBtn = screen.getByRole('button', { name: 'DJI_0003.mp4 at 0:19 (offline)' });

    fireEvent.focus(gazeBtn);
    expect(onPreviewFootprint).toHaveBeenLastCalledWith(FOOTPRINT);

    fireEvent.focus(trackBtn);
    expect(onPreviewFootprint).toHaveBeenLastCalledWith(null);

    fireEvent.focus(offlineBtn);
    expect(onPreviewFootprint).toHaveBeenLastCalledWith(FOOTPRINT);
    expect(offlineBtn.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(offlineBtn);
    expect(onOpenClip).not.toHaveBeenCalled();

    fireEvent.blur(offlineBtn, { relatedTarget: null });
    expect(onPreviewFootprint).toHaveBeenLastCalledWith(null);

    fireEvent.mouseEnter(gazeBtn);
    expect(onPreviewFootprint).toHaveBeenLastCalledWith(FOOTPRINT);
    fireEvent.mouseLeave(gazeBtn.closest('ul')!);
    expect(onPreviewFootprint).toHaveBeenLastCalledWith(null);

    fireEvent.click(gazeBtn);
    expect(onOpenClip).toHaveBeenCalledWith('/clips/DJI_0001.mp4', 49, COORD);
  });
});

describe('ArchivePointPopover Shots tab and tray controls', () => {
  const TRACK = [[
    { lat: 46.601, lon: 14.201, tSec: 25 },
    { lat: 46.605, lon: 14.205, tSec: 30 },
    { lat: 46.608, lon: 14.208, tSec: 36 },
  ]];
  const ONLINE_SHOT: ArchivePointShotMatch = {
    clip: {
      path: '/clips/pier.mp4',
      size: 1000,
      mtimeMs: 1,
      status: 'ok',
      availability: 'online',
      posterId: '11111111111111111111111111111111',
      video: null,
      cameraCreationTime: null,
      telemetry: null,
      bbox: null,
      track: TRACK,
      error: null,
    },
    clipKey: 'k-pier',
    availability: 'online',
    posterId: '22222222222222222222222222222222',
    startSec: 30,
    endSec: 36,
    durationSec: 6,
    motionType: 'smooth-glide',
    smoothness: 0.92,
    meanCenterDistancePct: 10.4,
    framingStability: 0.88,
    closestSampleTimeSec: 33,
  };
  const LEGACY_OFFLINE_SHOT: ArchivePointShotMatch = {
    clip: {
      ...ONLINE_SHOT.clip,
      path: '/clips/old_offline.mp4',
      availability: 'offline',
      posterId: undefined,
    },
    clipKey: 'k-old',
    availability: 'offline',
    startSec: 10,
    endSec: 13,
    durationSec: 3,
    motionType: 'orbit',
    smoothness: 0.74,
    meanCenterDistancePct: null,
    framingStability: null,
    closestSampleTimeSec: null,
  };

  it('defaults to Recordings tab, switches to Shots tab, renders shot metadata, framing stability details, and closest-sample thumbnail', () => {
    const onPreviewTrackSection = vi.fn();
    const onOpenClip = vi.fn();
    const onShotFiltersChange = vi.fn();
    render(
      <ArchivePointPopover
        coord={COORD}
        hits={[]}
        loading={false}
        shots={[ONLINE_SHOT, LEGACY_OFFLINE_SHOT]}
        shotsLoading={false}
        shotFilters={DEFAULT_POINT_SHOT_FILTERS}
        onShotFiltersChange={onShotFiltersChange}
        onOpenClip={onOpenClip}
        onPreviewTrackSection={onPreviewTrackSection}
        onClose={() => {}}
      />,
    );

    const shotsTab = screen.getByRole('tab', { name: 'Shots · 2' });
    const recordingsTab = screen.getByRole('tab', { name: 'Recordings · 0' });
    expect(recordingsTab.getAttribute('aria-selected')).toBe('true');
    expect(shotsTab.getAttribute('aria-selected')).toBe('false');
    expect(screen.getByText('No recordings passed near or filmed this spot.')).toBeTruthy();

    fireEvent.click(shotsTab);
    expect(shotsTab.getAttribute('aria-selected')).toBe('true');
    expect(recordingsTab.getAttribute('aria-selected')).toBe('false');

    const onlineCard = screen.getByRole('button', { name: 'Open pier.mp4 (0:30–0:36) in Review' });
    expect(onlineCard.textContent).toContain('pier.mp4');
    expect(onlineCard.textContent).toContain('0:30–0:36');
    expect(onlineCard.textContent).toContain('6 s');
    expect(onlineCard.textContent).toContain('Smooth glide');
    expect(onlineCard.textContent).toContain('Smoothness 0.92');
    expect(onlineCard.textContent).toContain('Center 10.4%');
    expect(onlineCard.querySelector('img')?.getAttribute('src')).toBe(
      'app://bundle/archive/poster/22222222222222222222222222222222',
    );
    const onlineDesc = document.getElementById(onlineCard.getAttribute('aria-describedby')!);
    expect(onlineDesc?.textContent).toContain('Framing stability: 0.88');

    const offlineCard = screen.getByRole('button', { name: 'old_offline.mp4 (0:10–0:13, offline)' });
    expect(offlineCard.getAttribute('aria-disabled')).toBe('true');
    expect(offlineCard.textContent).toContain('Missing camera data');
    expect(offlineCard.textContent).toContain('Offline');
    expect(offlineCard.textContent).toContain('Offline or missing. Reconnect the drive or rescan to open.');
    const offlineDesc = document.getElementById(offlineCard.getAttribute('aria-describedby')!);
    expect(offlineDesc?.textContent).toContain('Framing stability: unavailable');

    // Hover/focus highlights track section for both online and offline shots.
    fireEvent.focus(offlineCard);
    expect(onPreviewTrackSection).toHaveBeenLastCalledWith({ track: TRACK, startSec: 10, endSec: 13 });
    fireEvent.click(offlineCard);
    expect(onOpenClip).not.toHaveBeenCalled();

    fireEvent.mouseEnter(onlineCard);
    expect(onPreviewTrackSection).toHaveBeenLastCalledWith({ track: TRACK, startSec: 30, endSec: 36 });
    fireEvent.click(onlineCard);
    expect(onOpenClip).toHaveBeenCalledWith('/clips/pier.mp4', 30, COORD, { startSec: 30, endSec: 36 });

    // Filter and sort changes notify owner.
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.change(screen.getByLabelText('Min duration'), { target: { value: '4' } });
    expect(onShotFiltersChange).toHaveBeenLastCalledWith({
      ...DEFAULT_POINT_SHOT_FILTERS,
      minDurationSec: 4,
    });
    fireEvent.change(screen.getByLabelText('Motion'), { target: { value: 'orbit' } });
    expect(onShotFiltersChange).toHaveBeenLastCalledWith({
      ...DEFAULT_POINT_SHOT_FILTERS,
      segmentType: 'orbit',
    });
    fireEvent.change(screen.getByLabelText('Smoothness'), { target: { value: '0.8' } });
    expect(onShotFiltersChange).toHaveBeenLastCalledWith({
      ...DEFAULT_POINT_SHOT_FILTERS,
      minSmoothness: 0.8,
    });
    fireEvent.change(screen.getByLabelText('Sort shots'), { target: { value: 'closest-to-center' } });
    expect(onShotFiltersChange).toHaveBeenLastCalledWith({
      ...DEFAULT_POINT_SHOT_FILTERS,
      sortBy: 'closest-to-center',
    });

    // Keyboard tab switching with ArrowLeft/ArrowRight.
    shotsTab.focus();
    fireEvent.keyDown(shotsTab, { key: 'ArrowLeft' });
    expect(recordingsTab.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(recordingsTab);
    expect(screen.getByText('No recordings passed near or filmed this spot.')).toBeTruthy();
  });

  it('distinguishes no shots, filtered empty state, and track-only hits', () => {
    const onClearShotFilters = vi.fn();
    const { rerender } = render(
      <ArchivePointPopover
        coord={COORD}
        hits={[]}
        loading={false}
        shots={[]}
        shotsLoading={false}
        shotFilters={DEFAULT_POINT_SHOT_FILTERS}
        onShotFiltersChange={() => {}}
        onClearShotFilters={onClearShotFilters}
        onClose={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Shots · 0' }));
    expect(screen.getByText('No shots filmed this spot.')).toBeTruthy();

    rerender(
      <ArchivePointPopover
        coord={COORD}
        hits={[{ clip: ONLINE_SHOT.clip, tSec: 5, distanceM: 25, matchType: 'track' }]}
        loading={false}
        shots={[]}
        shotsLoading={false}
        shotFilters={DEFAULT_POINT_SHOT_FILTERS}
        onShotFiltersChange={() => {}}
        onClearShotFilters={onClearShotFilters}
        onClose={() => {}}
      />,
    );
    expect(
      screen.getByText('No continuous camera-view shots cover this spot. Check Recordings for nearby tracks or missing camera data.'),
    ).toBeTruthy();

    rerender(
      <ArchivePointPopover
        coord={COORD}
        hits={[]}
        loading={false}
        shots={[]}
        shotsLoading={false}
        shotFilters={{ ...DEFAULT_POINT_SHOT_FILTERS, minDurationSec: 10 }}
        onShotFiltersChange={() => {}}
        onClearShotFilters={onClearShotFilters}
        onClose={() => {}}
      />,
    );
    expect(screen.getByText('No shots match your filters.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(onClearShotFilters).toHaveBeenCalledTimes(1);
  });

  it('supports controlled activeTab and onTabChange callbacks', () => {
    const onTabChange = vi.fn();
    const { rerender } = render(
      <ArchivePointPopover
        coord={COORD}
        hits={[]}
        loading={false}
        shots={null}
        shotsLoading={false}
        activeTab="recordings"
        onTabChange={onTabChange}
        onShotFiltersChange={() => {}}
        onClose={() => {}}
      />,
    );

    const recordingsTab = screen.getByRole('tab', { name: 'Recordings · 0' });
    const shotsTab = screen.getByRole('tab', { name: 'Shots' });
    expect(recordingsTab.getAttribute('aria-selected')).toBe('true');
    expect(shotsTab.getAttribute('aria-selected')).toBe('false');

    fireEvent.click(shotsTab);
    expect(onTabChange).toHaveBeenCalledWith('shots');

    rerender(
      <ArchivePointPopover
        coord={COORD}
        hits={[]}
        loading={false}
        shots={null}
        shotsLoading={true}
        activeTab="shots"
        onTabChange={onTabChange}
        onShotFiltersChange={() => {}}
        onClose={() => {}}
      />,
    );
    expect(shotsTab.getAttribute('aria-selected')).toBe('true');
    const shotsStatus = screen.getByRole('status');
    expect(shotsStatus.textContent).toBe('Finding matching shots…');
    expect(shotsStatus.parentElement?.querySelector('svg[aria-hidden="true"]')).not.toBeNull();

    rerender(
      <ArchivePointPopover
        coord={COORD}
        hits={null}
        loading={true}
        shots={null}
        shotsLoading={false}
        activeTab="recordings"
        onTabChange={onTabChange}
        onShotFiltersChange={() => {}}
        onClose={() => {}}
      />,
    );
    const recordingsStatus = screen.getByRole('status');
    expect(recordingsStatus.textContent).toBe('Finding matching recordings…');
    expect(recordingsStatus.parentElement?.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });
});
