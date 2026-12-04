'use client';

import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

import { bootScene } from 'drone-path-engine/renderer/boot';
import type { LeafletApi, Scene, SceneData } from 'drone-path-engine/renderer/scene';
import type { TrackPickHandlers } from 'drone-path-engine/renderer/trackpicker';
import { useLatestRef } from './useLatestRef.js';

export interface SceneIslandOptions {
  data: SceneData;
  frame?: number;
  onScene?: (scene: Scene) => void;
  /** External chip container (a map-card strip) outside the map image. */
  hudHostRef?: RefObject<HTMLElement | null>;
  /** Makes the flight path hoverable and clickable; read when the scene boots. */
  trackPick?: TrackPickHandlers;
}

export function useSceneIsland({ data, frame, onScene, hudHostRef, trackPick }: SceneIslandOptions) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  const dataRef = useLatestRef(data);
  const frameRef = useLatestRef(frame);
  const onSceneRef = useLatestRef(onScene);
  const hudHostRefRef = useLatestRef(hudHostRef);
  const trackPickRef = useLatestRef(trackPick);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    const observer = new ResizeObserver(() => sceneRef.current?.relayout());
    observer.observe(host);
    void (async () => {
      // Leaflet's UMD build exposes the namespace on `default` while the types
      // declare named exports only, so the interop shape is asserted here.
      const { default: L } = (await import('leaflet')) as unknown as {
        default: LeafletApi;
      };
      if (cancelled) return;
      const created = bootScene(host, dataRef.current, L, {
        hudHost: hudHostRefRef.current?.current ?? undefined,
        trackPick: trackPickRef.current && {
          label: (i) => trackPickRef.current?.label(i) ?? '',
          seek: (i) => trackPickRef.current?.seek(i),
        },
      });
      sceneRef.current = created;
      onSceneRef.current?.(created);
      if (frameRef.current !== undefined) created.setFrame(frameRef.current);
    })();
    return () => {
      cancelled = true;
      observer.disconnect();
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [dataRef, frameRef, hudHostRefRef, onSceneRef, trackPickRef]);

  useEffect(() => {
    sceneRef.current?.update(data);
  }, [data]);

  useEffect(() => {
    if (frame !== undefined) sceneRef.current?.setFrame(frame);
  }, [frame]);

  return hostRef;
}
