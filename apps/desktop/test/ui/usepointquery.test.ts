// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { StructuredError } from '../../shared/errors.js';
import type { ArchiveNearHit, ArchivePointShotMatch } from '../../shared/ipc.js';
import { useBridgeCall } from '../../ui/hooks/useBridgeCall.js';
import { usePointQuery } from '../../ui/hooks/usePointQuery.js';
import { DEFAULT_POINT_SHOT_FILTERS } from '../../ui/lib/pointshots.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as { dronepath?: unknown }).dronepath;
});

const POINT_A = { lat: 46.601, lon: 14.201 };
const POINT_B = { lat: 46.605, lon: 14.205 };

function makeShot(
  overrides: Partial<ArchivePointShotMatch> & Pick<ArchivePointShotMatch, 'clipKey' | 'startSec' | 'endSec'>,
): ArchivePointShotMatch {
  return {
    clip: {
      path: `/clips/${overrides.clipKey}.mp4`,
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

function setupHook(bridgeOverrides: {
  findArchiveAtPoint?: ReturnType<typeof vi.fn>;
  findArchiveShotsAtPoint?: ReturnType<typeof vi.fn>;
} = {}) {
  const findArchiveAtPoint =
    bridgeOverrides.findArchiveAtPoint ?? vi.fn(async (): Promise<ArchiveNearHit[]> => [HIT_A]);
  const findArchiveShotsAtPoint =
    bridgeOverrides.findArchiveShotsAtPoint ?? vi.fn(async (): Promise<ArchivePointShotMatch[]> => []);
  (window as { dronepath?: unknown }).dronepath = {
    findArchiveAtPoint,
    findArchiveShotsAtPoint,
  };
  const setError = vi.fn<(error: StructuredError | null) => void>();
  const { result } = renderHook(() => {
    const mounted = { current: true };
    const bridgeCalls = useBridgeCall(mounted, setError);
    return usePointQuery(bridgeCalls);
  });
  return { result, findArchiveAtPoint, findArchiveShotsAtPoint, setError };
}

describe('usePointQuery lazy Shots loading and client-side filtering', () => {
  it('queries only findArchiveAtPoint on Recordings tab, then lazy-loads unfiltered shots once when switching to Shots', async () => {
    const shotsA = [
      makeShot({ clipKey: 'k-short', startSec: 1, endSec: 3, durationSec: 2, motionType: 'orbit', smoothness: 0.9, meanCenterDistancePct: 40 }),
      makeShot({ clipKey: 'k-long', startSec: 10, endSec: 16, durationSec: 6, motionType: 'smooth-glide', smoothness: 0.75, meanCenterDistancePct: 10 }),
    ];
    const findArchiveShotsAtPoint = vi.fn(async () => shotsA);
    const { result, findArchiveAtPoint } = setupHook({ findArchiveShotsAtPoint });

    await act(async () => {
      await result.current.queryAtPoint(POINT_A, 120);
    });

    expect(findArchiveAtPoint).toHaveBeenCalledTimes(1);
    expect(findArchiveAtPoint).toHaveBeenCalledWith(POINT_A, 120, true);
    expect(findArchiveShotsAtPoint).not.toHaveBeenCalled();
    expect(result.current.pointShots).toBeNull();
    expect(result.current.pointShotsLoading).toBe(false);

    await act(async () => {
      result.current.setPointTrayTab('shots');
    });

    expect(findArchiveShotsAtPoint).toHaveBeenCalledTimes(1);
    expect(findArchiveShotsAtPoint).toHaveBeenCalledWith(POINT_A, { sortBy: 'duration', includeTrack: true });
    expect(result.current.pointShots?.map((s) => s.clipKey)).toEqual(['k-long', 'k-short']);

    // Switching Recordings -> Shots on the same point reuses cached shots with zero extra IPC calls.
    await act(async () => {
      result.current.setPointTrayTab('recordings');
      result.current.setPointTrayTab('shots');
    });
    expect(findArchiveShotsAtPoint).toHaveBeenCalledTimes(1);

    // Changing filters and sort updates derived pointShots client-side with zero extra IPC calls.
    act(() => {
      result.current.setPointShotFilters({
        ...DEFAULT_POINT_SHOT_FILTERS,
        sortBy: 'smoothness',
      });
    });
    expect(result.current.pointShots?.map((s) => s.clipKey)).toEqual(['k-short', 'k-long']);

    act(() => {
      result.current.setPointShotFilters({
        minDurationSec: 4,
        segmentType: 'smooth-glide',
        minSmoothness: 0.7,
        sortBy: 'closest-to-center',
      });
    });
    expect(result.current.pointShots?.map((s) => s.clipKey)).toEqual(['k-long']);

    act(() => {
      result.current.clearPointShotFilters();
    });
    expect(result.current.pointShotFilters).toEqual({
      ...DEFAULT_POINT_SHOT_FILTERS,
      sortBy: 'closest-to-center',
    });
    expect(result.current.pointShots?.map((s) => s.clipKey)).toEqual(['k-long', 'k-short']);
    expect(findArchiveShotsAtPoint).toHaveBeenCalledTimes(1);
  });

  it('clears cached shots without eagerly fetching when clicking a new point on Recordings, and ignores stale in-flight responses', async () => {
    let resolveA!: (shots: ArchivePointShotMatch[]) => void;
    let resolveB!: (shots: ArchivePointShotMatch[]) => void;
    const findArchiveShotsAtPoint = vi
      .fn()
      .mockImplementationOnce(() => new Promise<ArchivePointShotMatch[]>((r) => { resolveA = r; }))
      .mockImplementationOnce(() => new Promise<ArchivePointShotMatch[]>((r) => { resolveB = r; }));
    const { result } = setupHook({ findArchiveShotsAtPoint });

    await act(async () => {
      await result.current.queryAtPoint(POINT_A);
    });
    act(() => {
      result.current.setPointTrayTab('shots');
    });
    expect(result.current.pointShotsLoading).toBe(true);

    // Switch back to Recordings and click Point B while Point A shots are still in flight.
    act(() => {
      result.current.setPointTrayTab('recordings');
    });
    await act(async () => {
      await result.current.queryAtPoint(POINT_B);
    });
    expect(findArchiveShotsAtPoint).toHaveBeenCalledTimes(1);
    expect(result.current.pointShots).toBeNull();
    expect(result.current.pointShotsLoading).toBe(false);

    // Late resolution for Point A must be discarded.
    await act(async () => {
      resolveA([makeShot({ clipKey: 'stale-a', startSec: 0, endSec: 5 })]);
    });
    expect(result.current.pointShots).toBeNull();

    // Switching to Shots for Point B triggers a fresh fetch; clicking Point A while on Shots discards Point B if still pending.
    act(() => {
      result.current.setPointTrayTab('shots');
    });
    expect(findArchiveShotsAtPoint).toHaveBeenCalledTimes(2);
    expect(findArchiveShotsAtPoint).toHaveBeenLastCalledWith(POINT_B, { sortBy: 'duration', includeTrack: true });
    await act(async () => {
      resolveB([makeShot({ clipKey: 'fresh-b', startSec: 2, endSec: 8 })]);
    });
    expect(result.current.pointShots?.map((s) => s.clipKey)).toEqual(['fresh-b']);

    // Clearing point query resets activeTab, cached shots, and loading state.
    act(() => {
      result.current.clearPointQuery();
    });
    expect(result.current.pointTrayTab).toBe('recordings');
    expect(result.current.pointShots).toBeNull();
    expect(result.current.pointQueryCoord).toBeNull();
  });

  it('does not start duplicate shot requests while in-flight on repeated tab toggles', async () => {
    let resolveShots!: (shots: ArchivePointShotMatch[]) => void;
    const findArchiveShotsAtPoint = vi.fn(
      () => new Promise<ArchivePointShotMatch[]>((r) => { resolveShots = r; }),
    );
    const { result } = setupHook({ findArchiveShotsAtPoint });

    await act(async () => {
      await result.current.queryAtPoint(POINT_A);
    });
    act(() => {
      result.current.setPointTrayTab('shots');
      result.current.setPointTrayTab('recordings');
      result.current.setPointTrayTab('shots');
    });
    expect(findArchiveShotsAtPoint).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveShots([makeShot({ clipKey: 'k1', startSec: 0, endSec: 5 })]);
    });
    expect(result.current.pointShots?.map((s) => s.clipKey)).toEqual(['k1']);
  });
});
