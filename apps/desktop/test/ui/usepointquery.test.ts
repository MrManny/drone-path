// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { StructuredError } from '../../shared/errors.js';
import type { ArchiveNearHit, ArchivePointShotMatch } from '../../shared/ipc.js';
import { useBridgeCall } from '../../ui/hooks/useBridgeCall.js';
import { usePointQuery } from '../../ui/hooks/usePointQuery.js';
import type { AppBridge } from '../../ui/lib/backend.js';
import { DEFAULT_POINT_SHOT_FILTERS, LANDMARK_PROXIMITY_RADIUS_M } from '../../ui/lib/pointshots.js';
import { installBridge } from './harness.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete window.dronepath;
});

const POINT_A = { lat: 46.601, lon: 14.201 };
const POINT_B = { lat: 46.605, lon: 14.205 };

function makeShot(
  overrides: Partial<ArchivePointShotMatch> & Pick<ArchivePointShotMatch, 'clipKey' | 'startSec' | 'endSec'>,
): ArchivePointShotMatch {
  return {
    clip: {
      path: `/clips/${overrides.clipKey}.mp4`,
      mediaType: 'video',
      size: 1000,
      mtimeMs: 1,
      status: 'ok',
      availability: 'online',
      video: null,
      cameraCreationTime: null,
      telemetry: null,
      bbox: null,
      track: [],
      error: null,
    },
    availability: 'online',
    durationSec: overrides.endSec - overrides.startSec,
    motionType: 'smooth-glide',
    smoothness: 0.85,
    meanCenterDistancePct: 12,
    framingStability: 0.9,
    closestSampleTimeSec: overrides.startSec,
    ...overrides,
  };
}

const HIT_A = {
  clip: makeShot({ clipKey: 'hit-a', startSec: 0, endSec: 5 }).clip,
  tSec: 2,
  distanceM: 0,
  matchType: 'gaze',
} as unknown as ArchiveNearHit;

function setupHook(bridgeOverrides: Partial<Pick<AppBridge, 'findArchiveAtPoint' | 'findArchiveShotsAtPoint'>> = {}) {
  const findArchiveAtPoint =
    bridgeOverrides.findArchiveAtPoint ?? vi.fn(async (): Promise<ArchiveNearHit[]> => [HIT_A]);
  const findArchiveShotsAtPoint =
    bridgeOverrides.findArchiveShotsAtPoint ?? vi.fn(async (): Promise<ArchivePointShotMatch[]> => []);
  installBridge({ findArchiveAtPoint, findArchiveShotsAtPoint });
  const setError = vi.fn<(error: StructuredError | null) => void>();
  const { result } = renderHook(() => {
    const mounted = { current: true };
    const bridgeCalls = useBridgeCall(mounted, setError);
    return usePointQuery(bridgeCalls);
  });
  return { result, findArchiveAtPoint, findArchiveShotsAtPoint, setError };
}

