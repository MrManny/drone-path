import type { Map } from 'maplibre-gl';
import { expect, it, vi } from 'vitest';
import type { ReplayBuildingData } from '../../shared/ipc.js';
import { replayBuildingControls } from '../../ui/lib/replaybuildings.js';

const DATA: ReplayBuildingData = { type: 'FeatureCollection', features: [] };

it('places the extrusion under the flight layer and removes it with its source', () => {
  const map = {
    getLayer: vi.fn().mockReturnValueOnce(undefined).mockReturnValueOnce({}),
    getSource: vi.fn().mockReturnValueOnce(undefined).mockReturnValueOnce({}),
    addLayer: vi.fn(), addSource: vi.fn(), removeLayer: vi.fn(), removeSource: vi.fn(),
  };
  const layer = replayBuildingControls(map as unknown as Map, null);
  layer.display(DATA);
  expect(map.addSource).toHaveBeenCalledExactlyOnceWith('replay-buildings', expect.objectContaining({ type: 'geojson', data: DATA }));
  expect(map.addLayer).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    type: 'fill-extrusion', paint: {
      'fill-extrusion-base': ['get', 'base'],
      'fill-extrusion-height': ['get', 'height'],
      'fill-extrusion-color': ['to-color', ['get', 'building:colour'], '#b4afa7'],
    },
  }), 'replay-flight');
  layer.display(null);
  expect(map.removeLayer).toHaveBeenCalledExactlyOnceWith('replay-buildings');
  expect(map.removeSource).toHaveBeenCalledExactlyOnceWith('replay-buildings');
});
