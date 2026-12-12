'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';

import type { Bbox } from 'drone-path-core/geo';
import { computeItemsBounds } from '../lib/archivecluster.js';
import type { ArchiveMapClipItem } from '../lib/archivecluster.js';
import { boundsToBbox, latLonOf, toLeafletBounds } from '../lib/archivemapgeometry.js';
import type { ArchiveMapView } from './useArchiveWorkspace.js';
import type { LeafletMapLifecycle } from './useLeafletMap.js';
import { useLatestRef } from './useLatestRef.js';

const VIEWPORT_DEBOUNCE_MS = 180;
export const ARCHIVE_DETAIL_MIN_ZOOM = 14;
export const DEFAULT_ZOOM = 2;
const DEFAULT_CENTER: [number, number] = [20, 0];
const FIT_OPTIONS: Leaflet.FitBoundsOptions = { padding: [32, 32], maxZoom: 16 };

export interface ViewportSyncOptions {
  spatialItems: readonly ArchiveMapClipItem[];
  spatialBounds: Bbox | null;
  libraryBounds?: Bbox | null;
  initialMapView: ArchiveMapView | null;
  onBoundsChange?: (bbox: Bbox | null) => void;
  onDetailViewportChange?: (bbox: Bbox | null) => void;
  onMapViewChange?: (view: ArchiveMapView) => void;
}

export interface ViewportSync {
  zoom: number;
  /** Sets the first view and follows map moves; pass to useLeafletMap. */
  lifecycle: LeafletMapLifecycle;
  canFitAll: boolean;
  handleFitAll: () => void;
}

/**
 * Restores or auto-fits the first view, fits all on request, and reports the
 * view, bounds and debounced detail viewport to the caller.
 */
