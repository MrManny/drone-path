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

/** Run a CLI invocation, capture the exitCode it set, then restore the previous value. */
export async function captureExitCode(run: () => Promise<unknown>): Promise<typeof process.exitCode> {
  const previous = process.exitCode;
  try {
    await run();
    return process.exitCode;
  } finally {
    process.exitCode = previous;
  }
}