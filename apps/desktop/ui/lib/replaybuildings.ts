import type { Map } from 'maplibre-gl';
import type { Bbox } from 'drone-path-core/geo';
import type { ReplayBuildingData } from 'drone-path-desktop/shared/ipc';

const BUILDINGS = 'replay-buildings';

export interface ReplayBuildingControls {
  bounds: Bbox | null;
  display: (data: ReplayBuildingData | null) => void;
}

export function replayBuildingControls(map: Map, bounds: Bbox | null): ReplayBuildingControls {
  function clear() {
    if (map.getLayer(BUILDINGS)) map.removeLayer(BUILDINGS);
    if (map.getSource(BUILDINGS)) map.removeSource(BUILDINGS);
  }

  return {
    bounds,
    display(data) {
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
            'fill-extrusion-color': ['to-color', ['get', 'building:colour'], '#b4afa7'],
          },
        }, 'replay-flight');
      } catch (error) {
        clear();
        throw error;
      }
    },
  };
}
