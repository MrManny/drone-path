import fs from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { runTool } from 'drone-path-core/exec-tool';
import type * as ExecTool from 'drone-path-core/exec-tool';
import { isProbeUnavailable, outputMatchesSource } from '../src/ffmpeg-output.js';
import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';

vi.mock('drone-path-core/exec-tool', async (importOriginal) => {
  const actual = await importOriginal<typeof ExecTool>();
  return { ...actual, runTool: vi.fn(actual.runTool) };
});

afterEach(cleanupTmpDirs);

describe('outputMatchesSource', () => {
  function missingTools(dir: string) {
    return { ffmpeg: path.join(dir, 'no-such-ffmpeg'), ffprobe: path.join(dir, 'no-such-ffprobe') };
  }

  it('reports a missing output as not matching without running ffprobe', async () => {
    const dir = tmpDir();
    const matches = await outputMatchesSource(
      missingTools(dir),
      path.join(dir, 'clip.mp4'),
      path.join(dir, 'clip_map.mp4'),
    );
    expect(matches).toBe(false);
  });

  it('surfaces an ffprobe that cannot start instead of reporting a mismatch', async () => {
    const dir = tmpDir();
    const src = path.join(dir, 'clip.mp4');
    const out = path.join(dir, 'clip_map.mp4');
    fs.writeFileSync(out, '');
    const result = outputMatchesSource(missingTools(dir), src, out);
    await expect(result).rejects.toThrow(`cannot probe source ${src}`);
    await expect(result).rejects.toMatchObject({ cause: { code: 'ENOENT' } });
    await expect(result.catch((err: unknown) => isProbeUnavailable(err))).resolves.toBe(true);
  });

  it('rejects as canceled when the abort signal is already aborted', async () => {
    const dir = tmpDir();
    const src = path.join(dir, 'clip.mp4');
    const out = path.join(dir, 'clip_map.mp4');
    fs.writeFileSync(out, '');
    const result = outputMatchesSource(missingTools(dir), src, out, AbortSignal.abort());
    await expect(result).rejects.toThrow('render canceled');
    await expect(result).rejects.toMatchObject({ code: 'RENDER_CANCELED' });
  });

  function processError(code: unknown): Error {
    return Object.assign(new Error('ffprobe failed'), { code });
  }

  async function probeFailure(stage: 'source' | 'output', code: unknown): Promise<unknown> {
    const dir = tmpDir();
    const out = path.join(dir, 'clip_map.mp4');
    fs.writeFileSync(out, '');
    const tool = vi.mocked(runTool);
    if (stage === 'output') tool.mockResolvedValueOnce({ stdout: '30/1,10\n', stderr: '' });
    tool.mockRejectedValueOnce(processError(code));
    return outputMatchesSource(missingTools(dir), path.join(dir, 'clip.mp4'), out).catch(
      (err: unknown) => err,
    );
  }

  describe.for([
    ['ENOENT', 'ENOENT', true],
    ['EACCES', 'EACCES', true],
    ['a signal kill', null, true],
    ['a non-zero exit', 1, false],
    ['a codeless error', undefined, false],
  ] as const)('when probing the source fails with %s', ([, code, unavailable]) => {
    it(`${unavailable ? 'flags' : 'does not flag'} ffprobe as unavailable`, async () => {
      const err = await probeFailure('source', code);
      expect(err).toBeInstanceOf(Error);
      expect((err as Error).message).toMatch(/^cannot probe source /);
      expect(isProbeUnavailable(err)).toBe(unavailable);
    });
  });

  it('flags ffprobe as unavailable when probing an existing output cannot start', async () => {
    const err = await probeFailure('output', 'EACCES');
    expect((err as Error).message).toMatch(/^cannot probe existing output /);
    expect(isProbeUnavailable(err)).toBe(true);
  });

  it('reports a rejected existing output as not matching', async () => {
    await expect(probeFailure('output', 1)).resolves.toBe(false);
  });
});
