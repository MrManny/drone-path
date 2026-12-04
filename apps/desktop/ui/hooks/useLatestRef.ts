'use client';

import { useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';

/**
 * Mirrors the latest render's value into a ref for stable event handlers and
 * effects. Syncing in a layout effect makes the value current before the
 * browser can dispatch any event after commit; passive effects leave a window
 * where handlers would read the previous render's value.
 */
export function useLatestRef<T>(value: T): RefObject<T> {
  const ref = useRef(value);
  useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}
