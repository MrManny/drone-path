import { act } from '@testing-library/react';
import { useEffect, useRef } from 'react';
import type { ReactElement } from 'react';
import { vi } from 'vitest';

import type { Bbox } from 'drone-path-core/geo';
import type { UiSession } from '../../shared/ipc.js';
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

export function immediateMapIslandMock(scene: Scene): MapIslandModule {
  return slotMapIslandMock(() => scene);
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

export function stubExportPreviewMock(): { ExportPreview: () => ReactElement } {
  return { ExportPreview: () => <div data-testid="export-preview" /> };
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
