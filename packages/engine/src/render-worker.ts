import { parentPort, workerData } from 'node:worker_threads';

import { createNodeCompositor } from './node-compositor.js';
import type { SceneData } from './renderer/scene.js';

export interface RenderWorkerData {
  sceneData: SceneData;
  tileCache: string;
}

export interface FrameMessage {
  bytes: ArrayBuffer;
}

if (parentPort) {
  const port = parentPort;
  const { sceneData, tileCache } = workerData as RenderWorkerData;
  const compositor = createNodeCompositor(sceneData, tileCache);
  await compositor.ready;
  port.on('message', (index: number) => {
    compositor.renderFrame(index);
    // The canvas's native pixel buffer is reused for the next frame and is not
    // transferable, so each reply carries its own copy.
    const bytes = Uint8Array.from(compositor.canvas.data()).buffer;
    port.postMessage({ bytes } satisfies FrameMessage, [bytes]);
  });
}
