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
  setCenterClampedToGround: vi.fn(),
  jumpTo: vi.fn(),
  createProgram: vi.fn<() => object | null>(() => null),
  fromLngLat: vi.fn(() => ({ x: 0.5, y: 0.5, z: 0, meterInMercatorCoordinateUnits: () => 1e-6 })),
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
      const gl = {
        createProgram: map.createProgram,
        createShader: () => ({}),
        shaderSource: vi.fn(),
        compileShader: vi.fn(),
        getShaderParameter: () => true,
        attachShader: vi.fn(),
        linkProgram: vi.fn(),
        getProgramParameter: () => true,
        deleteShader: vi.fn(),
        deleteProgram: vi.fn(),
        deleteBuffer: vi.fn(),
        deleteVertexArray: vi.fn(),
        createBuffer: () => ({}),
        createVertexArray: () => ({}),
        getUniformLocation: () => ({}),
        bindVertexArray: vi.fn(),
        bindBuffer: vi.fn(),
        bufferData: vi.fn(),
        enableVertexAttribArray: vi.fn(),
        vertexAttribPointer: vi.fn(),
      } as unknown as WebGL2RenderingContext;
      layer.onAdd?.(this as unknown as MapLibreMap, gl);
    }
    setCenterClampedToGround = map.setCenterClampedToGround;
    jumpTo = map.jumpTo;
    dragRotate = { enable: vi.fn() };
    scrollZoom = { enable: vi.fn() };
    touchZoomRotate = { enable: vi.fn() };
    touchPitch = { enable: vi.fn() };
    getMaxPitch = () => 60;
    getMinZoom = () => 0;
    getMaxZoom = () => 22;
    triggerRepaint = map.triggerRepaint;
    remove = map.remove;
  },
  MercatorCoordinate: {
    fromLngLat: map.fromLngLat,
  },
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
  { longitude: [179.9, -179.8] },
  { longitude: [-179.8, 179.9] },
])('initializes MapLibre at launch in Follow framing and allows world wrapping across the dateline: $longitude', ({ longitude }) => {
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
    expect(options.bounds).toBeUndefined();
    expect(options.center).toEqual([longitude[0], lat[0]]);
    expect(options.zoom).toBe(15);
    expect(options.pitch).toBe(52);
  } finally {
    scene.dispose();
    vi.unstubAllGlobals();
  }
});

it('enters Follow mode immediately on ready without starting-height callbacks', () => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
  map.createProgram.mockReturnValue({});
  map.setCenterClampedToGround.mockClear();
  map.jumpTo.mockClear();
  const onReady = vi.fn();
  const onError = vi.fn();
  const scene = createReplayScene({
    host: document.createElement('div'),
    data: { lat: [46.5, 46.51], lon: [14.1, 14.11], trailColor: null } as SceneData,
    altitude: [0, 12],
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
    expect(onError).not.toHaveBeenCalled();
    expect(onReady).toHaveBeenCalledOnce();
    expect(onReady.mock.calls[0]).toHaveLength(2);
    expect(map.setCenterClampedToGround).toHaveBeenCalledExactlyOnceWith(false);
    expect(map.jumpTo).toHaveBeenLastCalledWith({
      center: [14.1, 46.5],
      elevation: 500.5,
      bearing: 0,
      pitch: 52,
      zoom: 15,
    });

    map.triggerRepaint.mockClear();
    scene.setCameraViewEnabled(true);
    expect(map.triggerRepaint).toHaveBeenCalledTimes(1);
    scene.setCameraViewEnabled(true);
    expect(map.triggerRepaint).toHaveBeenCalledTimes(1);
    scene.setCameraViewEnabled(false);
    expect(map.triggerRepaint).toHaveBeenCalledTimes(2);
  } finally {
    map.createProgram.mockReturnValue(null);
    scene.dispose();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

it('waits for the top terrain row when launching at the northern Mercator limit', () => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  });
  map.createProgram.mockReturnValue({});
  // The core limit rounds up past the exact projection edge, so MapLibre projects it to a slightly negative y.
  map.fromLngLat.mockReturnValueOnce({ x: 0.5, y: -6e-12, z: 0, meterInMercatorCoordinateUnits: () => 1e-6 });
  const onReady = vi.fn();
  const onError = vi.fn();
  const scene = createReplayScene({
    host: document.createElement('div'),
    data: { lat: [85.05112878], lon: [0], trailColor: null } as SceneData,
    altitude: [0],
    onReady,
    onError,
  });
  try {
    const loaded = map.listeners.get('sourcedata')!;
    const idle = map.listeners.get('idle')!;
    const coord = { canonical: { z: 1, x: 1, y: 0 } };
    loaded({ sourceId: 'imagery', coord, tile: { state: 'loaded' } });
    loaded({ sourceId: 'terrain', coord, tile: { state: 'loaded', dem: {} } });
    idle();
    expect(onError).not.toHaveBeenCalled();
    expect(onReady).toHaveBeenCalledOnce();
  } finally {
    map.createProgram.mockReturnValue(null);
    scene.dispose();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});
