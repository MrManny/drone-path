// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ArchiveNearHit, ArchivePointShotMatch } from '../../shared/ipc.js';
import { AtlasLandmarkPanel } from '../../ui/components/AtlasLandmarkPanel.js';
import { DEFAULT_POINT_SHOT_FILTERS } from '../../ui/lib/pointshots.js';

afterEach(cleanup);

const COORD = { lat: 46.7554, lon: 14.4532 };

function makeShot(
  overrides: Partial<ArchivePointShotMatch> & Pick<ArchivePointShotMatch, 'clipKey' | 'startSec' | 'endSec'>,
): ArchivePointShotMatch {
  return {
    clip: {
      path: `/flights/${overrides.clipKey}.MP4`,
      mediaType: 'video',
      size: 1000,
      mtimeMs: 1,
      status: 'ok',
      availability: overrides.availability ?? 'online',
      video: null,
      cameraCreationTime: null,
      telemetry: {
        source: 'dvtm',
        method: 'dvtm',
        fixCount: 120,
        noLock: 0,
        trackDistanceM: 500,
      },
      bbox: null,
      track: [],
      error: null,
      ...(overrides.clip ?? {}),
    },
    availability: overrides.availability ?? 'online',
    durationSec: overrides.durationSec ?? overrides.endSec - overrides.startSec,
    motionType: 'orbit',
    smoothness: 0.91,
    meanCenterDistancePct: 6,
    framingStability: 0.94,
    closestSampleTimeSec: 14,
    posterId: 'poster-abc',
    ...overrides,
  };
}

function makeTrackHit(path: string, distanceM: number, source: 'srt' | 'dvtm', availability: 'online' | 'offline' = 'online'): ArchiveNearHit {
  return {
    clip: {
      path,
      mediaType: 'video',
      size: 500,
      mtimeMs: 1,
      status: 'ok',
      availability,
      video: null,
      cameraCreationTime: null,
      telemetry: {
        source,
        method: source,
        fixCount: 60,
        noLock: 0,
        trackDistanceM: 200,
      },
      bbox: null,
      track: [],
      error: null,
    },
    tSec: 32,
    distanceM,
    matchType: 'track',
  };
}

