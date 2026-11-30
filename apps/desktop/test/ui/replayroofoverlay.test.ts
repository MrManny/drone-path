import type { Feature, MultiPolygon, Polygon, Position } from 'geojson';
import type { Map } from 'maplibre-gl';
import { afterEach, expect, it, vi } from 'vitest';
import type { ReplayBuildingData } from '../../shared/ipc.js';
import { replayBuildingControls } from '../../ui/lib/replaybuildings.js';

const { upload } = vi.hoisted(() => ({ upload: vi.fn() }));

vi.mock('../../ui/lib/replayrooflayer.js', () => ({
  REPLAY_ROOFS: 'replay-building-roofs',
  replayRoofLayer: () => ({
    layer: { id: 'replay-building-roofs', type: 'custom', renderingMode: '3d' },
    upload,
  }),
}));

const ROOFS = 'replay-building-roofs';
const FLAT = 'replay-buildings';
const WEST: Position[] = [[0, 0], [0.0002, 0], [0.0002, 0.0001], [0, 0.0001], [0, 0]];
const EAST: Position[] = WEST.map(([x, y]) => [x + 0.001, y]);
const HOLE: Position[] = [[0.00102, 0.00002], [0.00103, 0.00002], [0.00103, 0.00003],
  [0.00102, 0.00003], [0.00102, 0.00002]];
const PROPERTIES = { height: 20, base: 0, 'roof:shape': 'gabled' };

afterEach(() => {
  vi.unstubAllGlobals();
  upload.mockReset();
});

function fixture(geometry: Polygon | MultiPolygon) {
  const feature: Feature<Polygon | MultiPolygon> = { type: 'Feature', geometry, properties: PROPERTIES };
  const data: ReplayBuildingData = { type: 'FeatureCollection', features: [feature] };
  const layers = new Set<string>();
  let sourcePresent = false;
  const source = { setData: vi.fn().mockResolvedValue(undefined) };
  const map = {
    getCenter: () => ({ lng: 0, lat: 0 }),
    terrain: { getDrawnElevationForLngLat: vi.fn() },
    getLayer: (name: string) => layers.has(name),
    addLayer: vi.fn(({ id }: { id: string }) => layers.add(id)),
    removeLayer: vi.fn((id: string) => layers.delete(id)),
    getSource: () => sourcePresent ? source : undefined,
    addSource: vi.fn(() => { sourcePresent = true; }),
    removeSource: vi.fn(() => { sourcePresent = false; }),
    on: vi.fn(),
    off: vi.fn(),
  };
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  return { data, map, source, controls: replayBuildingControls(map as unknown as Map, null) };
}

it('keeps missing DEM pieces flat until their terrain arrives, including sea-level terrain', () => {
  const { controls, data, map, source } = fixture({ type: 'MultiPolygon', coordinates: [[WEST], [EAST]] });
  map.terrain.getDrawnElevationForLngLat.mockImplementation(({ lng }) => lng < 0.001 ? 0 : undefined);
  upload.mockReturnValue(true);
  controls.display(data);
  expect(map.addLayer).toHaveBeenCalledWith(expect.objectContaining({ id: FLAT }), 'replay-flight');
  expect(map.addLayer).toHaveBeenCalledWith(expect.objectContaining({ id: ROOFS }), 'replay-flight');
  expect(source.setData).toHaveBeenLastCalledWith({
    type: 'FeatureCollection',
    features: [expect.objectContaining({ geometry: { type: 'Polygon', coordinates: [EAST] } })],
  });
  const update = map.on.mock.calls[0][1];
  map.terrain.getDrawnElevationForLngLat.mockReturnValue(25);
  update();
  expect(source.setData).toHaveBeenLastCalledWith({ type: 'FeatureCollection', features: [] });
  expect(upload.mock.calls[1][0].length).toBe(2 * upload.mock.calls[0][0].length);
  expect(map.off).toHaveBeenCalledWith('idle', update);

  controls.display(null);
  expect(map.removeLayer.mock.calls).toEqual([[ROOFS], [FLAT]]);
  expect(map.removeSource).toHaveBeenCalledWith(FLAT);
  update();
  expect(upload).toHaveBeenCalledTimes(2);
});

it('keeps the complete flat footprint when custom graphics cannot allocate a mesh', () => {
  const { controls, data, map, source } = fixture({ type: 'Polygon', coordinates: [WEST] });
  map.terrain.getDrawnElevationForLngLat.mockReturnValue(0);
  upload.mockReturnValue(false);
  controls.display(data);
  expect(source.setData).toHaveBeenCalledExactlyOnceWith(data);
  expect(map.getLayer(ROOFS)).toBe(false);
  expect(map.getLayer(FLAT)).toBe(true);
  expect(map.off).toHaveBeenCalledWith('idle', expect.any(Function));
});

it('leaves courtyard holes intact while shaping a different component of a multipolygon', () => {
  const { controls, data, map, source } = fixture({ type: 'MultiPolygon', coordinates: [[WEST], [EAST, HOLE]] });
  map.terrain.getDrawnElevationForLngLat.mockReturnValue(20);
  upload.mockReturnValue(true);
  controls.display(data);
  expect(source.setData).toHaveBeenCalledExactlyOnceWith({
    type: 'FeatureCollection',
    features: [expect.objectContaining({ geometry: { type: 'Polygon', coordinates: [EAST, HOLE] } })],
  });
});
