import fs from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';
import { indexedClipPathCandidates } from '../src/clip-lookup.js';

afterEach(cleanupTmpDirs);

describe('indexedClipPathCandidates', () => {
  it('puts the realpath of an online clip first', () => {
    const dir = fs.realpathSync(tmpDir());
    const real = path.join(dir, 'real');
    fs.mkdirSync(real);
    fs.writeFileSync(path.join(real, 'DJI_0001.MP4'), '');
    fs.symlinkSync(real, path.join(dir, 'link'), 'dir');

    const candidates = indexedClipPathCandidates(path.join(dir, 'link', 'DJI_0001.MP4'));

    expect(candidates).toEqual([path.join(real, 'DJI_0001.MP4'), path.join(dir, 'link', 'DJI_0001.MP4')]);
  });

  it('resolves an offline clip through its folder realpath', () => {
    const dir = fs.realpathSync(tmpDir());
    const real = path.join(dir, 'real');
    fs.mkdirSync(real);
    fs.symlinkSync(real, path.join(dir, 'link'), 'dir');

    const candidates = indexedClipPathCandidates(path.join(dir, 'link', 'DJI_0002.MP4'));

    expect(candidates[0]).toBe(path.join(real, 'DJI_0002.MP4'));
  });

  it('keeps the resolved and raw forms of a relative path that cannot be found', () => {
    const relative = path.join('missing-folder', 'DJI_0003.MP4');

    expect(indexedClipPathCandidates(relative)).toEqual([path.resolve(relative), relative]);
  });
});
