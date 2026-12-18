'use client';

import { useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';

import { unwrapLongitude } from 'drone-path-core/geo';
import type { LatLon } from 'drone-path-core/geo';
import type { GroundFootprint } from 'drone-path-core/ground-footprint';
import { CAMERA_VIEW_COLOR } from 'drone-path-engine/renderer/cameraview';
import { latLonOf, queryRadiusForZoom } from '../lib/archivemapgeometry.js';
import { sliceTrackSection } from '../lib/pointshots.js';
import type { PreviewTrackSection } from '../lib/pointshots.js';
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
  setPreviewTrackSection: (section: PreviewTrackSection | null) => void;
}

/** Queries clicked map points while searching, and marks the queried point, previewed footprint, and shot track section. */
export function usePointQueryOverlays(
  { leafletRef, mapRef, colorsRef, rendererRef, mapReady }: LeafletMapHandles,
  { pointQueryActive, pointQueryCoord, sharedStartId, onPointQuery }: PointQueryOverlayOptions,
): PointQueryOverlays {
  const queryMarkerRef = useRef<Leaflet.CircleMarker | null>(null);
  const previewFootprintLayersRef = useRef<Leaflet.Polygon[]>([]);
  const previewTrackLayersRef = useRef<Leaflet.Path[]>([]);
  const [previewFootprint, setPreviewFootprint] = useState<GroundFootprint | null>(null);
  const [previewTrackSection, setPreviewTrackSection] = useState<PreviewTrackSection | null>(null);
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
    // The tray shares vertical space with Leaflet. Keep the pin clear of both control bars
    // without changing zoom or recentering a point that already fits.
    const revealPoint = () => {
      const size = map.getSize();
      const inset = Math.min(64, Math.max(0, Math.floor(size.y / 2) - 1));
      map.panInside([pointQueryCoord.lat, pointQueryCoord.lon], {
        padding: [64, inset], animate: false,
      });
    };
    revealPoint();
    map.on('resize', revealPoint);
    return () => { map.off('resize', revealPoint); };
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

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    for (const layer of previewTrackLayersRef.current) layer.remove();
    previewTrackLayersRef.current = [];
    const colors = colorsRef.current;
    if (
      !mapReady ||
      !L ||
      !map ||
      !colors ||
      !pointQueryCoord ||
      sharedStartId !== null ||
      !previewTrackSection
    ) {
      return;
    }

    const segments = sliceTrackSection(
      previewTrackSection.track,
      previewTrackSection.startSec,
      previewTrackSection.endSec,
    );
    if (segments.length === 0) return;

    const renderer = rendererRef.current ?? undefined;
    const created: Leaflet.Path[] = [];
    for (const segment of segments) {
      if (segment.length === 1) {
        const pt = segment[0];
        const lon = unwrapLongitude(pt.lon, pointQueryCoord.lon);
        const halo = L.circleMarker([pt.lat, lon], {
          renderer,
          radius: 7,
          color: GAZE_PREVIEW_HALO,
          weight: 3,
          opacity: 0.9,
          fill: false,
          interactive: false,
        });
        const dot = L.circleMarker([pt.lat, lon], {
          renderer,
          radius: 5,
          color: colors.selected,
          weight: 2,
          opacity: 1,
          fillColor: colors.selected,
          fillOpacity: 0.95,
          interactive: false,
        });
        halo.addTo(map);
        dot.addTo(map);
        created.push(halo, dot);
      } else {
        const latlngs: Leaflet.LatLngTuple[] = segment.map(({ lat, lon }) => [
          lat,
          unwrapLongitude(lon, pointQueryCoord.lon),
        ]);
        const casing = L.polyline(latlngs, {
          renderer,
          smoothFactor: 0,
          color: GAZE_PREVIEW_HALO,
          weight: 6.5,
          opacity: 0.9,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        });
        const line = L.polyline(latlngs, {
          renderer,
          smoothFactor: 0,
          color: colors.selected,
          weight: 3.5,
          opacity: 1,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        });
        casing.addTo(map);
        line.addTo(map);
        created.push(casing, line);
      }
    }
    queryMarkerRef.current?.bringToFront?.();
    previewTrackLayersRef.current = created;
    return () => {
      for (const layer of previewTrackLayersRef.current) layer.remove();
      previewTrackLayersRef.current = [];
    };
  }, [colorsRef, leafletRef, mapReady, mapRef, pointQueryCoord, previewTrackSection, rendererRef, sharedStartId]);

  return { setPreviewFootprint, setPreviewTrackSection };
}
