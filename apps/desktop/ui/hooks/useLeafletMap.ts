'use client';

import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type * as Leaflet from 'leaflet';

import type { MapStyle } from 'drone-path-engine/config';
import { readArchiveMapColors } from '../lib/archivemapcolors.js';
import type { ArchiveMapColors } from '../lib/archivemapcolors.js';
import { tileOptionsFor, tileUrlFor } from '../lib/archivemapstyle.js';
import { loadLeaflet } from '../lib/loadleaflet.js';

export interface LeafletMapHandles {
  leafletRef: RefObject<typeof Leaflet | null>;
  mapRef: RefObject<Leaflet.Map | null>;
  colorsRef: RefObject<ArchiveMapColors | null>;
  rendererRef: RefObject<Leaflet.Canvas | null>;
  vectorGroupRef: RefObject<Leaflet.LayerGroup | null>;
  mapReady: boolean;
  tilesLoading: boolean;
}

/** The live Leaflet handles once the map is ready to draw, or null while it is still loading. */
export function readyLeaflet(
  { leafletRef, mapRef, mapReady }: Pick<LeafletMapHandles, 'leafletRef' | 'mapRef' | 'mapReady'>,
): { L: typeof Leaflet; map: Leaflet.Map } | null {
  const L = leafletRef.current;
  const map = mapRef.current;
  if (!mapReady || !L || !map) return null;
  return { L, map };
}

/** Loads Leaflet into the host element, keeps its size and tile layer current, and reports when layers can draw. */
export function useLeafletMap(
  hostRef: RefObject<HTMLDivElement | null>,
  style: MapStyle,
): LeafletMapHandles {
  const leafletRef = useRef<typeof Leaflet | null>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const colorsRef = useRef<ArchiveMapColors | null>(null);
  const rendererRef = useRef<Leaflet.Canvas | null>(null);
  const vectorGroupRef = useRef<Leaflet.LayerGroup | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [tilesLoading, setTilesLoading] = useState(false);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;

    const resizeObserver = new ResizeObserver(() => {
      mapRef.current?.invalidateSize({ animate: false, pan: true });
    });
    resizeObserver.observe(host);

    void (async () => {
      const L = await loadLeaflet();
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
      setMapReady(true);
    })();

    return () => {
      cancelled = true;
      resizeObserver.disconnect();
      mapRef.current?.remove();
      mapRef.current = null;
      leafletRef.current = null;
      rendererRef.current = null;
      vectorGroupRef.current = null;
    };
  }, [hostRef]);

  useEffect(() => {
    const ready = readyLeaflet({ leafletRef, mapRef, mapReady });
    if (!ready) return;
    const { L, map } = ready;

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
