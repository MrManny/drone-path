import type { Map } from 'maplibre-gl';
import type { Bbox } from 'drone-path-core/geo';
import type { ReplayBuildingData, ReplayTreeInstance } from 'drone-path-desktop/shared/ipc';

import { DEFAULT_BUILDING_COLOR, showReplayRoofs } from './replayroofoverlay.js';
import { showReplayTrees } from './replaytreeoverlay.js';

const BUILDINGS = 'replay-buildings';

export interface ReplayBuildingControls {
  bounds: Bbox | null;
  display: (data: ReplayBuildingData | null, trees?: readonly ReplayTreeInstance[]) => void;
}

export function replayBuildingControls(map: Map, bounds: Bbox | null): ReplayBuildingControls {
  let clearRoofs = () => {};
  let clearTrees = () => {};

  function clear() {
    clearRoofs();
    clearRoofs = () => {};
    clearTrees();
    clearTrees = () => {};
    if (map.getLayer(BUILDINGS)) map.removeLayer(BUILDINGS);
    if (map.getSource(BUILDINGS)) map.removeSource(BUILDINGS);
  }

  return {
    bounds,
    display(data, trees = []) {
      clear();
      if (!data) return;
      map.addSource(BUILDINGS, { type: 'geojson', data, attribution: '© OpenStreetMap contributors' });
      try {
        map.addLayer({
          id: BUILDINGS,
          type: 'fill-extrusion',
          source: BUILDINGS,
          paint: {
            'fill-extrusion-base': ['get', 'base'],
            'fill-extrusion-height': ['get', 'height'],
            'fill-extrusion-color': ['to-color', ['get', 'building:colour'], DEFAULT_BUILDING_COLOR],
          },
        }, 'replay-flight');
      } catch (error) {
        clear();
        throw error;
      }
      clearRoofs = showReplayRoofs(map, BUILDINGS, data);
      clearTrees = showReplayTrees(map, trees);
    },
  };
}
