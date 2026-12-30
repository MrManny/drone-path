import fs from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { cleanupTmpDirs, probeFixture, tmpDir } from '../../../test/fixtures/core.js';
import { entryExists, removeNewOutputs, runWithTelemetry } from '../src/extraction-run.js';
import type { RunWithTelemetryOptions } from '../src/extraction-run.js';
import type { FfmpegToolPaths } from '../src/ffmpeg-tools.js';
import * as telemetrySnapshot from '../src/telemetry-snapshot.js';
import type { TelemetrySnapshot } from '../src/telemetry-snapshot.js';

vi.mock('../src/telemetry-snapshot.js', { spy: true });

const tools: FfmpegToolPaths = { ffmpeg: '/opt/ff/ffmpeg', ffprobe: '/opt/ff/ffprobe' };

const snapshot: TelemetrySnapshot = {
  lat: 1,
  lon: 2,
  altRelM: null,
  altAbsM: null,
  speedMps: null,
  headingDeg: null,
  gimbalPitchDeg: null,
  gimbalYawDeg: null,
  iso: null,
  shutterTime: null,
};

function runOptions(overrides: Partial<RunWithTelemetryOptions> = {}): RunWithTelemetryOptions {
  return {
    tools,
    videoPath: '/videos/DJI_0001.MP4',
    probe: probeFixture(),
    includeTelemetry: false,
    work: async () => {},
    cleanup: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
});

afterEach(cleanupTmpDirs);

describe('entryExists', () => {
  it('reports files and dangling symlinks as present and missing paths as absent', () => {
    const dir = tmpDir();
    const file = path.join(dir, 'a.jpg');
    fs.writeFileSync(file, 'x');
    const link = path.join(dir, 'dangling.jpg');
    fs.symlinkSync(path.join(dir, 'missing-target.jpg'), link);

    expect(entryExists(file)).toBe(true);
    expect(entryExists(link)).toBe(true);
    expect(entryExists(path.join(dir, 'missing.jpg'))).toBe(false);
  });
});

describe('removeNewOutputs', () => {
  it('removes the given files and ignores ones that are already gone', () => {
    const dir = tmpDir();
    const file = path.join(dir, 'a.jpg');
    fs.writeFileSync(file, 'x');

    removeNewOutputs([file, path.join(dir, 'missing.jpg')]);

    expect(fs.existsSync(file)).toBe(false);
  });

  it('does not throw when removal fails', () => {
    vi.spyOn(fs, 'rmSync').mockImplementation(() => {
      throw new Error('busy');
    });

    expect(() => removeNewOutputs(['/out/a.jpg'])).not.toThrow();
  });
});

describe('runWithTelemetry', () => {
  it('returns a null lookup without loading telemetry when it is not requested', async () => {
    const cleanup = vi.fn();

    const lookup = await runWithTelemetry(runOptions({ cleanup }));

    expect(lookup(0, 0)).toBeNull();
    expect(telemetrySnapshot.loadTelemetrySnapshotLookup).not.toHaveBeenCalled();
    expect(cleanup).not.toHaveBeenCalled();
  });

  it('returns the loaded lookup and passes the run signal to the telemetry load', async () => {
    vi.mocked(telemetrySnapshot.loadTelemetrySnapshotLookup).mockResolvedValue(() => snapshot);
    let workSignal: AbortSignal | undefined;

    const lookup = await runWithTelemetry(
      runOptions({
        includeTelemetry: true,
        work: async (run) => {
          workSignal = run.signal;
        },
      }),
    );

    expect(lookup(0, 0)).toBe(snapshot);
    expect(telemetrySnapshot.loadTelemetrySnapshotLookup).toHaveBeenCalledWith(
      tools,
      '/videos/DJI_0001.MP4',
      expect.anything(),
      workSignal,
    );
  });

  it('keeps the first error, aborts the run signal, and cleans up', async () => {
    const cleanup = vi.fn();
    const first = new Error('first');
    let aborted = false;

    await expect(
      runWithTelemetry(
        runOptions({
          cleanup,
          work: async (run) => {
            run.recordError(first);
            aborted = run.signal.aborted;
            expect(run.failed).toBe(true);
            throw new Error('second');
          },
        }),
      ),
    ).rejects.toBe(first);
    expect(aborted).toBe(true);
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it('fails the run when the telemetry load fails', async () => {
    const failure = new Error('telemetry failed');
    vi.mocked(telemetrySnapshot.loadTelemetrySnapshotLookup).mockRejectedValue(failure);
    const cleanup = vi.fn();

    await expect(
      runWithTelemetry(runOptions({ includeTelemetry: true, cleanup })),
    ).rejects.toBe(failure);
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it('prefers the caller abort reason over the recorded error', async () => {
    const controller = new AbortController();
    const reason = new Error('canceled');
    const cleanup = vi.fn();

    await expect(
      runWithTelemetry(
        runOptions({
          signal: controller.signal,
          cleanup,
          work: async (run) => {
            controller.abort(reason);
            run.recordError(new Error('ffmpeg killed'));
          },
        }),
      ),
    ).rejects.toBe(reason);
    expect(cleanup).toHaveBeenCalledOnce();
  });

  it('cleans up and rethrows a caller abort when the work recorded no error', async () => {
    const controller = new AbortController();
    const reason = new Error('canceled');
    const cleanup = vi.fn();

    await expect(
      runWithTelemetry(
        runOptions({
          signal: controller.signal,
          cleanup,
          work: async () => {
            controller.abort(reason);
          },
        }),
      ),
    ).rejects.toBe(reason);
    expect(cleanup).toHaveBeenCalledOnce();
  });
});
