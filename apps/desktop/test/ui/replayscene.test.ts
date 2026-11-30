// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import type { CustomLayerInterface, Map as MapLibreMap, MapOptions } from 'maplibre-gl';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import { createReplayScene } from '../../ui/lib/replayscene.js';

const map = vi.hoisted(() => ({
  options: vi.fn<(options: MapOptions) => void>(),
  listeners: new Map<string, (event?: unknown) => void>(),
  triggerRepaint: vi.fn(),
  remove: vi.fn(),
}));

vi.mock('maplibre-gl', () => ({
  Map: class {
    constructor(options: MapOptions) {
      map.options(options);
    }
    on(event: string, listener: (event?: unknown) => void) {
      map.listeners.set(event, listener);
    }
    queryTerrainElevation() {
      return 500;
    }
    addLayer(layer: CustomLayerInterface) {
      const gl = { createProgram: () => null } as unknown as WebGL2RenderingContext;
      layer.onAdd?.(this as unknown as MapLibreMap, gl);
    }
    triggerRepaint = map.triggerRepaint;
    remove = map.remove;
  },
  MercatorCoordinate: { fromLngLat: () => ({ x: 0.5, y: 0.5, z: 0, meterInMercatorCoordinateUnits: () => 1 }) },
  setMaxParallelImageRequests: vi.fn(),
  setWorkerUrl: vi.fn(),
}));

it('reports a graphics initialization failure and never hands off to 3D', () => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
  const onReady = vi.fn();
  const onError = vi.fn();
  const scene = createReplayScene({
    host: document.createElement('div'),
    data: { lat: [0], lon: [0], trailColor: null } as SceneData,
    altitude: [],
    onReady,
    onError,
  });
  try {
    const loaded = map.listeners.get('sourcedata')!;
    const idle = map.listeners.get('idle')!;
    const coord = { canonical: { z: 1, x: 1, y: 1 } };
    loaded({ sourceId: 'imagery', coord, tile: { state: 'loaded' } });
    loaded({ sourceId: 'terrain', coord, tile: { state: 'loaded', dem: {} } });
    idle();
    expect(onError).toHaveBeenCalledExactlyOnceWith(new Error('unable to create replay program'));
    expect(onReady).not.toHaveBeenCalled();

    idle();
    scene.setFrame(1);
    vi.runAllTimers();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onReady).not.toHaveBeenCalled();
    expect(map.triggerRepaint).not.toHaveBeenCalled();
  } finally {
    scene.dispose();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});


it.for([
  { longitude: [179.9, -179.8], bounds: [[179.9, 10], [180.2, 10.1]] },
  { longitude: [-179.8, 179.9], bounds: [[-180.1, 10], [-179.8, 10.1]] },
])('keeps the route local and allows world wrapping across the dateline: $longitude', ({ longitude, bounds }) => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
  const lat = longitude[0] > 0 ? [10, 10.1] : [10.1, 10];
  const scene = createReplayScene({
    host: document.createElement('div'),
    data: { lat, lon: longitude, trailColor: null } as SceneData,
    altitude: [],
    onReady: vi.fn(),
    onError: vi.fn(),
  });
  try {
    const options = map.options.mock.lastCall![0];
    expect(options.renderWorldCopies).not.toBe(false);
    expect(options.bounds).toEqual(bounds);
  } finally {
    scene.dispose();
    vi.unstubAllGlobals();
  }
});