export function useViewportSync({
  spatialItems,
  spatialBounds,
  libraryBounds,
  initialMapView,
  onBoundsChange,
  onDetailViewportChange,
  onMapViewChange,
}: ViewportSyncOptions): ViewportSync {
  const leafletRef = useRef<typeof Leaflet | null>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const hasAutoFittedRef = useRef(false);
  const suppressViewportRef = useRef(false);
  const pendingFitAllRef = useRef(false);
  const viewportTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastDetailActiveRef = useRef(false);

  const onBoundsChangeRef = useLatestRef(onBoundsChange);
  const onDetailViewportChangeRef = useLatestRef(onDetailViewportChange);
  const initialMapViewRef = useLatestRef(initialMapView);
  const onMapViewChangeRef = useLatestRef(onMapViewChange);

  // The library-wide bounds win when the caller provides them; null means it has none to fit.
  const fitTarget = libraryBounds !== undefined ? libraryBounds : spatialBounds;

  // A library emptied by the caller auto-fits again once it has bounds.
  useEffect(() => {
    if (libraryBounds === null) hasAutoFittedRef.current = false;
  }, [libraryBounds]);

  const spatialItemsRef = useRef(spatialItems);
  useEffect(() => {
    spatialItemsRef.current = spatialItems;
  }, [spatialItems]);

  const emitBounds = useCallback((map: Leaflet.Map) => {
    if (typeof map.getBounds !== 'function') return;
    onBoundsChangeRef.current?.(boundsToBbox(map.getBounds()));
  }, [onBoundsChangeRef]);

  const emitMapView = useCallback((map: Leaflet.Map) => {
    if (typeof map.getCenter !== 'function') return;
    onMapViewChangeRef.current?.({ center: latLonOf(map.getCenter()), zoom: map.getZoom() });
  }, [onMapViewChangeRef]);

  const emitDetailViewport = useCallback((map: Leaflet.Map, bbox?: Bbox) => {
    const cb = onDetailViewportChangeRef.current;
    if (!cb || typeof map.getZoom !== 'function' || typeof map.getBounds !== 'function') return;
    if (map.getZoom() >= ARCHIVE_DETAIL_MIN_ZOOM) {
      lastDetailActiveRef.current = true;
      cb(bbox ?? boundsToBbox(map.getBounds()));
    } else if (lastDetailActiveRef.current) {
      lastDetailActiveRef.current = false;
      cb(null);
    }
  }, [onDetailViewportChangeRef]);

  const scheduleViewportUpdate = useCallback(
    (map: Leaflet.Map) => {
      if (suppressViewportRef.current) return;
      if (viewportTimerRef.current) clearTimeout(viewportTimerRef.current);
      viewportTimerRef.current = setTimeout(() => {
        viewportTimerRef.current = null;
        const bbox = boundsToBbox(map.getBounds());
        emitDetailViewport(map, bbox);
      }, VIEWPORT_DEBOUNCE_MS);
    },
    [emitDetailViewport],
  );

  // Leaflet reports a programmatic view change with zoomend and/or moveend, synchronously or
  // after an animation, but always ends it with one moveend; suppress until that one, which
  // is also the first moment the final view is known for detail tracks.
  const runProgrammaticMove = useCallback(
    (map: Leaflet.Map, move: () => void) => {
      suppressViewportRef.current = true;
      map.once('moveend', () => {
        suppressViewportRef.current = false;
        emitDetailViewport(map);
      });
      move();
    },
    [emitDetailViewport],
  );

  const fitMapTo = useCallback(
    (map: Leaflet.Map, L: typeof Leaflet, bbox: Bbox) => {
      runProgrammaticMove(map, () => map.fitBounds(toLeafletBounds(L, bbox), FIT_OPTIONS));
      setZoom(map.getZoom());
      emitBounds(map);
      emitMapView(map);
    },
    [emitBounds, emitMapView, runProgrammaticMove],
  );

  const lifecycle = useMemo<LeafletMapLifecycle>(() => ({
    onCreate: (map, L) => {
      leafletRef.current = L;
      mapRef.current = map;
      const initialBounds = computeItemsBounds(spatialItemsRef.current);
      const savedView = initialMapViewRef.current;
      if (!savedView && initialBounds) {
        hasAutoFittedRef.current = true;
        fitMapTo(map, L, initialBounds);
      } else {
        // Restoring a saved view marks auto-fit done so spatialBounds updates do not override it.
        if (savedView) hasAutoFittedRef.current = true;
        runProgrammaticMove(map, () => {
          if (savedView) map.setView([savedView.center.lat, savedView.center.lon], savedView.zoom);
          else map.setView(DEFAULT_CENTER, DEFAULT_ZOOM);
        });
        setZoom(map.getZoom());
        emitBounds(map);
      }

      const handleMoveOrZoom = () => {
        setZoom(map.getZoom());
        scheduleViewportUpdate(map);
        emitBounds(map);
        emitMapView(map);
      };
      map.on('zoomend', handleMoveOrZoom);
      map.on('moveend', handleMoveOrZoom);
      setMapReady(true);
    },
    onRemove: (map) => {
      if (viewportTimerRef.current) {
        clearTimeout(viewportTimerRef.current);
        viewportTimerRef.current = null;
        emitDetailViewport(map);
      }
      mapRef.current = null;
      leafletRef.current = null;
    },
  }), [emitBounds, emitDetailViewport, emitMapView, fitMapTo, initialMapViewRef, runProgrammaticMove, scheduleViewportUpdate]);

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!mapReady || !L || !map || !fitTarget) return;

    if (!hasAutoFittedRef.current || pendingFitAllRef.current) {
      hasAutoFittedRef.current = true;
      pendingFitAllRef.current = false;
      fitMapTo(map, L, fitTarget);
    }
  }, [fitMapTo, fitTarget, mapReady]);

  const handleFitAll = useCallback(() => {
    if (viewportTimerRef.current) {
      clearTimeout(viewportTimerRef.current);
      viewportTimerRef.current = null;
    }
    pendingFitAllRef.current = true;

    const L = leafletRef.current;
    const map = mapRef.current;
    if (L && map && fitTarget) {
      pendingFitAllRef.current = false;
      fitMapTo(map, L, fitTarget);
    } else if (lastDetailActiveRef.current) {
      lastDetailActiveRef.current = false;
      onDetailViewportChangeRef.current?.(null);
    }
  }, [fitMapTo, fitTarget, onDetailViewportChangeRef]);

  return { zoom, lifecycle, canFitAll: Boolean(fitTarget), handleFitAll };
}
