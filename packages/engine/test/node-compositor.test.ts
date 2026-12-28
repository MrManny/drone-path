import fs from 'node:fs';
import path from 'node:path';

import { createCanvas } from '@napi-rs/canvas';
import { afterEach, describe, expect, it } from 'vitest';

import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';
import { renderScene } from '../../../test/fixtures/render-scene.js';
import { createNodeCompositor } from '../src/node-compositor.js';
import { tilePaths } from '../src/tilecache.js';

afterEach(cleanupTmpDirs);

describe('native compositor', () => {
  it.each(['file', 'placeholder'] as const)('loads and composites a cached %s tile', async (kind) => {
    const cache = tmpDir();
    const tile = createCanvas(256, 256);
    const ctx = tile.getContext('2d');
    ctx.fillStyle = '#1278da';
    ctx.fillRect(0, 0, 256, 256);
    const file = tilePaths(cache, 'topo', { z: 1, x: 0, y: 0 })[kind];
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, tile.toBuffer('image/png'));

    const compositor = createNodeCompositor(renderScene(), cache);
    await compositor.ready;
    compositor.renderFrame(0);
    const bytes = compositor.canvas.data();
    const offset = (64 * 128 + 64) * 4;
    expect(bytes.length).toBe(128 * 128 * 4);
    expect([...bytes.subarray(offset, offset + 4)]).toEqual([18, 120, 218, 255]);
  });

  it.each(['missing', 'corrupt'])('renders the opaque background for a %s tile', async (kind) => {
    const cache = tmpDir();
    if (kind === 'corrupt') {
      const { file } = tilePaths(cache, 'topo', { z: 1, x: 0, y: 0 });
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, 'not a bitmap');
    }
    const scene = renderScene();
    const compositor = createNodeCompositor(scene, cache);
    await compositor.ready;
    compositor.renderFrame(0);
    const ctx = compositor.canvas.getContext('2d');
    const expected = createCanvas(1, 1).getContext('2d');
    expected.fillStyle = scene.tileSource.bg;
    expected.fillRect(0, 0, 1, 1);
    expect(ctx.getImageData(64, 64, 1, 1).data).toEqual(expected.getImageData(0, 0, 1, 1).data);
  });
});
