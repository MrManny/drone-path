export interface ProgressThrottle<T> {
  push(value: T): void;
  flush(): void;
  cancel(): void;
}

/**
 * Leading + trailing throttle: the first value after a quiet interval is sent at once,
 * later values within the interval collapse into one trailing send of the latest value.
 * Callers flush before a terminal event so the last count is never dropped.
 */
export function createProgressThrottle<T>(
  emit: (value: T) => void,
  intervalMs: number,
  now: () => number = Date.now,
): ProgressThrottle<T> {
  let lastEmitMs = Number.NEGATIVE_INFINITY;
  let pending: { value: T } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = (): void => {
    if (timer === null) return;
    clearTimeout(timer);
    timer = null;
  };

  const send = (value: T): void => {
    pending = null;
    lastEmitMs = now();
    emit(value);
  };

  const flush = (): void => {
    clearTimer();
    if (pending !== null) send(pending.value);
  };

  return {
    push(value: T): void {
      const waitMs = lastEmitMs + intervalMs - now();
      if (waitMs <= 0 && timer === null) {
        send(value);
        return;
      }
      pending = { value };
      timer ??= setTimeout(flush, Math.max(waitMs, 0));
    },
    flush,
    cancel(): void {
      clearTimer();
      pending = null;
    },
  };
}
