import { act } from '@testing-library/react';
import { useEffect, useRef } from 'react';
import type { ReactElement } from 'react';
import type * as Leaflet from 'leaflet';
import { vi } from 'vitest';

import type { Bbox } from 'drone-path-core/geo';
import type { UiSession } from '../../shared/ipc.js';
import type { AppBridge, BridgeResult } from '../../ui/lib/backend.js';
import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import type { Scene, SceneData } from 'drone-path-engine/renderer/scene';
import { TILE_SOURCES } from 'drone-path-engine/tilesources';

type FrameCallback = (now: number) => void;

const rafQueue: FrameCallback[] = [];
let rafNow = 0;

export function flushRaf(): void {
  for (const cb of rafQueue.splice(0)) {
    rafNow += 100;
    cb(rafNow);
  }
}

export function installRafStub(): void {
  rafQueue.length = 0;
  rafNow = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: FrameCallback): number => {
    rafQueue.push(cb);
    return rafQueue.length;
  });
  vi.stubGlobal('cancelAnimationFrame', (): void => {});
}

// One WebGL2 stand-in for every replay layer test; `context` is the only cast to the real interface.
export function makeMockGl({ compiles = true, links = true } = {}) {
  const program = { name: 'program' };
  const gl = {
    program,
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    ARRAY_BUFFER: 0x8892,
    DYNAMIC_DRAW: 0x88e8,
    FLOAT: 0x1406,
    BLEND: 0x0be2,
    ONE: 1,
    ONE_MINUS_SRC_ALPHA: 0x0303,
    TRIANGLES: 0x0004,
    drawingBufferWidth: 800,
    drawingBufferHeight: 600,
    createProgram: vi.fn<() => WebGLProgram | null>(() => program),
    createBuffer: vi.fn(() => ({})),
    createVertexArray: vi.fn(() => ({})),
    createShader: vi.fn((kind: number) => ({ kind })),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn(() => compiles),
    getShaderInfoLog: vi.fn(() => 'ERROR: 0:1: syntax error'),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => links),
    getProgramInfoLog: vi.fn(() => 'varying mismatch'),
    getUniformLocation: vi.fn(() => ({})),
    deleteShader: vi.fn(),
    deleteProgram: vi.fn(),
    deleteBuffer: vi.fn(),
    deleteVertexArray: vi.fn(),
    bindVertexArray: vi.fn(),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    bufferSubData: vi.fn(),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    useProgram: vi.fn(),
    uniformMatrix4fv: vi.fn(),
    uniform2f: vi.fn(),
    uniform1f: vi.fn(),
    uniform4fv: vi.fn(),
    enable: vi.fn(),
    blendFunc: vi.fn(),
    depthMask: vi.fn(),
    drawArrays: vi.fn(),
  };
  return { ...gl, context: gl as unknown as WebGL2RenderingContext };
}

export interface FakeObserver {
  cb: ResizeObserverCallback;
  observed: boolean;
  disconnected: boolean;
}

export function installResizeObserverStub(): FakeObserver[] {
  const observers: FakeObserver[] = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: ResizeObserverCallback) {
        observers.push({ cb, observed: false, disconnected: false });
      }
      observe(): void {
        observers[observers.length - 1].observed = true;
      }
      disconnect(): void {
        observers[observers.length - 1].disconnected = true;
      }
    },
  );
  return observers;
}

/**
 * Builds a fresh scene of new mocks. Test files must call it inside
 * `await vi.hoisted(async () => { const { createFakeScene } = await import('./harness.js'); ... })`
 * because hoisted factories run before static imports are evaluated.
 */
export function createFakeScene(ready = Promise.resolve()): Scene {
  return {
    setFrame: vi.fn(() => Promise.resolve()),
    relayout: vi.fn(),
    update: vi.fn(() => Promise.resolve()),
    ready,
    dispose: vi.fn(),
  };
}

/** A scene whose `ready` promise settles only when the test says so. */
export function createDeferredScene(): { scene: Scene; resolveReady: () => void } {
  const { promise, resolve } = Promise.withResolvers<void>();
  return { scene: createFakeScene(promise), resolveReady: resolve };
}

