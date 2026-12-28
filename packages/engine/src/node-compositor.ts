import { readFile } from 'node:fs/promises';

import { createCanvas, loadImage, Path2D } from '@napi-rs/canvas';
import type { Canvas, Image } from '@napi-rs/canvas';
import PQueue from 'p-queue';

import { createExportCompositor } from './renderer/export-compositor.js';
import type { SceneData } from './renderer/scene.js';
import { tilePaths } from './tilecache.js';

async function loadCachedTile(file: string, placeholder: string): Promise<Image | null> {
  try {
    const bytes = await readFile(file).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return readFile(placeholder);
    });
    return await loadImage(bytes);
  } catch {
    return null;
  }
}

export function createNodeCompositor(data: SceneData, tileCache: string) {
  const canvas = createCanvas(data.width, data.height);
  const tileReads = new PQueue({ concurrency: 16 });
  const compositor = createExportCompositor<Canvas, Image, Path2D>(canvas.getContext('2d'), data, {
    createCanvas(width, height) {
      const surface = createCanvas(width, height);
      return { canvas: surface, ctx: surface.getContext('2d') };
    },
    createPath2D: (svg) => new Path2D(svg),
    loadTile(z, x, y) {
      const { file, placeholder } = tilePaths(tileCache, data.style, { z, x, y });
      return tileReads.add(() => loadCachedTile(file, placeholder));
    },
  });
  return { ...compositor, canvas };
}
