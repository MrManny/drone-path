'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type * as Leaflet from 'leaflet';

import { archivePosterUrlFor } from '../../shared/appurls.js';
import { leafName } from '../../shared/errors.js';
import { clusterArchiveClips } from '../lib/archivecluster.js';
import type { ArchiveClusterResult, ArchiveMapClipItem, ArchiveMapCluster } from '../lib/archivecluster.js';
import {
  recordedStart,
  startClusterCanExpand,
  toLeafletBounds,
} from '../lib/archivemapgeometry.js';
import type { Translate } from '../../shared/desktop-i18n/loader.js';
import { readyLeaflet } from './useLeafletMap.js';
import type { LeafletMapHandles } from './useLeafletMap.js';
import { useLatestRef } from './useLatestRef.js';

const START_PANE = 'archive-start-markers';

export interface StartMarkerOptions {
  clusterResult: ArchiveClusterResult;
  zoom: number;
  itemByPath: ReadonlyMap<string, ArchiveMapClipItem>;
  selectedClipPath: string | null;
  hoveredClipPath: string | null;
  setHoveredClipPath: Dispatch<SetStateAction<string | null>>;
  setHoveredCluster: Dispatch<SetStateAction<ArchiveMapCluster | null>>;
  onSelectClip: (clipPath: string) => void;
  t: Translate;
}

export interface StartMarkers {
  startResult: ArchiveClusterResult;
  /** The start cluster that cannot expand further, whose recordings the chooser lists. */
  sharedStartId: string | null;
  setSharedStartId: Dispatch<SetStateAction<string | null>>;
  selectStart: (item: ArchiveMapClipItem) => void;
}

