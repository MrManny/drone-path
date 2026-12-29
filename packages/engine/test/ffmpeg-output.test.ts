import fs from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { outputMatchesSource } from '../src/ffmpeg-output.js';
import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';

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
});
