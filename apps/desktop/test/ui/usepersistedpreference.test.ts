// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { IpcAck } from '../../shared/ipc.js';
import { usePersistedPreference } from '../../ui/hooks/usePersistedPreference.js';
import type { PersistedPreference } from '../../ui/hooks/usePersistedPreference.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as { dronepath?: unknown }).dronepath;
});

function installBridge(
  getValue: () => Promise<number>,
  saveValue: (value: number) => Promise<IpcAck | void> = vi.fn(async (_value: number) => {}),
) {
  const bridge = { getValue: vi.fn(getValue), saveValue };
  (window as { dronepath?: unknown }).dronepath = bridge;
  return bridge;
}

type TestBridge = ReturnType<typeof installBridge>;

const PREFERENCE: PersistedPreference<number> = {
  initial: 1,
  load: (bridge) => (bridge as unknown as TestBridge).getValue(),
  accept: (loaded) => (loaded >= 0 ? loaded : undefined),
  save: (bridge, next) => (bridge as unknown as TestBridge).saveValue(next),
};

describe('usePersistedPreference', () => {
  it('loads an accepted stored value and saves changes', async () => {
    const bridge = installBridge(async () => 5);
    const { result } = renderHook(() => usePersistedPreference(PREFERENCE));

    await waitFor(() => expect(result.current[0]).toBe(5));
    act(() => result.current[1](7));
    expect(result.current[0]).toBe(7);
    expect(bridge.saveValue).toHaveBeenCalledWith(7);
  });

  it('keeps the initial value when the stored value is rejected or loading fails', async () => {
    const rejected = installBridge(async () => -1);
    const first = renderHook(() => usePersistedPreference(PREFERENCE));
    await waitFor(() => expect(rejected.getValue).toHaveBeenCalled());
    await act(async () => {});
    expect(first.result.current[0]).toBe(1);
    cleanup();

    const failing = installBridge(async () => {
      throw new Error('load failed');
    });
    const second = renderHook(() => usePersistedPreference(PREFERENCE));
    await waitFor(() => expect(failing.getValue).toHaveBeenCalled());
    await act(async () => {});
    expect(second.result.current[0]).toBe(1);
  });

  it('ignores a late load after the user changed the value', async () => {
    let resolveLoad: (value: number) => void = () => {};
    installBridge(() => new Promise<number>((resolve) => (resolveLoad = resolve)));
    const { result } = renderHook(() => usePersistedPreference(PREFERENCE));

    act(() => result.current[1](3));
    await act(async () => resolveLoad(9));
    expect(result.current[0]).toBe(3);
  });

  it('swallows save failures and sets local state without saving', async () => {
    const saveValue = vi.fn(async (_value: number) => {
      throw new Error('save failed');
    });
    installBridge(async () => 1, saveValue);
    const { result } = renderHook(() => usePersistedPreference(PREFERENCE));

    act(() => result.current[1](4));
    await act(async () => {});
    expect(result.current[0]).toBe(4);

    act(() => result.current[2]((prev) => prev + 1));
    expect(result.current[0]).toBe(5);
    expect(saveValue).toHaveBeenCalledTimes(1);
  });
  describe.for([
    {
      name: 'a rejected save',
      save: async (): Promise<IpcAck> => {
        throw new Error('disk gone');
      },
      code: 'BACKEND_ERROR',
    },
    {
      name: 'a failed ack',
      save: async (): Promise<IpcAck> => ({ ok: false, code: 'FS_DISK_FULL', detail: 'no space' }),
      code: 'FS_DISK_FULL',
    },
  ])('reports $name', ({ save, code }) => {
    it('warns and keeps the new value', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      installBridge(async () => 1, save);
      const { result } = renderHook(() => usePersistedPreference(PREFERENCE));

      act(() => result.current[1](6));
      await act(async () => {});
      expect(result.current[0]).toBe(6);
      expect(warn).toHaveBeenCalledWith('preference save failed', expect.objectContaining({ code }));
    });
  });
});
