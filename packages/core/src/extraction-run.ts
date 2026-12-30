import fs from 'node:fs';

import type { VideoProbe } from './ffmpeg.js';
import type { FfmpegToolPaths } from './ffmpeg-tools.js';
import { loadTelemetrySnapshotLookup } from './telemetry-snapshot.js';
import type { SnapshotLookup } from './telemetry-snapshot.js';

export interface ExtractionRunContext {
  /** Aborts on caller cancellation or on the first recorded error. */
  readonly signal: AbortSignal;
  readonly failed: boolean;
  recordError(err: unknown): void;
}

export interface RunWithTelemetryOptions {
  tools: FfmpegToolPaths;
  videoPath: string;
  probe: VideoProbe;
  includeTelemetry: boolean;
  signal?: AbortSignal;
  work: (run: ExtractionRunContext) => Promise<void>;
  /** Runs after a failure or cancellation, before the error is rethrown. */
  cleanup: () => void;
}

/** Reports whether a filesystem entry exists, without following symlinks. */
export function entryExists(targetPath: string): boolean {
  try {
    fs.lstatSync(targetPath);
    return true;
  } catch {
    return false;
  }
}

/** Best-effort removal of output files a run created before it failed or was canceled. */
export function removeNewOutputs(paths: Iterable<string>): void {
  for (const outPath of paths) {
    try {
      fs.rmSync(outPath, { force: true });
    } catch {
      // Cleanup must not mask the error that triggered it.
    }
  }
}

/**
 * Runs extraction work alongside the clip's telemetry load, latching the first
 * error so it aborts the rest, and returns the snapshot lookup on success.
 */
export async function runWithTelemetry(options: RunWithTelemetryOptions): Promise<SnapshotLookup> {
  const abortController = new AbortController();
  const signal = options.signal
    ? AbortSignal.any([options.signal, abortController.signal])
    : abortController.signal;
  let failed = false;
  let firstError: unknown = null;
  const recordError = (err: unknown): void => {
    if (!failed) {
      failed = true;
      firstError = err;
      abortController.abort();
    }
  };
  const run: ExtractionRunContext = {
    signal,
    get failed() {
      return failed;
    },
    recordError,
  };

  let snapshotAt: SnapshotLookup = () => null;
  const telemetryTask = options.includeTelemetry
    ? loadTelemetrySnapshotLookup(options.tools, options.videoPath, options.probe, signal).then(
        (lookup) => {
          snapshotAt = lookup;
        },
        recordError,
      )
    : Promise.resolve();

  await Promise.all([telemetryTask, options.work(run).catch(recordError)]);

  if (failed || options.signal?.aborted) {
    options.cleanup();
  }
  if (failed) {
    if (options.signal?.aborted) {
      throw options.signal.reason ?? firstError;
    }
    throw firstError;
  }
  options.signal?.throwIfAborted();
  return snapshotAt;
}
