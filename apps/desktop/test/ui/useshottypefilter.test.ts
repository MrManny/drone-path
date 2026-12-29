// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ShotType } from 'drone-path-core/shot-segmentation';
import type { StructuredError } from '../../shared/errors.js';
import type { ArchiveFlightDto, ArchiveQueryFilters } from '../../shared/ipc.js';
import { useBridgeCall } from '../../ui/hooks/useBridgeCall.js';
import { useShotTypeFilter } from '../../ui/hooks/useShotTypeFilter.js';
import { installBridge } from './harness.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete window.dronepath;
});

const FLIGHTS: readonly ArchiveFlightDto[] = [];

function setupHook(initial: { shotType: ShotType | ''; flights: readonly ArchiveFlightDto[] }) {
  const queryArchive = vi.fn();
  const queryArchiveClipPaths = vi.fn(async (filters?: ArchiveQueryFilters) =>
    filters?.segmentType === 'orbit' ? ['/clips/a.mp4', '/clips/b.mp4'] : ['/clips/c.mp4'],
  );
  installBridge({ queryArchive, queryArchiveClipPaths });
  const setError = vi.fn<(error: StructuredError | null) => void>();
  const mounted = { current: true };
  const hook = renderHook(
    ({ shotType, flights }) => useShotTypeFilter(shotType, flights, useBridgeCall(mounted, setError)),
    { initialProps: initial },
  );
  return { ...hook, queryArchive, queryArchiveClipPaths };
}

describe('useShotTypeFilter', () => {
  it('returns null without querying while no shot type is selected', () => {
    const { result, queryArchiveClipPaths } = setupHook({ shotType: '', flights: [] });
    expect(result.current).toBeNull();
    expect(queryArchiveClipPaths).not.toHaveBeenCalled();
  });

  it('resolves matching clip paths through the paths-only query and refetches on archive reloads', async () => {
    const { result, rerender, queryArchive, queryArchiveClipPaths } = setupHook({ shotType: 'orbit', flights: FLIGHTS });

    await waitFor(() => expect(result.current).toEqual(new Set(['/clips/a.mp4', '/clips/b.mp4'])));
    expect(queryArchiveClipPaths).toHaveBeenCalledWith({ segmentType: 'orbit' });

    rerender({ shotType: 'orbit', flights: [...FLIGHTS] });
    await waitFor(() => expect(queryArchiveClipPaths).toHaveBeenCalledTimes(2));

    rerender({ shotType: 'smooth-glide', flights: FLIGHTS });
    await waitFor(() => expect(result.current).toEqual(new Set(['/clips/c.mp4'])));
    expect(queryArchiveClipPaths).toHaveBeenLastCalledWith({ segmentType: 'smooth-glide' });
    expect(queryArchive).not.toHaveBeenCalled();
  });
});