export const SESSION: UiSession & { scene: SceneData; bbox: Bbox } = {
  fileName: 'recording.mp4',
  filePath: '/clips/recording.mp4',
  scene: {
    style: 'satellite',
    trailColor: null,
    tileUrl: '/tiles/satellite/{z}/{x}/{y}.png',
    tileSource: TILE_SOURCES.satellite,
    view: 'overview',
    width: 768,
    height: 768,
    zoom: 15,
    center: { lat: 46.61, lon: 14.26 },
    attribution: 'Test Attribution',
    lat: [46.61, 46.611, 46.612],
    lon: [14.26, 14.261, 14.262],
    alt: [10, 11, null],
    speed: [null, 2.5, 3.1],
    headingDeg: [0, 90, 180],
    hud: { heading: true, alt: true, speed: true },
    trailLat: [46.61, 46.612],
    trailLon: [14.26, 14.262],
    trailFrame: [0, 2],
  },
  video: { src: '/video', fps: 30, frames: 90, width: 1512, height: 2688 },
  tileBase: '/tiles',
  bbox: { minLat: 46.6, maxLat: 46.612, minLon: 14.26, maxLon: 14.262 },
  durationSec: 3,
};

const noUnsubscribe = (): (() => void) => () => {};

/** Fresh bridge stubs for the language, settings, session, update, export and track channels every page needs. */
function defaultBridgeStubs() {
  return {
    getLanguage: vi.fn(async (): Promise<BridgeResult<'getLanguage'>> => ({ preference: null, locale: 'en' })),
    saveLanguage: vi.fn(
      async (preference: BridgeResult<'getLanguage'>['locale'] | null): Promise<BridgeResult<'saveLanguage'>> => ({
        ok: true,
        preference,
        locale: preference ?? 'en',
      }),
    ),
    getSettings: vi.fn(async (): Promise<BridgeResult<'getSettings'>> => DEFAULT_CONFIG),
    saveSettings: vi.fn(async (): Promise<BridgeResult<'saveSettings'>> => ({ ok: true })),
    getSession: vi.fn(async (): Promise<BridgeResult<'getSession'>> => SESSION),
    pickRecording: vi.fn(async (): Promise<BridgeResult<'pickRecording'>> => ({ ok: false, canceled: true })),
    onPreparing: vi.fn(noUnsubscribe),
    onPrepareProgress: vi.fn(noUnsubscribe),
    onUpdateReady: vi.fn(noUnsubscribe),
    onUpdateRestartFailed: vi.fn(noUnsubscribe),
    getUpdateState: vi.fn(async (): Promise<BridgeResult<'getUpdateState'>> => ({ ready: false })),
    restartToUpdate: vi.fn(async (): Promise<BridgeResult<'restartToUpdate'>> => ({ ok: true })),
    pickExportOutput: vi.fn(async (): Promise<BridgeResult<'pickExportOutput'>> => ({ ok: false, canceled: true })),
    startExport: vi.fn(async (): Promise<BridgeResult<'startExport'>> => ({ ok: true })),
    cancelExport: vi.fn(async (): Promise<BridgeResult<'cancelExport'>> => ({ ok: true })),
    openExportOutput: vi.fn(async (): Promise<BridgeResult<'openExportOutput'>> => ({ ok: true })),
    onExportCapture: vi.fn(noUnsubscribe),
    onExportDone: vi.fn(noUnsubscribe),
    pickTrackOutput: vi.fn(async (): Promise<BridgeResult<'pickTrackOutput'>> => ({ ok: false, canceled: true })),
    saveTrack: vi.fn(async (): Promise<BridgeResult<'saveTrack'>> => ({ ok: true })),
    closeWindow: vi.fn(async (): Promise<BridgeResult<'closeWindow'>> => {}),
  } satisfies Partial<AppBridge>;
}

/** Rejects override keys that are not `AppBridge` methods, so a renamed channel fails type-checking. */
type BridgeOverrides<T> = T & Record<Exclude<keyof T, keyof AppBridge>, never>;

export type BridgeFake<T = Record<never, never>> = Omit<ReturnType<typeof defaultBridgeStubs>, keyof T> & T;

/** Installs a `window.dronepath` fake: the default stubs with `overrides` replacing or adding methods. */
export function installBridge<T extends Partial<AppBridge> = Record<never, never>>(
  overrides: BridgeOverrides<T> = {} as BridgeOverrides<T>,
): BridgeFake<T> {
  const bridge = { ...defaultBridgeStubs(), ...overrides };
  // The UI treats missing methods as unavailable capabilities, so a partial fake stands in for the full bridge.
  window.dronepath = bridge as unknown as AppBridge;
  return bridge;
}

interface MapIslandProps {
  onScene: (scene: Scene) => void;
}

type MapIslandModule = { MapIsland: (props: MapIslandProps) => ReactElement };