/** Places a focusable button at each recording's first fix, clustering starts that would overlap. */
export function useStartMarkers(
  { leafletRef, mapRef, mapReady }: LeafletMapHandles,
  {
    clusterResult,
    zoom,
    itemByPath,
    selectedClipPath,
    hoveredClipPath,
    setHoveredClipPath,
    setHoveredCluster,
    onSelectClip,
    t,
  }: StartMarkerOptions,
): StartMarkers {
  const startButtonsRef = useRef<{ button: HTMLButtonElement; clipPaths: string[]; position: Leaflet.LatLngTuple }[]>([]);
  const startGroupRef = useRef<Leaflet.LayerGroup | null>(null);
  const startLayersRef = useRef(new Map<string, { button: HTMLButtonElement; marker: Leaflet.Marker }>());
  const startDragRef = useRef(false);
  const pendingStartFocusRef = useRef<{ button: HTMLButtonElement; clipPaths: string[] } | null>(null);
  const onSelectClipRef = useLatestRef(onSelectClip);
  const [sharedStartId, setSharedStartId] = useState<string | null>(null);

  const startItems = useMemo(() => clusterResult.items.flatMap((item) => {
    const first = recordedStart(item);
    return first ? [{ ...item, lat: first.lat, lon: first.lon, bounds: {
      minLat: first.lat, maxLat: first.lat, minLon: first.lon, maxLon: first.lon,
    } }] : [];
  }), [clusterResult]);
  const startResult = useMemo(() => {
    const result = clusterArchiveClips(startItems, zoom, { maxZoom: 19, radiusPx: 28 });
    const byPath = new Map(startItems.map((item) => [item.clip.path, item]));
    return { ...result, clusters: result.clusters.map((cluster) => {
      // Fixed clustering anchors are >28px apart; averaged centers can overlap.
      const anchor = byPath.get(cluster.clipPaths[0])!;
      return { ...cluster, lat: anchor.lat, lon: anchor.lon };
    }) };
  }, [startItems, zoom]);

  const selectStart = useCallback((item: ArchiveMapClipItem) => {
    const first = recordedStart(item);
    if (!first) return;
    setSharedStartId(null);
    onSelectClipRef.current(item.clip.path);
  }, [onSelectClipRef]);

  useEffect(() => {
    const ready = readyLeaflet({ leafletRef, mapRef, mapReady });
    if (!ready) return;
    const { L, map } = ready;
    const pane = map.getPane(START_PANE) ?? map.createPane(START_PANE);
    pane.style.zIndex = '665';
    pane.style.pointerEvents = 'none';
    const group = L.layerGroup().addTo(map);
    startGroupRef.current = group;
    const layers = startLayersRef.current;
    const markDrag = () => { startDragRef.current = true; };
    map.on('dragstart', markDrag);
    return () => {
      startButtonsRef.current = [];
      startGroupRef.current = null;
      pendingStartFocusRef.current = null;
      layers.clear();
      map.off('dragstart', markDrag);
      group.remove();
    };
  }, [leafletRef, mapReady, mapRef]);

  useEffect(() => {
    const ready = readyLeaflet({ leafletRef, mapRef, mapReady });
    const group = startGroupRef.current;
    if (!ready || !group) return;
    const { L, map } = ready;
    const layers = startLayersRef.current;
    const activeKeys = new Set<string>();
    const buttons: typeof startButtonsRef.current = [];
    let transferringFocus = false;
    const add = (lat: number, lon: number, clipPaths: string[], cluster?: ArchiveMapCluster) => {
      const item = itemByPath.get(clipPaths[0]);
      if (!item) return;
      const key = cluster ? cluster.id : `clip:${item.clip.path}`;
      const position: Leaflet.LatLngTuple = [lat, lon];
      activeKeys.add(key);
      const existing = layers.get(key);
      // Keep native focus while viewport queries replace overview tracks with detail.
      const isPhotoItem = !cluster && item.clip.mediaType === 'photo';
      const isOffline = clipPaths.every((path) => itemByPath.get(path)?.clip.availability === 'offline');
      const posterId = item.clip.posterId;
      const showPhotoThumb = isPhotoItem && !isOffline && Boolean(posterId);
      const button = existing?.button ?? document.createElement('button');
      button.type = 'button';
      button.className = `archive-start-button${cluster ? ' is-cluster' : ''}${isPhotoItem ? ' is-photo' : ''}${showPhotoThumb ? ' has-thumb' : ''}`;
      button.title = cluster
        ? t('archiveWorkspace.recordingCount', { count: clipPaths.length })
        : isPhotoItem
          ? t('archiveMap.photoPin', { name: leafName(item.clip.path) })
          : t('archiveMap.recordingStart', { name: leafName(item.clip.path) });
      button.setAttribute('aria-label', button.title);
      if (cluster) {
        button.textContent = String(clipPaths.length);
      } else if (showPhotoThumb && posterId) {
        const posterUrl = archivePosterUrlFor(posterId);
        let img = button.querySelector<HTMLImageElement>('img.archive-start-thumb');
        if (!img) {
          button.textContent = '';
          img = document.createElement('img');
          img.className = 'archive-start-thumb';
          img.alt = '';
          img.decoding = 'async';
          img.loading = 'lazy';
          img.onerror = () => {
            img?.remove();
            button.classList.remove('has-thumb');
          };
          button.appendChild(img);
        }
        if (img.getAttribute('src') !== posterUrl) {
          img.setAttribute('src', posterUrl);
        }
      } else {
        button.textContent = '';
      }
      button.dataset.offline = String(isOffline);
      if (isPhotoItem) button.dataset.mediaType = 'photo';
      else delete button.dataset.mediaType;
      const highlight = () => {
        setHoveredCluster(cluster ?? null);
        setHoveredClipPath(cluster ? null : item.clip.path);
      };
      const clearHighlight = () => {
        if (button.matches(':hover, :focus')) return;
        setHoveredCluster(null);
        setHoveredClipPath((previous) => previous === item.clip.path ? null : previous);
      };
      button.onmouseenter = highlight;
      button.onfocus = () => {
        if (!transferringFocus) map.panInside(position, { padding: [28, 28] });
        highlight();
      };
      button.onmouseleave = clearHighlight;
      button.onblur = clearHighlight;
      button.onmousedown = () => { startDragRef.current = false; };
      button.ondblclick = (event) => event.stopPropagation();
      button.onkeydown = (event) => {
        if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
      };
      button.onclick = (event) => {
        event.stopPropagation();
        // Native button clicks precede Leaflet's usual post-drag click suppression.
        // Keyboard-generated clicks have detail 0 and must remain available after panning.
        if (event.detail !== 0 && startDragRef.current) return;
        if (!cluster) {
          selectStart(item);
        } else if (startClusterCanExpand(cluster, map.getZoom())) {
          const keyboardExpansion = event.detail === 0 && document.activeElement === button;
          const previousZoom = map.getZoom();
          // Resolve keyboard expansion in one move so a later wheel zoom cannot inherit its focus handoff.
          map.fitBounds(toLeafletBounds(L, cluster.bounds), {
            padding: [48, 48], maxZoom: 19, ...(keyboardExpansion ? { animate: false } : {}),
          });
          if (keyboardExpansion && map.getZoom() !== previousZoom) {
            pendingStartFocusRef.current = { button, clipPaths };
          }
        } else {
          setSharedStartId(cluster.id);
        }
      };
      if (existing) {
        existing.marker.setLatLng(position);
      } else {
        const size: [number, number] = showPhotoThumb ? [36, 36] : [28, 28];
        const anchor: [number, number] = showPhotoThumb ? [18, 18] : [14, 14];
        const marker = L.marker(position, {
          pane: START_PANE, keyboard: false, bubblingMouseEvents: true,
          icon: L.divIcon({ className: 'archive-start-icon', html: button, iconSize: size, iconAnchor: anchor }),
        }).addTo(group);
        layers.set(key, { button, marker });
      }
      buttons.push({ button, clipPaths, position });
    };
    for (const item of startResult.items) add(item.lat, item.lon, [item.clip.path]);
    for (const cluster of startResult.clusters) add(cluster.lat, cluster.lon, cluster.clipPaths, cluster);
    const pendingFocus = pendingStartFocusRef.current;
    pendingStartFocusRef.current = null;
    let expandedPaths: string[] | undefined;
    for (const [key, { button, marker }] of layers) {
      if (activeKeys.has(key)) continue;
      if (pendingFocus?.button === button && document.activeElement === button) {
        expandedPaths = pendingFocus.clipPaths;
      }
      group.removeLayer(marker);
      layers.delete(key);
    }
    startButtonsRef.current = buttons;
    if (expandedPaths) {
      const bounds = map.getBounds();
      const child = buttons.find(({ clipPaths, position }) =>
        clipPaths.some((path) => expandedPaths.includes(path)) && bounds.contains(position));
      if (child) {
        transferringFocus = true;
        child.button.focus({ preventScroll: true });
        transferringFocus = false;
      }
    }
  }, [itemByPath, leafletRef, mapReady, mapRef, selectStart, setHoveredClipPath, setHoveredCluster, startResult, t]);

  useEffect(() => {
    for (const { button, clipPaths } of startButtonsRef.current) {
      const selected = selectedClipPath !== null && clipPaths.includes(selectedClipPath);
      button.setAttribute('data-selected', String(selected));
      button.setAttribute('data-hovered', String(hoveredClipPath !== null && clipPaths.includes(hoveredClipPath)));
      button.setAttribute('aria-pressed', String(selected));
    }
  }, [selectedClipPath, hoveredClipPath, startResult, itemByPath, mapReady, t]);

  return { startResult, sharedStartId, setSharedStartId, selectStart };
}