describe('usePointQuery landmark shot loading and client-side sorting', () => {
  it('fetches both gaze shots and proximity hits in parallel on queryAtPoint, then sorts client-side with zero extra IPC calls', async () => {
    const shotsA = [
      makeShot({ clipKey: 'k-short', startSec: 1, endSec: 3, durationSec: 2, motionType: 'orbit', smoothness: 0.9, meanCenterDistancePct: 40 }),
      makeShot({ clipKey: 'k-long', startSec: 10, endSec: 16, durationSec: 6, motionType: 'smooth-glide', smoothness: 0.75, meanCenterDistancePct: 10 }),
    ];
    const findArchiveShotsAtPoint = vi.fn(async () => shotsA);
    const { result, findArchiveAtPoint } = setupHook({ findArchiveShotsAtPoint });

    await act(async () => {
      await result.current.queryAtPoint(POINT_A);
    });

    expect(findArchiveAtPoint).toHaveBeenCalledTimes(1);
    expect(findArchiveAtPoint).toHaveBeenCalledWith(POINT_A, LANDMARK_PROXIMITY_RADIUS_M, true);
    expect(findArchiveShotsAtPoint).toHaveBeenCalledTimes(1);
    expect(findArchiveShotsAtPoint).toHaveBeenCalledWith(POINT_A, {
      sortBy: 'closest-to-center',
      includeTrack: true,
    });
    // Default sort is Centered (closest-to-center): k-long (10%) before k-short (40%).
    expect(result.current.pointShots?.map((s) => s.clipKey)).toEqual(['k-long', 'k-short']);
    expect(result.current.pointShotsLoading).toBe(false);

    // Changing sort updates derived pointShots client-side with zero extra IPC calls.
    act(() => {
      result.current.setPointShotFilters({
        ...DEFAULT_POINT_SHOT_FILTERS,
        sortBy: 'smoothness',
      });
    });
    expect(result.current.pointShots?.map((s) => s.clipKey)).toEqual(['k-short', 'k-long']);

    act(() => {
      result.current.setPointShotFilters({
        ...DEFAULT_POINT_SHOT_FILTERS,
        sortBy: 'duration',
      });
    });
    expect(result.current.pointShots?.map((s) => s.clipKey)).toEqual(['k-long', 'k-short']);
    expect(findArchiveShotsAtPoint).toHaveBeenCalledTimes(1);

    // Triggering loadNearbyClips re-queries proximity hits and opens nearby clips view.
    await act(async () => {
      await result.current.loadNearbyClips();
    });
    expect(result.current.nearbyClipsOpen).toBe(true);
    expect(findArchiveAtPoint).toHaveBeenCalledTimes(2);
    expect(findArchiveAtPoint).toHaveBeenLastCalledWith(POINT_A, LANDMARK_PROXIMITY_RADIUS_M, true);
  });

  it('ignores stale in-flight shot responses when clicking a new point and resets on clearPointQuery', async () => {
    let resolveA!: (shots: ArchivePointShotMatch[]) => void;
    let resolveB!: (shots: ArchivePointShotMatch[]) => void;
    const findArchiveShotsAtPoint = vi
      .fn()
      .mockImplementationOnce(() => new Promise<ArchivePointShotMatch[]>((r) => { resolveA = r; }))
      .mockImplementationOnce(() => new Promise<ArchivePointShotMatch[]>((r) => { resolveB = r; }));
    const { result } = setupHook({ findArchiveShotsAtPoint });

    // Start Point A without awaiting its slow shot promise.
    act(() => {
      void result.current.queryAtPoint(POINT_A);
    });
    expect(result.current.pointShotsLoading).toBe(true);

    // Immediately click Point B while Point A shots are still in flight.
    act(() => {
      void result.current.queryAtPoint(POINT_B);
    });
    expect(findArchiveShotsAtPoint).toHaveBeenCalledTimes(2);
    expect(findArchiveShotsAtPoint).toHaveBeenLastCalledWith(POINT_B, {
      sortBy: 'closest-to-center',
      includeTrack: true,
    });

    // Late resolution for Point A must be discarded.
    await act(async () => {
      resolveA([makeShot({ clipKey: 'stale-a', startSec: 0, endSec: 5 })]);
    });
    expect(result.current.pointShots).toBeNull();

    // Resolution for Point B populates shots.
    await act(async () => {
      resolveB([makeShot({ clipKey: 'fresh-b', startSec: 2, endSec: 8 })]);
    });
    expect(result.current.pointShots?.map((s) => s.clipKey)).toEqual(['fresh-b']);

    // Clearing point query resets state.
    act(() => {
      result.current.clearPointQuery();
    });
    expect(result.current.pointTrayTab).toBe('shots');
    expect(result.current.pointShots).toBeNull();
    expect(result.current.pointHits).toBeNull();
    expect(result.current.pointQueryCoord).toBeNull();
    expect(result.current.nearbyClipsOpen).toBe(false);
  });
});
