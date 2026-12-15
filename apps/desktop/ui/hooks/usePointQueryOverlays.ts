'use client';

import { useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';

import { unwrapLongitude } from 'drone-path-core/geo';
import type { LatLon } from 'drone-path-core/geo';
import type { GroundFootprint } from 'drone-path-core/ground-footprint';
import { CAMERA_VIEW_COLOR } from 'drone-path-engine/renderer/cameraview';
import { latLonOf, queryRadiusForZoom } from '../lib/archivemapgeometry.js';
import type { LeafletMapHandles } from './useLeafletMap.js';
import { useLatestRef } from './useLatestRef.js';

const GAZE_PREVIEW_HALO = 'rgba(10, 14, 20, 0.82)';

export interface PointQueryOverlayOptions {
  pointQueryActive: boolean;
  pointQueryCoord: LatLon | null;
  /** The shared-start chooser hides the camera footprint preview while it is open. */
  sharedStartId: string | null;
  onPointQuery?: (point: LatLon, radiusM: number) => void;
}

export interface PointQueryOverlays {
  setPreviewFootprint: (footprint: GroundFootprint | null) => void;
}

/** Queries clicked map points while searching, and marks the queried point and previewed camera footprint. */
export function usePointQueryOverlays(
  { leafletRef, mapRef, colorsRef, rendererRef, mapReady }: LeafletMapHandles,
  { pointQueryActive, pointQueryCoord, sharedStartId, onPointQuery }: PointQueryOverlayOptions,
): PointQueryOverlays {
  const queryMarkerRef = useRef<Leaflet.CircleMarker | null>(null);
  const previewFootprintLayersRef = useRef<Leaflet.Polygon[]>([]);
  const [previewFootprint, setPreviewFootprint] = useState<GroundFootprint | null>(null);
  const onPointQueryRef = useLatestRef(onPointQuery);
  const pointQueryActiveRef = useLatestRef(pointQueryActive);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;
    const handleClick = (event: Leaflet.LeafletMouseEvent) => {
      if (!pointQueryActiveRef.current || !onPointQueryRef.current) return;
      const latlng = event?.latlng;
      if (!latlng) return;
      onPointQueryRef.current(latLonOf(latlng), queryRadiusForZoom(map.getZoom()));
    };
    map.on('click', handleClick);
    return () => {
      map.off('click', handleClick);
    };
  }, [mapReady, mapRef, onPointQueryRef, pointQueryActiveRef]);

  useEffect(() => () => {
    queryMarkerRef.current?.remove();
    queryMarkerRef.current = null;
  }, []);

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    queryMarkerRef.current?.remove();
    queryMarkerRef.current = null;
    const colors = colorsRef.current;
    if (!mapReady || !L || !map || !colors || !pointQueryCoord) return;

    const marker = L.circleMarker([pointQueryCoord.lat, pointQueryCoord.lon], {
      renderer: rendererRef.current ?? undefined,
      radius: 8,
      color: colors.marker,
      weight: 2,
      fillColor: colors.selected,
      fillOpacity: 0.9,
      interactive: false,
    });
    marker.addTo(map);
    marker.bringToFront?.();
    queryMarkerRef.current = marker;
  }, [colorsRef, leafletRef, mapReady, mapRef, pointQueryCoord, rendererRef]);

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    for (const layer of previewFootprintLayersRef.current) layer.remove();
    previewFootprintLayersRef.current = [];
    const colors = colorsRef.current;
    if (
      !mapReady ||
      !L ||
      !map ||
      !colors ||
      !pointQueryCoord ||
      sharedStartId !== null ||
      !previewFootprint ||
      previewFootprint.length < 3 ||
      !previewFootprint.every(({ lat, lon }) => Number.isFinite(lat) && Number.isFinite(lon))
    ) {
      return;
    }

    const vertices: Leaflet.LatLngTuple[] = previewFootprint.map(({ lat, lon }) => [
      lat,
      unwrapLongitude(lon, pointQueryCoord.lon),
    ]);
    const infoColor = colors.info || CAMERA_VIEW_COLOR;
    const renderer = rendererRef.current ?? undefined;
    const casing = L.polygon(vertices, {
      renderer,
      color: GAZE_PREVIEW_HALO,
      weight: 4.4,
      opacity: 0.9,
      fill: false,
      lineJoin: 'round',
      interactive: false,
    });
    const polygon = L.polygon(vertices, {
      renderer,
      color: infoColor,
      weight: 2.2,
      opacity: 0.95,
      fillColor: infoColor,
      fillOpacity: 0.22,
      lineJoin: 'round',
      interactive: false,
    });
    casing.addTo(map);
    polygon.addTo(map);
    queryMarkerRef.current?.bringToFront?.();
    previewFootprintLayersRef.current = [casing, polygon];
    return () => {
      for (const layer of previewFootprintLayersRef.current) layer.remove();
      previewFootprintLayersRef.current = [];
    };
  }, [colorsRef, leafletRef, mapReady, mapRef, pointQueryCoord, previewFootprint, rendererRef, sharedStartId]);

  return { setPreviewFootprint };
}