export function delayedMapIslandMock(scene: Scene): MapIslandModule {
  return {
    MapIsland: ({ onScene }) => {
      const onSceneRef = useRef(onScene);
      onSceneRef.current = onScene;
      useEffect(() => {
        const t = setTimeout(() => onSceneRef.current(scene), 0);
        return () => clearTimeout(t);
      }, []);
      return <div data-testid="map-island" />;
    },
  };
}

export function slotMapIslandMock(getScene: () => Scene): MapIslandModule {
  return {
    MapIsland: ({ onScene }) => {
      const onSceneRef = useRef(onScene);
      onSceneRef.current = onScene;
      useEffect(() => {
        onSceneRef.current(getScene());
      }, []);
      return <div data-testid="map-island" />;
    },
  };
}

export function pointer(
  type: string,
  target: EventTarget,
  { pointerId = 1, ...init }: PointerEventInit = {},
): void {
  act(() => {
    // jsdom lacks PointerEvent, so synthesize pointerId for Element.setPointerCapture (mouse id = 1).
    const event = Object.assign(
      new MouseEvent(type, { bubbles: true, cancelable: true, ...init }),
      { pointerId },
    );
    target.dispatchEvent(event);
  });
}

type LatLng = { lat: number; lng: number };

const DEFAULT_SW: LatLng = { lat: 46.5, lng: 14.1 };
const DEFAULT_NE: LatLng = { lat: 46.7, lng: 14.3 };

function boundsOf(sw: LatLng, ne: LatLng) {
  return { getSouthWest: () => sw, getNorthEast: () => ne };
}

/**
 * Leaflet stand-in for `ArchiveMap` tests; build it in `vi.hoisted` and mock `leaflet` with `leafletModuleMock`.
 */
