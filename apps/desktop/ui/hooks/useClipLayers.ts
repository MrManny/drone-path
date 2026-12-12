'use client';

import { useEffect, useRef } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type * as Leaflet from 'leaflet';

import type { LatLon } from 'drone-path-core/geo';
import { ARCHIVE_CLUSTER_MAX_ZOOM } from '../lib/archivecluster.js';
import type { ArchiveClusterResult, ArchiveMapClipItem, ArchiveMapCluster } from '../lib/archivecluster.js';
import { latLonOf, queryRadiusForZoom, sameClipGeometry, toLeafletBounds } from '../lib/archivemapgeometry.js';
import { pathStyleFor, pointStyleFor } from '../lib/archivemapstyle.js';
import type { LeafletMapHandles } from './useLeafletMap.js';
import { useLatestRef } from './useLatestRef.js';

export interface ClipLayerOptions {
  clusterResult: ArchiveClusterResult;
  selectedClipPath: string | null;
  hoveredClipPath: string | null;
  setHoveredClipPath: Dispatch<SetStateAction<string | null>>;
  setHoveredCluster: Dispatch<SetStateAction<ArchiveMapCluster | null>>;
  onSelectClip: (clipPath: string) => void;
  onPointQuery?: (point: LatLon, radiusM: number) => void;
}

