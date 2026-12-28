import { parentPort, workerData } from 'node:worker_threads';

import type { CaptureFormat } from './config.js';
import { createNodeCompositor } from './node-compositor.js';
import type { SceneData } from './renderer/scene.js';

export interface RenderWorkerData {
  sceneData: SceneData;
  tileCache: string;
  capture: CaptureFormat;
}

export interface FrameMessage {
  bytes: ArrayBuffer;
}

if (parentPort) {
  const port = parentPort;
  const { sceneData, tileCache, capture } = workerData as RenderWorkerData;
  const compositor = createNodeCompositor(sceneData, tileCache);
  await compositor.ready;
  port.on('message', (index: number) => {
    compositor.renderFrame(index);
    const { canvas } = compositor;
    const nativeBytes = capture === 'png' ? canvas.toBuffer('image/png') : canvas.data();
    // A native or pooled buffer may not be transferable or may back the canvas.
    const bytes = Uint8Array.from(nativeBytes).buffer;
    port.postMessage({ bytes } satisfies FrameMessage, [bytes]);
  });
}
