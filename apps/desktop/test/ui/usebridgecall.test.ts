// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { StructuredError } from '../../shared/errors.js';
import { useBridgeCall } from '../../ui/hooks/useBridgeCall.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as { dronepath?: unknown }).dronepath;
});

function installBridge(bridge: Record<string, unknown>) {
  (window as { dronepath?: unknown }).dronepath = bridge;
}

function setup() {
  const mounted = { current: true };
  const setError = vi.fn<(error: StructuredError | null) => void>();
  const { result } = renderHook(() => useBridgeCall(mounted, setError));
  return { calls: result.current, mounted, setError };
}

describe('useBridgeCall run', () => {
  it('does nothing when the bridge lacks the method', async () => {
    installBridge({});
    const { calls, setError } = setup();
    const onStart = vi.fn();
    const onValue = vi.fn();
    await expect(
      calls.run('listArchiveRoots', [], { clearError: true, onStart, onValue }),
    ).resolves.toBeUndefined();
    expect(onStart).not.toHaveBeenCalled();
    expect(onValue).not.toHaveBeenCalled();
    expect(setError).not.toHaveBeenCalled();
  });

  it('clears the error, calls the bridge with its arguments, and returns the handled value', async () => {
    const scanArchive = vi.fn(async () => ({ ok: true as const, scanned: 2 }));
    installBridge({ scanArchive });
    const { calls, setError } = setup();
    const onSettled = vi.fn();
    const value = await calls.run('scanArchive', [['/a']], {
      clearError: true,
      onValue: (result) => (result.ok ? result.scanned : -1),
      onSettled,
    });
    expect(value).toBe(2);
    expect(scanArchive).toHaveBeenCalledWith(['/a']);
    expect(setError).toHaveBeenCalledExactlyOnceWith(null);
    expect(onSettled).toHaveBeenCalledOnce();
  });

  it('classifies thrown errors after running onThrow', async () => {
    installBridge({ listArchiveRoots: vi.fn(async () => Promise.reject(new Error('boom'))) });
    const { calls, setError } = setup();
    const onThrow = vi.fn();
    const onSettled = vi.fn();
    await calls.run('listArchiveRoots', [], { onValue: vi.fn(), onThrow, onSettled });
    expect(onThrow).toHaveBeenCalledOnce();
    expect(setError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: 'BACKEND_ERROR' }),
    );
    expect(onSettled).toHaveBeenCalledOnce();
  });

  it.for([
    ['unmounted', (ctx: { mounted: { current: boolean }; latest: { current: boolean } }) => {
      ctx.mounted.current = false;
    }],
    ['superseded', (ctx: { mounted: { current: boolean }; latest: { current: boolean } }) => {
      ctx.latest.current = false;
    }],
  ] as const)('drops results and errors once %s', async ([, makeStale]) => {
    let settle: (roots: string[]) => void = () => {};
    let fail: (e: Error) => void = () => {};
    installBridge({
      listArchiveRoots: vi
        .fn()
        .mockImplementationOnce(() => new Promise((resolve) => (settle = resolve)))
        .mockImplementationOnce(() => new Promise((_, reject) => (fail = reject))),
    });
    const { calls, mounted, setError } = setup();
    const latest = { current: true };
    const onValue = vi.fn();
    const onSettled = vi.fn();
    const options = { isLatest: () => latest.current, onValue, onSettled };

    const resolved = calls.run('listArchiveRoots', [], options);
    const rejected = calls.run('listArchiveRoots', [], options);
    makeStale({ mounted, latest });
    settle(['/a']);
    fail(new Error('late'));
    await expect(resolved).resolves.toBeUndefined();
    await expect(rejected).resolves.toBeUndefined();
    expect(onValue).not.toHaveBeenCalled();
    expect(onSettled).not.toHaveBeenCalled();
    expect(setError).not.toHaveBeenCalled();
  });
});

describe('useBridgeCall runAck', () => {
  it('passes ok results to onOk', async () => {
    installBridge({ pruneArchiveOffline: vi.fn(async () => ({ ok: true, removed: 3 })) });
    const { calls, setError } = setup();
    const removed = await calls.runAck('pruneArchiveOffline', [], { onOk: (r) => r.removed });
    expect(removed).toBe(3);
    expect(setError).not.toHaveBeenCalled();
  });

  it('reports failures through fromIpcFailure and then runs onFailure', async () => {
    installBridge({
      revealArchiveClip: vi.fn(async () => ({ ok: false, code: 'ARCHIVE_CLIP_OFFLINE', detail: 'gone' })),
    });
    const { calls, setError } = setup();
    const onOk = vi.fn();
    const outcome = await calls.runAck('revealArchiveClip', ['/a.mp4'], {
      onOk,
      onFailure: () => 'failed',
    });
    expect(outcome).toBe('failed');
    expect(onOk).not.toHaveBeenCalled();
    expect(setError).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: 'ARCHIVE_CLIP_OFFLINE', detail: 'gone' }),
    );
  });

  it('stays silent for user cancellations and expected failures', async () => {
    installBridge({
      pickArchiveFolder: vi.fn(async () => ({ ok: false, canceled: true })),
      scanArchive: vi.fn(async () => ({ ok: false, code: 'ARCHIVE_SCAN_CANCELED', detail: '' })),
    });
    const { calls, setError } = setup();
    const onFailure = vi.fn(() => false);
    await expect(calls.runAck('pickArchiveFolder', [], { onOk: () => true, onFailure })).resolves.toBe(
      false,
    );
    await calls.runAck('scanArchive', [], {
      onOk: vi.fn(),
      isExpectedFailure: (failure) => failure.code === 'ARCHIVE_SCAN_CANCELED',
      onFailure,
    });
    expect(onFailure).toHaveBeenCalledTimes(2);
    expect(setError).not.toHaveBeenCalled();
  });
});