export function createLeafletFake() {
  type Handler = (ev?: unknown) => void;
  type FakeGroup = { layers: Set<FakeLayer> };
  interface FakeLayer {
    options: Record<string, unknown>;
    handlers: Map<string, Handler[]>;
    styleHistory: Record<string, unknown>[];
    tooltip?: string;
    on: (ev: string, fn: Handler) => FakeLayer;
    trigger: (ev: string, evData?: unknown) => void;
    addTo: (group: FakeGroup) => FakeLayer;
    remove: () => void;
    setStyle: (opts: Record<string, unknown>) => void;
    bringToFront: () => void;
    bringToBack: () => void;
    bindTooltip: (text: string, opts?: unknown) => FakeLayer;
    setLatLng: (point: [number, number]) => void;
    setRadius: (radius: number) => void;
  }

  function makeLayer(kind: 'polyline' | 'polygon' | 'circleMarker' | 'marker', options: Record<string, unknown>, points?: [number, number][]): FakeLayer {
    const handlers = new Map<string, Handler[]>();
    const layer: FakeLayer = {
      options: points ? { ...options, _points: points } : options,
      handlers,
      styleHistory: [options],
      on(ev, fn) {
        const list = handlers.get(ev) ?? [];
        list.push(fn);
        handlers.set(ev, list);
        return layer;
      },
      trigger(ev, evData) {
        for (const fn of handlers.get(ev) ?? []) fn(evData);
      },
      addTo(group) {
        group.layers?.add(layer);
        return layer;
      },
      remove: vi.fn(),
      setLatLng: vi.fn(),
      setRadius(radius) {
        layer.options = { ...layer.options, radius };
      },
      setStyle(opts) {
        layer.options = { ...layer.options, ...opts };
        layer.styleHistory.push(opts);
      },
      bringToFront: vi.fn(),
      bringToBack: vi.fn(),
      bindTooltip(text) {
        layer.tooltip = text;
        return layer;
      },
    };
    if (kind === 'polyline') polylines.push(layer);
    else if (kind === 'polygon') polygons.push(layer);
    else if (kind === 'circleMarker') circleMarkers.push(layer);
    return layer;
  }

  let zoomLevel = 13;
  let currentCenter = { lat: 46.6, lng: 14.2 };
  let currentBounds = boundsOf(DEFAULT_SW, DEFAULT_NE);
  interface FakeTileLayer {
    url: string;
    options: Record<string, unknown>;
    handlers: Map<string, Handler[]>;
    on: (ev: string, fn: Handler) => FakeTileLayer;
    off: (ev: string, fn: Handler) => FakeTileLayer;
    trigger: (ev: string, evData?: unknown) => void;
    addTo: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
  }
  const mapHandlers = new Map<string, Handler[]>();
  const tileLayers: FakeTileLayer[] = [];
  const polylines: FakeLayer[] = [];
  const polygons: FakeLayer[] = [];
  const circleMarkers: FakeLayer[] = [];
  const startMarkers: { point: [number, number]; options: Record<string, unknown> }[] = [];
  const canvasInstances: Record<string, unknown>[] = [];
  const mapCalls: Record<string, unknown>[] = [];
  const panes = new Map<string, HTMLElement>();
  // Like Leaflet, every view change ends with a moveend, preceded by zoomend when the zoom changed.
  function fireMap(ev: string, evData?: unknown) {
    for (const fn of [...(mapHandlers.get(ev) ?? [])]) fn(evData);
  }

  const fakeMap = {
    fitBounds: vi.fn((bounds: { _southWest: { lat: number; lng: number }; _northEast: { lat: number; lng: number } }) => {
      currentBounds = boundsOf(bounds._southWest, bounds._northEast);
      currentCenter = {
        lat: (bounds._southWest.lat + bounds._northEast.lat) / 2,
        lng: (bounds._southWest.lng + bounds._northEast.lng) / 2,
      };
      fireMap('moveend');
    }),
    setView: vi.fn((center: [number, number], z: number) => {
      const zoomChanged = z !== zoomLevel;
      currentCenter = { lat: center[0], lng: center[1] };
      zoomLevel = z;
      if (zoomChanged) fireMap('zoomend');
      fireMap('moveend');
    }),
    getCenter: vi.fn(() => currentCenter),
    getZoom: vi.fn(() => zoomLevel),
    panInside: vi.fn(),
    getBounds: vi.fn(() => currentBounds),
    getPane: vi.fn((name: string) => panes.get(name)),
    createPane: vi.fn((name: string) => {
      const pane = document.createElement('div');
      panes.set(name, pane);
      return pane;
    }),
    getSize: vi.fn(() => ({ x: 100, y: 100 })),
    latLngToContainerPoint: vi.fn(([lat, lon]: [number, number]) => {
      const scale = 1000 * 2 ** (zoomLevel - 13);
      return [50 + (lon - currentCenter.lng) * scale, 50 - (lat - currentCenter.lat) * scale] as const;
    }),
    zoomIn: vi.fn(() => {
      zoomLevel += 1;
      for (const fn of mapHandlers.get('zoomend') ?? []) fn();
    }),
    zoomOut: vi.fn(() => {
      zoomLevel -= 1;
      for (const fn of mapHandlers.get('zoomend') ?? []) fn();
    }),
    invalidateSize: vi.fn(),
    on: vi.fn((ev: string, fn: Handler) => {
      for (const type of ev.split(' ')) {
        const list = mapHandlers.get(type) ?? [];
        list.push(fn);
        mapHandlers.set(type, list);
      }
    }),
    off: vi.fn((ev: string, fn: Handler) => {
      for (const type of ev.split(' ')) {
        mapHandlers.set(type, (mapHandlers.get(type) ?? []).filter((handler) => handler !== fn));
      }
    }),
    once: vi.fn((ev: string, fn: Handler) => {
      const wrapper: Handler = (evData) => {
        fakeMap.off(ev, wrapper);
        fn(evData);
      };
      fakeMap.on(ev, wrapper);
    }),
    remove: vi.fn(),
  };

  const L = {
    map: vi.fn((_el: HTMLElement, opts: Record<string, unknown>) => {
      mapCalls.push(opts);
      return fakeMap;
    }),
    canvas: vi.fn((opts: Record<string, unknown>) => {
      const renderer = { _canvasOpts: opts, remove: vi.fn() };
      canvasInstances.push(renderer);
      return renderer;
    }),
    tileLayer: vi.fn((url: string, options: Record<string, unknown>) => {
      const handlers = new Map<string, Handler[]>();
      const tl: FakeTileLayer = {
        url,
        options,
        handlers,
        on(ev, fn) {
          const list = handlers.get(ev) ?? [];
          list.push(fn);
          handlers.set(ev, list);
          return tl;
        },
        off(ev, fn) {
          const list = handlers.get(ev);
          if (list) {
            handlers.set(
              ev,
              list.filter((entry) => entry !== fn),
            );
          }
          return tl;
        },
        trigger(ev, evData) {
          for (const fn of handlers.get(ev) ?? []) fn(evData);
        },
        addTo: vi.fn(() => tl),
        remove: vi.fn(),
      };
      tileLayers.push(tl);
      return tl;
    }),
    layerGroup: vi.fn(() => {
      const layers = new Set<FakeLayer>();
      const clearLayers = vi.fn(() => {
        for (const layer of layers) (layer.options.icon as { html?: HTMLElement } | undefined)?.html?.remove();
        for (const collection of [polylines, circleMarkers]) {
          collection.splice(0, collection.length, ...collection.filter((layer) => !layers.has(layer)));
        }
        layers.clear();
      });
      const removeLayer = vi.fn((layer: FakeLayer) => {
        layers.delete(layer);
        (layer.options.icon as { html?: HTMLElement } | undefined)?.html?.remove();
        for (const collection of [polylines, circleMarkers]) {
          const index = collection.indexOf(layer);
          if (index >= 0) collection.splice(index, 1);
        }
      });
      const group = {
        layers,
        addTo: vi.fn(() => group),
        clearLayers,
        removeLayer,
        remove: clearLayers,
      };
      return group;
    }),
    latLngBounds: vi.fn((sw: [number, number], ne: [number, number]) => ({
      _southWest: { lat: sw[0], lng: sw[1] },
      _northEast: { lat: ne[0], lng: ne[1] },
    })),
    polyline: vi.fn((_pts: [number, number][], opts: Record<string, unknown>) => makeLayer('polyline', opts)),
    polygon: vi.fn((pts: [number, number][], opts: Record<string, unknown>) => makeLayer('polygon', opts, pts)),
    circleMarker: vi.fn((_pt: [number, number], opts: Record<string, unknown>) =>
      makeLayer('circleMarker', opts),
    ),
    circle: vi.fn((_pt: [number, number], opts: Record<string, unknown>) =>
      makeLayer('circleMarker', opts),
    ),
    DomEvent: {
      stopPropagation: vi.fn(),
    },
    divIcon: vi.fn((options: Record<string, unknown>) => options),
    marker: vi.fn((point: [number, number], options: Record<string, unknown>) => {
      startMarkers.push({ point, options });
      const layer = makeLayer('marker', options);
      const addTo = layer.addTo;
      layer.addTo = (group) => {
        const html = (options.icon as { html?: HTMLElement } | undefined)?.html;
        if (html) panes.get(options.pane as string)?.append(html);
        return addTo(group);
      };
      return layer;
    }),
  };

  return {
    L,
    fakeMap,
    tileLayers,
    polylines,
    polygons,
    circleMarkers,
    startMarkers,
    canvasInstances,
    mapCalls,
    mapHandlers,
    setZoom(z: number) {
      zoomLevel = z;
    },
    setCenter(lat: number, lng: number) {
      currentCenter = { lat, lng };
    },
    setViewState(center: LatLng, zoom: number) {
      currentCenter = center;
      zoomLevel = zoom;
    },
    setBounds(sw: LatLng, ne: LatLng) {
      currentBounds = boundsOf(sw, ne);
    },
    triggerMap: fireMap,
    reset() {
      zoomLevel = 13;
      currentCenter = { lat: 46.6, lng: 14.2 };
      currentBounds = boundsOf(DEFAULT_SW, DEFAULT_NE);
      mapHandlers.clear();
      tileLayers.length = 0;
      polylines.length = 0;
      polygons.length = 0;
      circleMarkers.length = 0;
      startMarkers.length = 0;
      canvasInstances.length = 0;
      mapCalls.length = 0;
      for (const pane of panes.values()) pane.remove();
      panes.clear();
      for (const fn of [...Object.values(fakeMap), ...Object.values(L), L.DomEvent.stopPropagation]) {
        if (vi.isMockFunction(fn)) fn.mockClear();
      }
    },
  };
}

export type LeafletFake = ReturnType<typeof createLeafletFake>;

/** The `leaflet` module mock: the fake plus the real geometry helpers that ArchiveMap computes with. */
export function leafletModuleMock(fake: LeafletFake, actual: typeof Leaflet): { default: unknown } {
  return {
    default: {
      ...fake.L,
      bounds: actual.bounds,
      LineUtil: actual.LineUtil,
      map: (...args: Parameters<typeof fake.L.map>) => ({
        ...fake.L.map(...args),
        getBounds: () => {
          const bounds = fake.fakeMap.getBounds();
          return actual.latLngBounds(bounds.getSouthWest(), bounds.getNorthEast());
        },
        latLngToContainerPoint: (point: [number, number]) =>
          actual.point(...fake.fakeMap.latLngToContainerPoint(point)),
      }),
    },
  };
}