/** Draws cluster markers and clip tracks, restyling only the clips whose selected or hovered state changed. */
export function useClipLayers(
  { leafletRef, mapRef, colorsRef, rendererRef, vectorGroupRef, mapReady }: LeafletMapHandles,
  {
    clusterResult,
    selectedClipPath,
    hoveredClipPath,
    setHoveredClipPath,
    setHoveredCluster,
    onSelectClip,
    onPointQuery,
  }: ClipLayerOptions,
): void {
  const clipLayersRef = useRef<Map<string, { item: ArchiveMapClipItem; layers: Leaflet.Path[] }>>(
    new Map(),
  );
  const clusterLayersRef = useRef<Leaflet.CircleMarker[]>([]);
  const onSelectClipRef = useLatestRef(onSelectClip);
  const onPointQueryRef = useLatestRef(onPointQuery);

  const selectedRef = useRef(selectedClipPath);
  const hoveredRef = useRef(hoveredClipPath);
  useEffect(() => {
    selectedRef.current = selectedClipPath;
    hoveredRef.current = hoveredClipPath;
  }, [selectedClipPath, hoveredClipPath]);
  const styledActiveRef = useRef<{ selected: string | null; hovered: string | null }>({
    selected: null,
    hovered: null,
  });

  useEffect(() => {
    const clipLayers = clipLayersRef.current;
    return () => {
      clipLayers.clear();
      clusterLayersRef.current = [];
    };
  }, []);

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const renderer = rendererRef.current;
    const group = vectorGroupRef.current;
    const colors = colorsRef.current;
    if (!mapReady || !L || !map || !renderer || !group || !colors) return;

    for (const marker of clusterLayersRef.current) group.removeLayer(marker);
    clusterLayersRef.current = [];

    const { clusters, items } = clusterResult;

    for (const cluster of clusters) {
      const radius = Math.min(24, 12 + Math.log2(cluster.count) * 4);
      const marker = L.circleMarker([cluster.lat, cluster.lon], {
        renderer,
        radius,
        color: colors.outline,
        weight: 2,
        fillColor: colors.selected,
        fillOpacity: 0.92,
      });
      if (typeof marker.bindTooltip === 'function') {
        marker.bindTooltip(String(cluster.count), {
          permanent: true,
          direction: 'center',
          interactive: false,
          className: 'archive-cluster-label',
        });
      }
      marker.on('mouseover', () => setHoveredCluster(cluster));
      marker.on('mouseout', () =>
        setHoveredCluster((prev) => (prev?.id === cluster.id ? null : prev)),
      );
      marker.on('click', (event) => {
        L.DomEvent?.stopPropagation?.(event);
        map.fitBounds(toLeafletBounds(L, cluster.bounds), {
          padding: [32, 32],
          maxZoom: ARCHIVE_CLUSTER_MAX_ZOOM + 3,
        });
      });
      marker.addTo(group);
      clusterLayersRef.current.push(marker);
    }

    const clipLayers = clipLayersRef.current;
    const presentPaths = new Set<string>();
    for (const item of items) {
      const clipPath = item.clip.path;
      presentPaths.add(clipPath);
      const existing = clipLayers.get(clipPath);
      if (existing && sameClipGeometry(existing.item, item)) {
        existing.item = item;
        continue;
      }
      if (existing) {
        for (const layer of existing.layers) group.removeLayer(layer);
      }

      const styleOptions = pathStyleFor(item, selectedRef.current, hoveredRef.current, colors);
      const created: Leaflet.Path[] = [];

      const segments = item.track.filter((seg) => seg.length > 0);
      if (segments.length === 0) {
        const dot = L.circleMarker([item.lat, item.lon], {
          renderer,
          radius: 5,
          ...pointStyleFor(styleOptions),
        });
        created.push(dot);
      } else {
        for (const segment of segments) {
          const layer =
            segment.length === 1
              ? L.circleMarker([segment[0].lat, segment[0].lon], {
                  renderer,
                  radius: 5,
                  ...pointStyleFor(styleOptions),
                })
              : L.polyline(
                  segment.map((pt) => [pt.lat, pt.lon] as Leaflet.LatLngTuple),
                  {
                    renderer,
                    smoothFactor: 0,
                    ...styleOptions,
                  },
                );
          created.push(layer);
        }
      }

      for (const layer of created) {
        layer.on('mouseover', () => {
          setHoveredCluster(null);
          setHoveredClipPath(clipPath);
        });
        layer.on('mouseout', () => {
          setHoveredClipPath((prev) => (prev === clipPath ? null : prev));
        });
        layer.on('click', (event) => {
          L.DomEvent?.stopPropagation?.(event);
          onSelectClipRef.current(clipPath);
          if (onPointQueryRef.current) {
            const latlng = event?.latlng;
            const point: LatLon = latlng ? latLonOf(latlng) : { lat: item.lat, lon: item.lon };
            onPointQueryRef.current(point, queryRadiusForZoom(map.getZoom()));
          }
        });
        layer.addTo(group);
      }

      clipLayers.set(clipPath, { item, layers: created });
    }

    for (const [clipPath, entry] of clipLayers) {
      if (presentPaths.has(clipPath)) continue;
      for (const layer of entry.layers) group.removeLayer(layer);
      clipLayers.delete(clipPath);
    }

    // Cluster markers sit beneath clip tracks, and the active clip above the rest.
    // Reverse so each marker lands beneath the earlier ones, preserving their stacking order.
    for (const marker of clusterLayersRef.current.toReversed()) marker.bringToBack?.();
    for (const clipPath of [hoveredRef.current, selectedRef.current]) {
      if (clipPath === null) continue;
      for (const layer of clipLayers.get(clipPath)?.layers ?? []) layer.bringToFront?.();
    }
  }, [
    clusterResult,
    colorsRef,
    leafletRef,
    mapReady,
    mapRef,
    onPointQueryRef,
    onSelectClipRef,
    rendererRef,
    setHoveredClipPath,
    setHoveredCluster,
    vectorGroupRef,
  ]);

  useEffect(() => {
    const previous = styledActiveRef.current;
    styledActiveRef.current = { selected: selectedClipPath, hovered: hoveredClipPath };
    const colors = colorsRef.current;
    if (!colors) return;
    // A clip's style depends only on whether it is the selected or hovered one, so only
    // the previously and newly active clips can change appearance.
    const changedPaths = new Set(
      [previous.selected, previous.hovered, selectedClipPath, hoveredClipPath].filter(
        (clipPath): clipPath is string => clipPath !== null,
      ),
    );
    for (const clipPath of changedPaths) {
      const entry = clipLayersRef.current.get(clipPath);
      if (!entry) continue;
      const nextStyle = pointStyleFor(pathStyleFor(entry.item, selectedClipPath, hoveredClipPath, colors));
      for (const layer of entry.layers) layer.setStyle?.(nextStyle);
    }
    for (const clipPath of [hoveredClipPath, selectedClipPath]) {
      if (clipPath === null) continue;
      for (const layer of clipLayersRef.current.get(clipPath)?.layers ?? []) layer.bringToFront?.();
    }
  }, [colorsRef, selectedClipPath, hoveredClipPath]);
}
