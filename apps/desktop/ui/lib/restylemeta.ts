import { appearanceOf } from 'drone-path-engine/config';
import type { RenderConfig } from 'drone-path-engine/config';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import { restyleSceneData } from 'drone-path-engine/restyle';
import type { RestyleMeta } from 'drone-path-engine/restyle';
import type { UiSession } from '../../shared/ipc.js';

export function restyleMeta(session: UiSession): RestyleMeta {
  if (!session.bbox) {
    throw new Error('session has no map bbox');
  }
  return {
    fps: session.video.fps,
    frames: session.video.frames,
    tileBase: session.tileBase,
    bbox: session.bbox,
  };
}

export function restyleSession(
  session: UiSession,
  config: RenderConfig,
  size?: { width: number; height: number },
): SceneData {
  if (!session.scene) {
    throw new Error('session has no map scene');
  }
  return restyleSceneData(session.scene, appearanceOf(config), restyleMeta(session), size);
}
