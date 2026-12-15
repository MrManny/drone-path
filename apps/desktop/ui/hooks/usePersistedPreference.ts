'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';

import { classifyError, fromIpcFailure } from '../../shared/errors.js';
import type { IpcAck } from '../../shared/ipc.js';
import type { AppBridge } from '../lib/backend.js';
import { tryAppBridge } from '../lib/backend.js';

/**
 * How one preference is read from and written to the app bridge. Define it at
 * module level so its identity stays stable across renders.
 */
export interface PersistedPreference<T, Loaded = T> {
  initial: T;
  /** Returns undefined when the bridge lacks this preference. */
  load: (bridge: AppBridge) => Promise<Loaded> | undefined;
  /** Maps a stored value to state, or undefined to keep the current value. */
  accept: (loaded: Loaded) => T | undefined;
  /** Returns undefined when the bridge lacks this preference. */
  save: (bridge: AppBridge, value: T) => Promise<IpcAck | void> | undefined;
}

/**
 * Holds a bridge-persisted preference: loads it once on mount and saves every
 * change. A load that resolves after the user already changed the value is
 * ignored. Load and save failures keep the in-memory value; save failures are
 * reported as warnings. The third element sets state without saving.
 */
async function reportSaveFailure(pending: Promise<IpcAck | void>): Promise<void> {
  try {
    const ack = await pending;
    if (ack && !ack.ok) console.warn('preference save failed', fromIpcFailure(ack));
  } catch (error) {
    console.warn('preference save failed', classifyError(error));
  }
}

export function usePersistedPreference<T, Loaded = T>(
  preference: PersistedPreference<T, Loaded>,
): [T, (next: T) => void, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(preference.initial);
  const version = useRef(0);

  useEffect(() => {
    const bridge = tryAppBridge();
    if (!bridge) return;
    let cancelled = false;
    const loadedVersion = version.current;
    void (async () => {
      try {
        const pending = preference.load(bridge);
        if (!pending) return;
        const loaded = await pending;
        if (cancelled || version.current !== loadedVersion) return;
        const accepted = preference.accept(loaded);
        if (accepted !== undefined) setValue(accepted);
      } catch {
        // Keep the initial value if loading fails.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [preference]);

  const change = useCallback(
    (next: T) => {
      version.current += 1;
      setValue(next);
      const bridge = tryAppBridge();
      if (!bridge) return;
      const pending = preference.save(bridge, next);
      if (pending) void reportSaveFailure(pending);
    },
    [preference],
  );

  return [value, change, setValue];
}
