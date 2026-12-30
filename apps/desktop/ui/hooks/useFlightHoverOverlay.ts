'use client';

import { useEffect } from 'react';

import type { ArchiveMapClipItem } from '../lib/archivecluster.js';
import { drawFlightHover } from '../lib/archivemaphover.js';
import { readyLeaflet } from './useLeafletMap.js';
import type { LeafletMapHandles } from './useLeafletMap.js';

const FLIGHT_HOVER_PANE = 'archive-flight-hover';

/** Outlines the flight hovered in the list on a pane above the map's other layers. */
export function useFlightHoverOverlay(
  { leafletRef, mapRef, colorsRef, mapReady }: LeafletMapHandles,
  spatialItems: readonly ArchiveMapClipItem[],
  hoveredFlightId: string | null,
): void {
  useEffect(() => {
    const ready = readyLeaflet({ leafletRef, mapRef, mapReady });
    const colors = colorsRef.current;
    if (!ready || !colors || !hoveredFlightId) return;
    const { L, map } = ready;
    const items = spatialItems.filter(({ flightId }) => flightId === hoveredFlightId);
    if (items.length === 0) return;

    let pane = map.getPane(FLIGHT_HOVER_PANE);
    if (!pane) {
      pane = map.createPane(FLIGHT_HOVER_PANE);
      // Numbered cluster tooltips are in Leaflet's 650 pane.
      pane.style.zIndex = '660';
      pane.style.pointerEvents = 'none';
    }
    const renderer = L.canvas({ pane: FLIGHT_HOVER_PANE });
    const group = L.layerGroup().addTo(map);
    const redraw = () => drawFlightHover(L, map, group, renderer, items, colors);
    redraw();
    map.on('moveend resize', redraw);
    return () => {
      map.off('moveend resize', redraw);
      group.remove();
      renderer.remove();
    };
  }, [colorsRef, hoveredFlightId, leafletRef, mapReady, mapRef, spatialItems]);
}
