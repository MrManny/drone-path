import type { LeafletApi, Scene, SceneData } from './scene.js';
import { createScene } from './scene.js';
import type { TrackPickHandlers } from './trackpicker.js';

export function bootScene(
  host: HTMLElement,
  data: SceneData,
  L: LeafletApi,
  opts?: { hudHost?: HTMLElement; trackPick?: TrackPickHandlers },
): Scene {
  const scene = createScene(host, data, { L, hudHost: opts?.hudHost, trackPick: opts?.trackPick });
  let disposed = false;
  let rafId: number | undefined;
  const baseDispose = scene.dispose.bind(scene);
  const booted: Scene = {
    setFrame: (i) => scene.setFrame(i),
    relayout: () => scene.relayout(),
    update: (next) => scene.update(next),
    ready: scene.ready,
    dispose: () => {
      disposed = true;
      if (rafId !== undefined) {
        cancelAnimationFrame(rafId);
        rafId = undefined;
      }
      baseDispose();
    },
  };
  // The pane size may only settle after creation; re-measure post-layout.
  rafId = requestAnimationFrame(() => {
    rafId = undefined;
    if (!disposed) booted.relayout();
  });
  return booted;
}
