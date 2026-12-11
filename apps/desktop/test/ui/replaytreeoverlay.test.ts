import type { Map } from 'maplibre-gl';
import { afterEach, expect, it, vi } from 'vitest';
import type { ReplayTreeInstance } from '../../shared/ipc.js';
import { showReplayTrees } from '../../ui/lib/replaytreeoverlay.js';

const { upload } = vi.hoisted(() => ({ upload: vi.fn() }));

vi.mock('../../ui/lib/replaytreelayer.js', () => ({
  REPLAY_TREES: 'replay-trees',
  TREE_INSTANCE_FLOATS: 7,
  replayTreeLayer: () => ({
    layer: { id: 'replay-trees', type: 'custom', renderingMode: '3d' },
    upload,
  }),
}));

const TREES: ReplayTreeInstance[] = [
  { lon: 0, lat: 0, height: 12, crown: 6, species: 'broadleaved', variant: 0, yaw: 0, tint: 1 },
  { lon: 0.001, lat: 0, height: 15, crown: 5, species: 'needleleaved', variant: 1, yaw: 1, tint: 1 },
];

afterEach(() => {
  vi.useRealTimers();
  upload.mockReset();
});

it('anchors trees to terrain as DEM tiles arrive (including sea-level 0) and cleans up on clear', () => {
  vi.useFakeTimers();
  const layers = new Set<string>();
  const map = {
    getCenter: () => ({ lng: 0, lat: 0 }),
    terrain: { getDrawnElevationForLngLat: vi.fn(), getCoverageIndex: vi.fn().mockReturnValue({}) },
    getLayer: (name: string) => layers.has(name),
    addLayer: vi.fn(({ id }: { id: string }) => layers.add(id)),
    removeLayer: vi.fn((id: string) => layers.delete(id)),
    on: vi.fn(),
    off: vi.fn(),
    triggerRepaint: vi.fn(),
  };

  map.terrain.getDrawnElevationForLngLat.mockImplementation(({ lng }) => lng < 0.0005 ? 0 : undefined);
  upload.mockReturnValue(true);

  const clear = showReplayTrees(map as unknown as Map, TREES);
  expect(map.addLayer).toHaveBeenCalledWith(expect.objectContaining({ id: 'replay-trees' }), 'replay-flight');
  expect(upload).toHaveBeenCalledTimes(1);
  // First upload has 1 broadleaved tree in bucket 0 and 0 in bucket 4.
  expect(upload.mock.calls[0][0][0]).toHaveLength(7);
  expect(upload.mock.calls[0][0][4]).toHaveLength(0);

  const render = map.on.mock.calls[0][1];
  map.terrain.getCoverageIndex.mockReturnValue({});
  map.terrain.getDrawnElevationForLngLat.mockReturnValue(42);
  render();
  render();
  vi.advanceTimersByTime(250);
  expect(upload).toHaveBeenCalledTimes(2);
  expect(upload.mock.calls[1][0][0]).toHaveLength(7);
  expect(upload.mock.calls[1][0][4]).toHaveLength(7);

  map.terrain.getCoverageIndex.mockReturnValue({});
  map.terrain.getDrawnElevationForLngLat.mockReturnValue(50);
  render();
  clear();
  vi.advanceTimersByTime(250);
  expect(upload).toHaveBeenCalledTimes(2);
  expect(map.off).toHaveBeenCalledWith('render', render);
  expect(map.removeLayer).toHaveBeenCalledWith('replay-trees');
});
