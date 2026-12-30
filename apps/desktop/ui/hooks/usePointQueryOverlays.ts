'use client';

import { useEffect, useRef } from 'react';
import type * as Leaflet from 'leaflet';

import { unwrapLongitude } from 'drone-path-core/geo';
import type { LatLon } from 'drone-path-core/geo';
import { latLonOf } from '../lib/archivemapgeometry.js';
import {
  LANDMARK_PROXIMITY_RADIUS_M,
  sliceTrackSection,
} from '../lib/pointshots.js';
import type { LandmarkGazeCone, PreviewTrackSection } from '../lib/pointshots.js';
import { readyLeaflet } from './useLeafletMap.js';
import type { LeafletMapHandles } from './useLeafletMap.js';
import { useLatestRef } from './useLatestRef.js';

const GAZE_PREVIEW_HALO = 'rgba(10, 14, 20, 0.82)';

interface ConeLayers {
  key: string;
  casing: Leaflet.Polygon;
  fill: Leaflet.Polygon;
}

function coneCasingStyle(isActive: boolean): Leaflet.PathOptions {
  return { weight: isActive ? 4.2 : 3, opacity: isActive ? 0.9 : 0.6 };
}

function coneFillStyle(isActive: boolean): Leaflet.PathOptions {
  return {
    weight: isActive ? 2.4 : 1.5,
    opacity: isActive ? 1 : 0.85,
    fillOpacity: isActive ? 0.32 : 0.16,
  };
}

function styleCone(cone: ConeLayers, isActive: boolean): void {
  cone.casing.setStyle(coneCasingStyle(isActive));
  cone.fill.setStyle(coneFillStyle(isActive));
}

function raiseCone(cone: ConeLayers): void {
  cone.casing.bringToFront?.();
  cone.fill.bringToFront?.();
}

/** Raises the cones from `fromIndex` on in list order, then every cone matching `activeKey` above them. */
function raiseCones(cones: readonly ConeLayers[], fromIndex: number, activeKey: string | null): void {
  for (const cone of cones.slice(fromIndex)) {
    if (cone.key !== activeKey) raiseCone(cone);
  }
  if (activeKey === null) return;
  for (const cone of cones) {
    if (cone.key === activeKey) raiseCone(cone);
  }
}

function removeConeLayers(cones: readonly ConeLayers[]): void {
  for (const { casing, fill } of cones) {
    casing.remove();
    fill.remove();
  }
}

export interface PointQueryOverlayOptions {
  pointQueryCoord: LatLon | null;
  pointCoordLabel?: string | null;
  gazeCones?: readonly LandmarkGazeCone[];
  showCameraCones?: boolean;
  hoveredShotKey?: string | null;
  previewTrackSection?: PreviewTrackSection | null;
  /** The shared-start chooser hides overlays while it is open. */
  sharedStartId: string | null;
  onPointQuery?: (point: LatLon, radiusM: number) => void;
}

/** Drops a coordinate pin on empty map clicks and draws the pin, camera view cones, and hovered shot track section. */
const SINGLE_CLICK_DELAY_MS = 220;

