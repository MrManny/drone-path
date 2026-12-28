import { once } from 'node:events';
import { createRequire } from 'node:module';
import { Worker } from 'node:worker_threads';

import { afterEach, describe, expect, it } from 'vitest';

import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';
import { renderScene } from '../../../test/fixtures/render-scene.js';
import type { FrameMessage, RenderWorkerData } from '../src/render-worker.js';

const workerEntry = createRequire(import.meta.url).resolve('drone-path-engine/render-worker');
afterEach(cleanupTmpDirs);

describe('compiled render worker', () => {
  it.each(['raw', 'png'] as const)('renders distinct %s frames without mutating earlier replies', async (capture) => {
    const sceneData = renderScene({ lat: [66.51, 66.52], lon: [-100, -75], headingDeg: [0, 90] });
    const workerData: RenderWorkerData = { sceneData, tileCache: tmpDir(), capture };
    const worker = new Worker(workerEntry, { workerData });
    async function frame(index: number): Promise<Buffer> {
      const pending = once(worker, 'message');
      worker.postMessage(index);
      const [message] = await pending as [FrameMessage];
      return Buffer.from(message.bytes);
    }
    try {
      const first = await frame(0);
      const snapshot = Buffer.from(first);
      const second = await frame(1);
      expect(first).toEqual(snapshot);
      expect(second.equals(first)).toBe(false);
      if (capture === 'raw') {
        expect(first.length).toBe(sceneData.width * sceneData.height * 4);
        expect(first[3]).toBe(255);
      } else {
        expect(first.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      }
    } finally {
      await worker.terminate();
    }
  });
});
