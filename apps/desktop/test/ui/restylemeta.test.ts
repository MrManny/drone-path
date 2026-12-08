import { describe, expect, it } from 'vitest';

import type { UiSession } from '../../shared/ipc.js';
import { restyleMeta, restyleSession } from '../../ui/lib/restylemeta.js';
import { DEFAULT_CONFIG } from 'drone-path-engine/config';

const SESSION = {
  video: { src: 'app://bundle/media/video', fps: 30, frames: 300, width: 1280, height: 720 },
  tileBase: 'app://bundle/tiles',
  bbox: { minLat: 46.605, maxLat: 46.615, minLon: 14.255, maxLon: 14.265 },
} as unknown as UiSession;

describe('restyleMeta', () => {
  it('takes the rate and count from the video and the tiles and bbox from the session', () => {
    expect(restyleMeta(SESSION)).toEqual({
      fps: 30,
      frames: 300,
      tileBase: 'app://bundle/tiles',
      bbox: { minLat: 46.605, maxLat: 46.615, minLon: 14.255, maxLon: 14.265 },
    });
  });

  it('throws clearly when session has no map bbox or scene (#684)', () => {
    const noGps = { ...SESSION, scene: null, bbox: null } as UiSession;
    expect(() => restyleMeta(noGps)).toThrow('session has no map bbox');
    expect(() => restyleSession(noGps, DEFAULT_CONFIG)).toThrow('session has no map scene');
  });
});