export function usePointQueryOverlays(
  { leafletRef, mapRef, colorsRef, rendererRef, mapReady }: LeafletMapHandles,
  {
    pointQueryCoord,
    pointCoordLabel = null,
    gazeCones = [],
    showCameraCones = true,
    hoveredShotKey = null,
    previewTrackSection = null,
    sharedStartId,
    onPointQuery,
  }: PointQueryOverlayOptions,
): void {
  const queryMarkerRef = useRef<Leaflet.CircleMarker | null>(null);
  const coneLayersRef = useRef<ConeLayers[]>([]);
  const hoveredShotKeyRef = useLatestRef(hoveredShotKey);
  const styledHoverKeyRef = useRef<string | null>(null);
  const previewTrackLayersRef = useRef<Leaflet.Path[]>([]);
  const onPointQueryRef = useLatestRef(onPointQuery);

  useEffect(() => {
    const map = mapRef.current;
    if (!mapReady || !map) return;
    let pendingTimer: ReturnType<typeof setTimeout> | null = null;
    const cancelPending = () => {
      if (pendingTimer !== null) {
        clearTimeout(pendingTimer);
        pendingTimer = null;
      }
    };
    const handleClick = (event: Leaflet.LeafletMouseEvent) => {
      if (!onPointQueryRef.current) return;
      if (event?.originalEvent && event.originalEvent.detail > 1) {
        cancelPending();
        return;
      }
      const latlng = event?.latlng;
      if (!latlng) return;
      cancelPending();
      const point = latLonOf(latlng);
      // Wait briefly so double-click zoom gestures cancel the pin drop instead of opening Landmark Shots.
      pendingTimer = setTimeout(() => {
        pendingTimer = null;
        onPointQueryRef.current?.(point, LANDMARK_PROXIMITY_RADIUS_M);
      }, SINGLE_CLICK_DELAY_MS);
    };
    map.on('click', handleClick);
    map.on('dblclick', cancelPending);
    map.on('zoomstart', cancelPending);
    return () => {
      cancelPending();
      map.off('click', handleClick);
      map.off('dblclick', cancelPending);
      map.off('zoomstart', cancelPending);
    };
  }, [mapReady, mapRef, onPointQueryRef]);

  useEffect(() => () => {
    queryMarkerRef.current?.remove();
    queryMarkerRef.current = null;
  }, []);

  useEffect(() => {
    queryMarkerRef.current?.remove();
    queryMarkerRef.current = null;
    const ready = readyLeaflet({ leafletRef, mapRef, mapReady });
    const colors = colorsRef.current;
    if (!ready || !colors || !pointQueryCoord) return;
    const { L, map } = ready;

    const marker = L.circleMarker([pointQueryCoord.lat, pointQueryCoord.lon], {
      renderer: rendererRef.current ?? undefined,
      radius: 8,
      color: colors.marker,
      weight: 2.5,
      fillColor: colors.selected,
      fillOpacity: 1,
      interactive: false,
    });
    if (pointCoordLabel && typeof marker.bindTooltip === 'function') {
      marker.bindTooltip(pointCoordLabel, {
        permanent: true,
        direction: 'right',
        offset: [12, 0],
        interactive: false,
        className: 'atlas-landmark-pin-tooltip',
      });
    }
    marker.addTo(map);
    marker.bringToFront?.();
    queryMarkerRef.current = marker;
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
  }, [colorsRef, leafletRef, mapReady, mapRef, pointCoordLabel, pointQueryCoord, rendererRef]);

  useEffect(() => {
    removeConeLayers(coneLayersRef.current);
    coneLayersRef.current = [];
    const activeKey = hoveredShotKeyRef.current;
    styledHoverKeyRef.current = activeKey;
    const ready = readyLeaflet({ leafletRef, mapRef, mapReady });
    const colors = colorsRef.current;
    if (
      !ready ||
      !colors ||
      !pointQueryCoord ||
      sharedStartId !== null ||
      !showCameraCones ||
      gazeCones.length === 0
    ) {
      return;
    }
    const { L, map } = ready;

    const renderer = rendererRef.current ?? undefined;
    const created: ConeLayers[] = [];
    for (const cone of gazeCones) {
      if (
        cone.footprint.length < 3 ||
        !cone.footprint.every(({ lat, lon }) => Number.isFinite(lat) && Number.isFinite(lon))
      ) {
        continue;
      }
      const isActive = activeKey !== null && cone.key === activeKey;
      const vertices: Leaflet.LatLngTuple[] = cone.footprint.map(({ lat, lon }) => [
        lat,
        unwrapLongitude(lon, pointQueryCoord.lon),
      ]);
      const casing = L.polygon(vertices, {
        renderer,
        color: GAZE_PREVIEW_HALO,
        ...coneCasingStyle(isActive),
        fill: false,
        lineJoin: 'round',
        interactive: false,
      });
      const fill = L.polygon(vertices, {
        renderer,
        color: colors.selected,
        fillColor: colors.selected,
        ...coneFillStyle(isActive),
        lineJoin: 'round',
        interactive: false,
      });
      casing.addTo(map);
      fill.addTo(map);
      created.push({ key: cone.key, casing, fill });
    }

    raiseCones(created, created.length, activeKey);
    queryMarkerRef.current?.bringToFront?.();
    coneLayersRef.current = created;
    return () => {
      removeConeLayers(coneLayersRef.current);
      coneLayersRef.current = [];
    };
  }, [
    colorsRef,
    gazeCones,
    hoveredShotKeyRef,
    leafletRef,
    mapReady,
    mapRef,
    pointQueryCoord,
    rendererRef,
    sharedStartId,
    showCameraCones,
  ]);

  useEffect(() => {
    const previousKey = styledHoverKeyRef.current;
    styledHoverKeyRef.current = hoveredShotKey;
    const cones = coneLayersRef.current;
    if (previousKey === hoveredShotKey || cones.length === 0) return;
    for (const cone of cones) {
      if (cone.key === previousKey) styleCone(cone, false);
      else if (cone.key === hoveredShotKey) styleCone(cone, true);
    }
    // Re-raise from the previous cone's slot so stacking matches a fresh build: list order, hovered on top.
    const previousIndex = cones.findIndex((cone) => cone.key === previousKey);
    raiseCones(cones, previousIndex === -1 ? cones.length : previousIndex, hoveredShotKey);
    queryMarkerRef.current?.bringToFront?.();
  }, [hoveredShotKey]);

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
}
