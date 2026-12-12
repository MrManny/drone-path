'use client';

import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type * as Leaflet from 'leaflet';

import type { MapStyle } from 'drone-path-engine/config';
import { readArchiveMapColors } from '../lib/archivemapcolors.js';
import type { ArchiveMapColors } from '../lib/archivemapcolors.js';
import { tileOptionsFor, tileUrlFor } from '../lib/archivemapstyle.js';
import { useLatestRef } from './useLatestRef.js';

/** Map-wide steps that must run when the map is created, before any layer draws, and before it is removed. */
export interface LeafletMapLifecycle {
  onCreate: (map: Leaflet.Map, L: typeof Leaflet) => void;
  onRemove: (map: Leaflet.Map) => void;
}

export interface LeafletMapHandles {
  leafletRef: RefObject<typeof Leaflet | null>;
  mapRef: RefObject<Leaflet.Map | null>;
  colorsRef: RefObject<ArchiveMapColors | null>;
  rendererRef: RefObject<Leaflet.Canvas | null>;
  vectorGroupRef: RefObject<Leaflet.LayerGroup | null>;
  mapReady: boolean;
  tilesLoading: boolean;
}

/** Loads Leaflet into the host element, keeps its size and tile layer current, and reports when layers can draw. */
export function useLeafletMap(
  hostRef: RefObject<HTMLDivElement | null>,
  style: MapStyle,
  lifecycle: LeafletMapLifecycle,
): LeafletMapHandles {
  const leafletRef = useRef<typeof Leaflet | null>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const colorsRef = useRef<ArchiveMapColors | null>(null);
  const rendererRef = useRef<Leaflet.Canvas | null>(null);
  const vectorGroupRef = useRef<Leaflet.LayerGroup | null>(null);
  const lifecycleRef = useLatestRef(lifecycle);
  const [mapReady, setMapReady] = useState(false);
  const [tilesLoading, setTilesLoading] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    let removeMap: (() => void) | null = null;

    const resizeObserver = new ResizeObserver(() => {
      mapRef.current?.invalidateSize({ animate: false, pan: true });
    });
    resizeObserver.observe(host);

    void (async () => {
      const { default: L } = (await import('leaflet')) as unknown as {
        default: typeof Leaflet;
      };
      if (cancelled || typeof L?.map !== 'function') return;

      leafletRef.current = L;
      colorsRef.current = readArchiveMapColors(getComputedStyle(document.documentElement));
      const renderer = L.canvas({ padding: 0.5 });
      rendererRef.current = renderer;

      const map = L.map(host, {
        preferCanvas: true,
        zoomControl: false,
        attributionControl: false,
        keyboard: true,
      });
      mapRef.current = map;

      vectorGroupRef.current = L.layerGroup().addTo(map);
      removeMap = () => lifecycleRef.current.onRemove(map);
      lifecycleRef.current.onCreate(map, L);
      setMapReady(true);
    })();

    return () => {
      cancelled = true;
      resizeObserver.disconnect();
      removeMap?.();
      mapRef.current?.remove();
      mapRef.current = null;
      leafletRef.current = null;
      rendererRef.current = null;
      vectorGroupRef.current = null;
    };
  }, [hostRef, lifecycleRef]);

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!mapReady || !L || !map) return;

    const layer = L.tileLayer(tileUrlFor(style), tileOptionsFor(style));
    const handleLoading = () => setTilesLoading(true);
    const handleLoad = () => setTilesLoading(false);
    if (typeof layer.on === 'function') {
      layer.on('loading', handleLoading);
      layer.on('load', handleLoad);
    }
    layer.addTo(map);

    return () => {
      layer.off?.('loading', handleLoading);
      layer.off?.('load', handleLoad);
      layer.remove();
      setTilesLoading(false);
    };
  }, [mapReady, style]);

  return { leafletRef, mapRef, colorsRef, rendererRef, vectorGroupRef, mapReady, tilesLoading };
}
