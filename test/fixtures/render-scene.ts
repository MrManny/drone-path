import type { SceneData } from 'drone-path-engine/renderer/scene';
import { TILE_SOURCES } from 'drone-path-engine/tilesources';

export function renderScene(patch: Partial<SceneData> = {}): SceneData {
  return {
    width: 128, height: 128, zoom: 1, style: 'topo', view: 'overview', trailColor: null,
    center: { lat: 66.51326, lon: -90 },
    tileSource: TILE_SOURCES.topo, tileUrl: '', attribution: '',
    lat: [], lon: [], alt: [], speed: [], headingDeg: [],
    trailLat: [], trailLon: [], trailFrame: [],
    hud: { heading: false, alt: false, speed: false },
    ...patch,
  };
}