describe('AtlasLandmarkPanel', () => {
  it('renders an empty prompt when no coordinate pin is dropped', () => {
    render(
      <AtlasLandmarkPanel
        coord={null}
        shots={null}
        hits={null}
        shotsLoading={false}
        hitsLoading={false}
        shotFilters={DEFAULT_POINT_SHOT_FILTERS}
        nearbyClipsOpen={false}
        onSortChange={() => {}}
        onClearPin={() => {}}
        onShowNearbyClips={() => {}}
        onHideNearbyClips={() => {}}
        onHoverShot={() => {}}
      />,
    );

    expect(screen.getByText('Find shots of a landmark')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Clear pin' })).toBeNull();
  });

  it('displays formatted real coordinates, sorts immediately, and opens Player at the keyframe timestamp on click', () => {
    const onSortChange = vi.fn();
    const onClearPin = vi.fn();
    const onOpenClip = vi.fn();
    const onlineShot = makeShot({
      clipKey: 'DJI_0142',
      startSec: 12,
      endSec: 21,
      durationSec: 9,
      motionType: 'orbit',
      smoothness: 0.91,
      meanCenterDistancePct: 6,
      framingStability: 0.94,
      closestSampleTimeSec: 16,
      posterId: 'p-142',
    });
    const nullMetricsShot = makeShot({
      clipKey: 'DJI_0148',
      startSec: 64,
      endSec: 75,
      durationSec: 11,
      motionType: 'smooth-glide',
      smoothness: 0.88,
      meanCenterDistancePct: null,
      framingStability: null,
      closestSampleTimeSec: 70,
      posterId: 'p-148',
    });

    render(
      <AtlasLandmarkPanel
        coord={COORD}
        shots={[onlineShot, nullMetricsShot]}
        hits={[]}
        shotsLoading={false}
        hitsLoading={false}
        shotFilters={DEFAULT_POINT_SHOT_FILTERS}
        nearbyClipsOpen={false}
        onSortChange={onSortChange}
        onClearPin={onClearPin}
        onShowNearbyClips={() => {}}
        onHideNearbyClips={() => {}}
        onHoverShot={() => {}}
        onOpenClip={onOpenClip}
      />,
    );

    expect(screen.getByText('46.7554° N, 14.4532° E')).toBeTruthy();
    expect(screen.getByText('00:16')).toBeTruthy();
    expect(screen.getByText('6% off-center')).toBeTruthy();
    expect(screen.getByText('94% steady')).toBeTruthy();
    expect(screen.getByText('Framing n/a')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Smoothest' }));
    expect(onSortChange).toHaveBeenCalledWith('smoothness');

    fireEvent.click(screen.getByRole('button', { name: 'Longest' }));
    expect(onSortChange).toHaveBeenCalledWith('duration');

    fireEvent.click(screen.getByRole('button', { name: 'Clear pin' }));
    expect(onClearPin).toHaveBeenCalledTimes(1);

    const cards = screen.getAllByRole('button').filter((b) => b.textContent?.includes('DJI_0142.MP4'));
    expect(cards).toHaveLength(1);
    fireEvent.click(cards[0]);
    expect(onOpenClip).toHaveBeenCalledWith(
      '/flights/DJI_0142.MP4',
      16,
      COORD,
      { startSec: 12, endSec: 21 },
    );
  });

  it('shows an honest Drive offline placeholder and preserves the timestamp chip for offline passes', () => {
    const onOpenClip = vi.fn();
    const offlineShot = makeShot({
      clipKey: 'DJI_0099',
      availability: 'offline',
      startSec: 90,
      endSec: 99,
      durationSec: 9,
      closestSampleTimeSec: 94,
      posterId: undefined,
    });

    render(
      <AtlasLandmarkPanel
        coord={COORD}
        shots={[offlineShot]}
        hits={[]}
        shotsLoading={false}
        hitsLoading={false}
        shotFilters={DEFAULT_POINT_SHOT_FILTERS}
        nearbyClipsOpen={false}
        onSortChange={() => {}}
        onClearPin={() => {}}
        onShowNearbyClips={() => {}}
        onHideNearbyClips={() => {}}
        onHoverShot={() => {}}
        onOpenClip={onOpenClip}
      />,
    );

    expect(screen.getByText('Drive offline')).toBeTruthy();
    expect(screen.getByText('01:34')).toBeTruthy();

    const card = screen.getByText('DJI_0099.MP4').closest('button')!;
    expect(card.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(card);
    expect(onOpenClip).not.toHaveBeenCalled();
  });

  it('renders the SRT proximity fallback banner and reveals nearby clips on click', () => {
    const onShowNearbyClips = vi.fn();
    const onOpenClip = vi.fn();
    const srtHit1 = makeTrackHit('/flights/SRT_001.MP4', 85, 'srt');
    const srtHit2 = makeTrackHit('/flights/SRT_002.MP4', 190, 'srt');

    const { rerender } = render(
      <AtlasLandmarkPanel
        coord={COORD}
        shots={[]}
        hits={[srtHit1, srtHit2]}
        shotsLoading={false}
        hitsLoading={false}
        shotFilters={DEFAULT_POINT_SHOT_FILTERS}
        nearbyClipsOpen={false}
        onSortChange={() => {}}
        onClearPin={() => {}}
        onShowNearbyClips={onShowNearbyClips}
        onHideNearbyClips={() => {}}
        onHoverShot={() => {}}
        onOpenClip={onOpenClip}
      />,
    );

    const region = screen.getByRole('region', { name: 'Nearby clips without camera gaze' });
    expect(within(region).getByText('2 additional SRT clips flew within 250 m')).toBeTruthy();
    fireEvent.click(within(region).getByRole('button', { name: 'Show nearby clips' }));
    expect(onShowNearbyClips).toHaveBeenCalledTimes(1);

    rerender(
      <AtlasLandmarkPanel
        coord={COORD}
        shots={[]}
        hits={[srtHit1, srtHit2]}
        shotsLoading={false}
        hitsLoading={false}
        shotFilters={DEFAULT_POINT_SHOT_FILTERS}
        nearbyClipsOpen={true}
        onSortChange={() => {}}
        onClearPin={() => {}}
        onShowNearbyClips={onShowNearbyClips}
        onHideNearbyClips={() => {}}
        onHoverShot={() => {}}
        onOpenClip={onOpenClip}
      />,
    );

    expect(screen.getByText('SRT_001.MP4')).toBeTruthy();
    expect(screen.getByText('SRT_002.MP4')).toBeTruthy();
    fireEvent.click(screen.getByText('SRT_001.MP4').closest('button')!);
    expect(onOpenClip).toHaveBeenCalledWith('/flights/SRT_001.MP4', 32, COORD);
  });

  it('shows the Flights back button and explanatory Landmark Shots tooltip', () => {
    const onBackToFlights = vi.fn();
    render(
      <AtlasLandmarkPanel
        coord={COORD}
        shots={[]}
        hits={[]}
        shotsLoading={false}
        hitsLoading={false}
        shotFilters={DEFAULT_POINT_SHOT_FILTERS}
        nearbyClipsOpen={false}
        onSortChange={() => {}}
        onBackToFlights={onBackToFlights}
        onClearPin={() => {}}
        onShowNearbyClips={() => {}}
        onHideNearbyClips={() => {}}
        onHoverShot={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Flights' }));
    expect(onBackToFlights).toHaveBeenCalledTimes(1);

    const infoBtn = screen.getByRole('button', { name: 'Landmark Shots vs. Flights' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    fireEvent.mouseEnter(infoBtn);
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.textContent).toContain('Landmark Shots vs. Flights');
    expect(tooltip.textContent).toContain('camera was aimed at a spot you pin on the map');
    fireEvent.keyDown(infoBtn, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});
