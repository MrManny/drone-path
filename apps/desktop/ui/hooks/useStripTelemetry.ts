'use client';

import { useMemo, useSyncExternalStore } from 'react';

import type { FrameSource } from '../lib/framestore.js';
import type { StripTelemetry, TelemetrySource } from '../lib/stripreadout.js';
import { sameStripTelemetry, stripTelemetryAt } from '../lib/stripreadout.js';

const STILL_FRAME: FrameSource = { get: () => 0, subscribe: () => () => {} };

// Returns the previous snapshot while the formatted values are unchanged, so
// `useSyncExternalStore` skips re-rendering on frames that look the same.
function stripSnapshot(
  source: Partial<TelemetrySource> | null | undefined,
  frame: FrameSource,
): () => StripTelemetry {
  let last: StripTelemetry | null = null;
  return () => {
    const next = stripTelemetryAt(source, frame.get());
    if (last === null || !sameStripTelemetry(last, next)) last = next;
    return last;
  };
}

/** Formats the strip readout at the playhead; re-renders only when the formatted values change. */
export function useStripTelemetry(
  source: Partial<TelemetrySource> | null | undefined,
  frame: FrameSource = STILL_FRAME,
  enabled = true,
): StripTelemetry {
  const effectiveSource = enabled ? source : null;
  const getSnapshot = useMemo(() => stripSnapshot(effectiveSource, frame), [effectiveSource, frame]);
  return useSyncExternalStore(frame.subscribe, getSnapshot, getSnapshot);
}
