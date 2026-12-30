import type { MockInstance } from 'vitest';

import { vi } from 'vitest';

/** Spy a process stream write and silence it; restore with vi.restoreAllMocks(). */
function spyWrite(stream: 'stdout' | 'stderr'): MockInstance<typeof process.stdout.write> {
  return vi.spyOn(process[stream], 'write').mockReturnValue(true);
}

export function spyStdout(): MockInstance<typeof process.stdout.write> {
  return spyWrite('stdout');
}

export function spyStderr(): MockInstance<typeof process.stderr.write> {
  return spyWrite('stderr');
}

/**
 * Run a CLI invocation with the exit code cleared, return the code it set, and
 * restore the previous value. The reset mirrors the `process.exitCode = 0`
 * guards the migrated tests applied before calling main(); main() only writes
 * the code on failure paths, so the captured value is what this run set.
 */
export async function captureExitCode(run: () => Promise<unknown>): Promise<typeof process.exitCode> {
  const previous = process.exitCode;
  try {
    process.exitCode = 0;
    await run();
    return process.exitCode;
  } finally {
    process.exitCode = previous;
  }
}