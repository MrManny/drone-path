'use client';

import { useMemo } from 'react';
import type { RefObject } from 'react';

import { classifyError, fromIpcFailure } from '../../shared/errors.js';
import type { StructuredError } from '../../shared/errors.js';
import type { InvokeMethodName, IpcCanceled, IpcFailure } from '../../shared/ipc.js';
import { tryBridgeMethod } from '../lib/backend.js';
import type { BridgeArgs, BridgeResult } from '../lib/backend.js';

type MaybePromise<T> = T | Promise<T>;
type AckFailure = IpcFailure | IpcCanceled;

type AckMethodName = {
  [K in InvokeMethodName]: BridgeResult<K> extends { ok: true } | AckFailure ? K : never;
}[InvokeMethodName];

interface BridgeCallLifecycle {
  /** Clears the shared error once the bridge capability is confirmed. */
  clearError?: boolean;
  /** Extra staleness guard; results are dropped once it turns false or the host unmounts. */
  isLatest?: () => boolean;
  onStart?: () => void;
  onThrow?: () => void;
  onSettled?: () => void;
}

export interface BridgeCallOptions<T, R> extends BridgeCallLifecycle {
  onValue: (value: T) => MaybePromise<R>;
}

export interface BridgeAckOptions<T, R> extends BridgeCallLifecycle {
  onOk: (value: T) => MaybePromise<R>;
  /** Failures for which no error is reported; user cancellations are always silent. */
  isExpectedFailure?: (failure: IpcFailure) => boolean;
  /** Runs after an `ok: false` result has been reported or ignored. */
  onFailure?: () => MaybePromise<R>;
}

export interface BridgeCalls {
  /** Calls a bridge method if available, dropping stale results and reporting thrown errors. */
  run<K extends InvokeMethodName, R = void>(
    method: K,
    args: BridgeArgs<K>,
    options: BridgeCallOptions<BridgeResult<K>, R>,
  ): Promise<R | undefined>;
  /** Like `run`, but also reports `ok: false` results through `fromIpcFailure`. */
  runAck<K extends AckMethodName, R = void>(
    method: K,
    args: BridgeArgs<K>,
    options: BridgeAckOptions<Extract<BridgeResult<K>, { ok: true }>, R>,
  ): Promise<R | undefined>;
}

export function useBridgeCall(
  mounted: RefObject<boolean>,
  setError: (error: StructuredError | null) => void,
): BridgeCalls {
  return useMemo(() => {
    async function run<K extends InvokeMethodName, R>(
      method: K,
      args: BridgeArgs<K>,
      options: BridgeCallOptions<BridgeResult<K>, R>,
    ): Promise<R | undefined> {
      const invoke = tryBridgeMethod(method);
      if (!invoke) return undefined;
      const isCurrent = () => mounted.current && (options.isLatest?.() ?? true);
      options.onStart?.();
      if (options.clearError) setError(null);
      try {
        const value = await invoke(...args);
        if (!isCurrent()) return undefined;
        return await options.onValue(value);
      } catch (e) {
        if (!isCurrent()) return undefined;
        options.onThrow?.();
        setError(classifyError(e));
        return undefined;
      } finally {
        if (isCurrent()) options.onSettled?.();
      }
    }

    function runAck<K extends AckMethodName, R>(
      method: K,
      args: BridgeArgs<K>,
      { onOk, isExpectedFailure, onFailure, ...lifecycle }: BridgeAckOptions<
        Extract<BridgeResult<K>, { ok: true }>,
        R
      >,
    ): Promise<R | undefined> {
      return run(method, args, {
        ...lifecycle,
        onValue: (value) => {
          const result = value as Extract<BridgeResult<K>, { ok: true }> | AckFailure;
          if (result.ok) return onOk(result);
          if (result.canceled !== true && !isExpectedFailure?.(result)) {
            setError(fromIpcFailure(result));
          }
          return onFailure?.();
        },
      });
    }

    return { run, runAck };
  }, [mounted, setError]);
}
