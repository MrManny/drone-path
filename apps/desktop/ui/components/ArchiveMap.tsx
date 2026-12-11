'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Crosshair, LocateFixed, Minus, Plus } from 'lucide-react';

import type { Bbox, LatLon } from 'drone-path-core/geo';
import type { GroundFootprint } from 'drone-path-core/ground-footprint';
import type { MapStyle } from 'drone-path-engine/config';
import { CAMERA_VIEW_COLOR } from 'drone-path-engine/renderer/cameraview';
import { TILE_BASE } from '../../shared/appurls.js';
import { leafName } from '../../shared/errors.js';
import type { ArchiveFlightClipDto, ArchiveFlightDto, ArchiveNearHit } from '../../shared/ipc.js';
import {
  ARCHIVE_CLUSTER_MAX_ZOOM,
  clusterArchiveClips,
  computeItemsBounds,
  extractClipSpatialItems,
  wrapLon,
} from '../lib/archivecluster.js';
import type { ArchiveMapClipItem, ArchiveMapCluster } from '../lib/archivecluster.js';
import { useLatestRef } from '../hooks/useLatestRef.js';
import { readArchiveMapColors } from '../lib/archivemapcolors.js';
import type { ArchiveMapColors } from '../lib/archivemapcolors.js';
import { formatArchiveDistance } from '../lib/archivedistance.js';
import { formatTime } from '../lib/frametime.js';
import { useTranslation } from '../lib/i18n.js';
import type { ArchiveMapView } from '../hooks/useArchiveWorkspace.js';
import { ArchiveExportMenu } from './ArchiveExportMenu.js';
import { ArchiveMapStyleMenu } from './ArchiveMapStyleMenu.js';
import { ArchivePointPopover } from './ArchivePointPopover.js';
import { BusyStatus } from './BusyStatus.js';

const VIEWPORT_DEBOUNCE_MS = 180;
const FLIGHT_HOVER_PANE = 'archive-flight-hover';
const MIN_VISIBLE_TRACK_PX = 12;
export const ARCHIVE_DETAIL_MIN_ZOOM = 14;
const DEFAULT_CENTER: [number, number] = [20, 0];
const DEFAULT_ZOOM = 2;
const FIT_OPTIONS: Leaflet.FitBoundsOptions = { padding: [32, 32], maxZoom: 16 };
const GAZE_PREVIEW_HALO = 'rgba(10, 14, 20, 0.82)';

function unwrapLonNear(lon: number, referenceLon: number): number {
  const diff = lon - referenceLon;
  if (diff >= -180 && diff <= 180) return lon;
  return referenceLon + ((((diff % 360) + 540) % 360) - 180);
}

function recordedStart(item: ArchiveMapClipItem) {
  for (const segment of item.track) {
    const point = segment.find(({ lat, lon }) => Number.isFinite(lat) && Number.isFinite(lon)
      && Math.abs(lat) <= 90 && Math.abs(lon) <= 180);
    if (point) return point;
  }
  return null;
}

function startClusterCanExpand(cluster: ArchiveMapCluster, zoom: number): boolean {
  return zoom < 19 && (cluster.bounds.minLat !== cluster.bounds.maxLat || cluster.bounds.minLon !== cluster.bounds.maxLon);
}

export interface ArchiveMapProps {
  flights: readonly ArchiveFlightDto[];
  /** Unsearched flights, so a filename search does not hide recordings from the Export menu. */
  exportFlights?: readonly ArchiveFlightDto[];
  libraryBounds?: Bbox | null;
  hoveredFlightId?: string | null;
  style: MapStyle;
  selectedClipPath: string | null;
  onSelectClip: (clipPath: string) => void;
  onOpenClip?: (clipPath: string, seekSec?: number, referencePoint?: LatLon) => void;
  onExportMapVideo?: (clip: ArchiveFlightClipDto) => void;
  onExportFlightTrack?: (flightId: string) => void;
  onBoundsChange?: (bbox: Bbox | null) => void;
  onDetailViewportChange?: (bbox: Bbox | null) => void;
  initialMapView?: ArchiveMapView | null;
  onMapViewChange?: (view: ArchiveMapView) => void;
  onStyleChange?: (style: MapStyle) => void;
  pointQueryActive?: boolean;
  onTogglePointQuery?: () => void;
  pointQueryCoord?: LatLon | null;
  pointHits?: readonly ArchiveNearHit[] | null;
  pointQueryLoading?: boolean;
  onPointQuery?: (point: LatLon, radiusM: number) => void;
  onClearPointQuery?: () => void;
}

function queryRadiusForZoom(zoom: number): number {
  return Math.round(Math.min(500, Math.max(50, 100 * Math.pow(2, 14 - zoom))));
}

function tileUrlFor(style: MapStyle): string {
  return `${TILE_BASE}/${style}/{z}/{x}/{y}.png`;
}

function tileOptionsFor(style: MapStyle): Leaflet.TileLayerOptions {
  return style === 'topo' ? { maxZoom: 19, maxNativeZoom: 17 } : { maxZoom: 19 };
}

function clampLat(lat: number): number {
  return Math.max(-90, Math.min(90, lat));
}

function boundsToBbox(bounds: Leaflet.LatLngBounds): Bbox {
  const sw = bounds.getSouthWest();
  const ne = bounds.getNorthEast();
  const span = ne.lng - sw.lng;
  return {
    minLat: clampLat(sw.lat),
    maxLat: clampLat(ne.lat),
    minLon: span >= 360 ? -180 : wrapLon(sw.lng),
    maxLon: span >= 360 ? 180 : wrapLon(ne.lng),
  };
}

function toLeafletBounds(L: typeof Leaflet, bbox: Bbox): Leaflet.LatLngBounds {
  const east = bbox.minLon > bbox.maxLon ? bbox.maxLon + 360 : bbox.maxLon;
  return L.latLngBounds([bbox.minLat, bbox.minLon], [bbox.maxLat, east]);
}

function sameClipGeometry(a: ArchiveMapClipItem, b: ArchiveMapClipItem): boolean {
  return (
    a.track === b.track &&
    a.lat === b.lat &&
    a.lon === b.lon &&
    a.clip.availability === b.clip.availability
  );
}

function pathStyleFor(
  item: ArchiveMapClipItem,
  selectedClipPath: string | null,
  hoveredClipPath: string | null,
  colors: ArchiveMapColors,
): Leaflet.PathOptions {
  const isSelected = item.clip.path === selectedClipPath;
  const isHovered = item.clip.path === hoveredClipPath;
  const offline = item.clip.availability === 'offline';

  if (isSelected) {
    return {
      color: colors.selected,
      weight: 4,
      opacity: offline ? 0.75 : 1,
      dashArray: offline ? '6 4' : undefined,
    };
  }
  if (isHovered) {
    return {
      color: colors.hover,
      weight: 3.5,
      opacity: offline ? 0.75 : 0.95,
      dashArray: offline ? '6 4' : undefined,
    };
  }
  return {
    color: offline ? colors.offlineTrack : colors.track,
    weight: 2.5,
    opacity: offline ? 0.5 : 0.88,
    dashArray: offline ? '6 4' : undefined,
  };
}

function drawFlightHover(
  L: typeof Leaflet,
  map: Leaflet.Map,
  group: Leaflet.LayerGroup,
  renderer: Leaflet.Canvas,
  items: readonly ArchiveMapClipItem[],
  colors: ArchiveMapColors,
) {
  group.clearLayers();
  const segments = items.flatMap(({ track }) => track)
    .filter((segment) => segment.length > 0)
    .map((segment) => segment.map(({ lat, lon }): Leaflet.LatLngTuple => [lat, lon]));
  if (segments.length === 0) return;

  const viewport = L.bounds([0, 0], map.getSize());
  const visibleSegments: Leaflet.LatLngTuple[][] = [];
  let firstVisibleFix: Leaflet.LatLngTuple | undefined;
  let distinguishable = false;
  for (const segment of segments) {
    const points = segment.map((point) => map.latLngToContainerPoint(point));
    if (!firstVisibleFix) {
      const firstVisibleIndex = points.findIndex((point) => viewport.contains(point));
      if (firstVisibleIndex >= 0) firstVisibleFix = segment[firstVisibleIndex];
    }
    const visiblePoints: Leaflet.Point[] = [];
    for (let index = 1; index < points.length; index += 1) {
      const edge = L.LineUtil.clipSegment(points[index - 1], points[index], viewport);
      if (edge) visiblePoints.push(...edge);
    }
    if (visiblePoints.length === 0) continue;
    visibleSegments.push(segment);
    const span = L.bounds(visiblePoints).getSize();
    distinguishable ||= Math.hypot(span.x, span.y) >= MIN_VISIBLE_TRACK_PX;
  }

  const options = { renderer, interactive: false };
  if (!distinguishable && firstVisibleFix) {
    L.circleMarker(firstVisibleFix, {
      ...options, radius: 6, color: colors.outline, weight: 2,
      fillColor: colors.hover, fillOpacity: 1,
    }).addTo(group);
  } else if (visibleSegments.length > 0) {
    L.polyline(visibleSegments, {
      ...options, color: colors.outline, weight: 7, smoothFactor: 0,
    }).addTo(group);
    L.polyline(visibleSegments, {
      ...options, color: colors.hover, weight: 4, smoothFactor: 0,
    }).addTo(group);
  }
}

export function ArchiveMap({
  flights,
  exportFlights,
  libraryBounds,
  hoveredFlightId = null,
  style,
  selectedClipPath,
  onSelectClip,
  onOpenClip,
  onExportMapVideo,
  onExportFlightTrack,
  onBoundsChange,
  onDetailViewportChange,
  initialMapView = null,
  onMapViewChange,
  onStyleChange,
  pointQueryActive = false,
  onTogglePointQuery,
  pointQueryCoord = null,
  pointHits = null,
  pointQueryLoading = false,
  onPointQuery,
  onClearPointQuery,
}: ArchiveMapProps) {
  const t = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const leafletRef = useRef<typeof Leaflet | null>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const colorsRef = useRef<ArchiveMapColors | null>(null);
  const rendererRef = useRef<Leaflet.Canvas | null>(null);
  const tileLayerRef = useRef<Leaflet.TileLayer | null>(null);
  const vectorGroupRef = useRef<Leaflet.LayerGroup | null>(null);
  const queryMarkerRef = useRef<Leaflet.CircleMarker | null>(null);
  const previewFootprintLayersRef = useRef<Leaflet.Polygon[]>([]);
  const clipLayersRef = useRef<Map<string, { item: ArchiveMapClipItem; layers: Leaflet.Path[] }>>(
    new Map(),
  );
  const clusterLayersRef = useRef<Leaflet.CircleMarker[]>([]);
  const startButtonsRef = useRef<{ button: HTMLButtonElement; clipPaths: string[]; position: Leaflet.LatLngTuple }[]>([]);
  const startGroupRef = useRef<Leaflet.LayerGroup | null>(null);
  const startLayersRef = useRef(new Map<string, { button: HTMLButtonElement; marker: Leaflet.Marker }>());
  const startDragRef = useRef(false);
  const pendingStartFocusRef = useRef<{ button: HTMLButtonElement; clipPaths: string[] } | null>(null);

  const hasAutoFittedRef = useRef(false);
  const suppressViewportRef = useRef(false);
  const pendingFitAllRef = useRef(false);
  const fullBoundsRef = useRef<Bbox | null>(null);
  const viewportTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const onSelectClipRef = useLatestRef(onSelectClip);
  const onBoundsChangeRef = useLatestRef(onBoundsChange);
  const onDetailViewportChangeRef = useLatestRef(onDetailViewportChange);
  const lastDetailActiveRef = useRef(false);
  const initialMapViewRef = useLatestRef(initialMapView);
  const onMapViewChangeRef = useLatestRef(onMapViewChange);
  const onPointQueryRef = useLatestRef(onPointQuery);
  const pointQueryActiveRef = useLatestRef(pointQueryActive);
  const pointToggleRef = useRef<HTMLButtonElement>(null);
  const pointPromptId = useId();
  const [keyboardPointing, setKeyboardPointing] = useState(false);

  const [mapReady, setMapReady] = useState(false);
  const [tilesLoading, setTilesLoading] = useState(false);
  const [zoom, setZoom] = useState(DEFAULT_ZOOM);
  const [fullBounds, setFullBounds] = useState<Bbox | null>(null);
  const [hoveredClipPath, setHoveredClipPath] = useState<string | null>(null);
  const [hoveredCluster, setHoveredCluster] = useState<ArchiveMapCluster | null>(null);
  const [sharedStartId, setSharedStartId] = useState<string | null>(null);
  const [previewFootprint, setPreviewFootprint] = useState<GroundFootprint | null>(null);

  const spatialItems = useMemo(() => extractClipSpatialItems(flights), [flights]);
  const spatialBounds = useMemo(() => computeItemsBounds(spatialItems), [spatialItems]);
  // Above the cluster threshold every zoom level yields the same flat item list.
  const clusterZoom = zoom > ARCHIVE_CLUSTER_MAX_ZOOM ? 'flat' : zoom;
  const clusterResult = useMemo(
    () =>
      clusterArchiveClips(
        spatialItems,
        clusterZoom === 'flat' ? ARCHIVE_CLUSTER_MAX_ZOOM + 1 : clusterZoom,
      ),
    [clusterZoom, spatialItems],
  );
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

  useEffect(() => {
    if (libraryBounds !== undefined) {
      fullBoundsRef.current = libraryBounds;
      if (libraryBounds === null) {
        hasAutoFittedRef.current = false;
      }
      return;
    }
    if (spatialBounds && (!fullBoundsRef.current || pendingFitAllRef.current)) {
      fullBoundsRef.current = spatialBounds;
      setFullBounds(spatialBounds);
    }
  }, [libraryBounds, spatialBounds]);

  const itemByPath = useMemo(() => {
    const byPath = new Map<string, ArchiveMapClipItem>();
    for (const item of spatialItems) byPath.set(item.clip.path, item);
    return byPath;
  }, [spatialItems]);

  const selectStart = useCallback((item: ArchiveMapClipItem) => {
    const first = recordedStart(item);
    if (!first) return;
    setSharedStartId(null);
    onSelectClipRef.current(item.clip.path);
    onPointQueryRef.current?.({ lat: first.lat, lon: first.lon }, queryRadiusForZoom(mapRef.current?.getZoom() ?? 14));
  }, [onSelectClipRef, onPointQueryRef]);

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!mapReady || !L || !map) return;
    const pane = map.getPane('archive-start-markers') ?? map.createPane('archive-start-markers');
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
  }, [mapReady]);

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const group = startGroupRef.current;
    if (!mapReady || !L || !map || !group) return;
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
      const button = existing?.button ?? document.createElement('button');
      button.type = 'button';
      button.className = `archive-start-button${cluster ? ' is-cluster' : ''}`;
      button.title = cluster ? t('archiveWorkspace.recordingCount', { count: clipPaths.length })
        : t('archiveMap.recordingStart', { name: leafName(item.clip.path) });
      button.setAttribute('aria-label', button.title);
      if (cluster) button.textContent = String(clipPaths.length);
      button.dataset.offline = String(clipPaths.every((path) => itemByPath.get(path)?.clip.availability === 'offline'));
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
        const marker = L.marker(position, {
          pane: 'archive-start-markers', keyboard: false, bubblingMouseEvents: true,
          icon: L.divIcon({ className: 'archive-start-icon', html: button, iconSize: [28, 28], iconAnchor: [14, 14] }),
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
  }, [mapReady, startResult, itemByPath, selectStart, t]);

  useEffect(() => {
    for (const { button, clipPaths } of startButtonsRef.current) {
      const selected = selectedClipPath !== null && clipPaths.includes(selectedClipPath);
      button.setAttribute('data-selected', String(selected));
      button.setAttribute('data-hovered', String(hoveredClipPath !== null && clipPaths.includes(hoveredClipPath)));
      button.setAttribute('aria-pressed', String(selected));
    }
  }, [selectedClipPath, hoveredClipPath, startResult, itemByPath, mapReady, t]);

  const spatialItemsRef = useRef(spatialItems);
  useEffect(() => {
    spatialItemsRef.current = spatialItems;
  }, [spatialItems]);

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

  const emitBounds = useCallback((map: Leaflet.Map) => {
    if (typeof map.getBounds !== 'function') return;
    onBoundsChangeRef.current?.(boundsToBbox(map.getBounds()));
  }, [onBoundsChangeRef]);

  const emitMapView = useCallback((map: Leaflet.Map) => {
    if (typeof map.getCenter !== 'function') return;
    const center = map.getCenter();
    onMapViewChangeRef.current?.({
      center: { lat: clampLat(center.lat), lon: wrapLon(center.lng) },
      zoom: map.getZoom(),
    });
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

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    const clipLayers = clipLayersRef.current;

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

      const initialBounds = computeItemsBounds(spatialItemsRef.current);
      if (initialBounds) {
        fullBoundsRef.current = initialBounds;
        setFullBounds(initialBounds);
      }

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
      map.on('click', (event: Leaflet.LeafletMouseEvent) => {
        if (!pointQueryActiveRef.current || !onPointQueryRef.current) return;
        const latlng = event?.latlng;
        if (!latlng) return;
        onPointQueryRef.current(
          { lat: clampLat(latlng.lat), lon: wrapLon(latlng.lng) },
          queryRadiusForZoom(map.getZoom()),
        );
      });
      setMapReady(true);
    })();

    return () => {
      cancelled = true;
      resizeObserver.disconnect();
      if (viewportTimerRef.current) {
        clearTimeout(viewportTimerRef.current);
        viewportTimerRef.current = null;
        if (mapRef.current) emitDetailViewport(mapRef.current);
      }
      queryMarkerRef.current?.remove();
      queryMarkerRef.current = null;
      clipLayers.clear();
      clusterLayersRef.current = [];
      mapRef.current?.remove();
      mapRef.current = null;
      leafletRef.current = null;
      rendererRef.current = null;
      tileLayerRef.current = null;
      vectorGroupRef.current = null;
    };
  }, [
    emitBounds,
    emitDetailViewport,
    emitMapView,
    fitMapTo,
    initialMapViewRef,
    onPointQueryRef,
    pointQueryActiveRef,
    runProgrammaticMove,
    scheduleViewportUpdate,
  ]);

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const colors = colorsRef.current;
    if (!mapReady || !L || !map || !colors || !hoveredFlightId) return;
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
  }, [hoveredFlightId, mapReady, spatialItems]);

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
    tileLayerRef.current = layer;

    return () => {
      layer.off?.('loading', handleLoading);
      layer.off?.('load', handleLoad);
      layer.remove();
      tileLayerRef.current = null;
      setTilesLoading(false);
    };
  }, [mapReady, style]);

  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const fitTarget = libraryBounds !== undefined ? libraryBounds : spatialBounds;
    if (!mapReady || !L || !map || !fitTarget) return;

    if (!hasAutoFittedRef.current || pendingFitAllRef.current) {
      hasAutoFittedRef.current = true;
      pendingFitAllRef.current = false;
      fitMapTo(map, L, fitTarget);
    }
  }, [fitMapTo, libraryBounds, mapReady, spatialBounds]);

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
          ...styleOptions,
          fillColor: styleOptions.color,
          fillOpacity: styleOptions.opacity,
        });
        created.push(dot);
      } else {
        for (const segment of segments) {
          const layer =
            segment.length === 1
              ? L.circleMarker([segment[0].lat, segment[0].lon], {
                  renderer,
                  radius: 5,
                  ...styleOptions,
                  fillColor: styleOptions.color,
                  fillOpacity: styleOptions.opacity,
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
            const point: LatLon = latlng
              ? { lat: clampLat(latlng.lat), lon: wrapLon(latlng.lng) }
              : { lat: item.lat, lon: item.lon };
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
  }, [clusterResult, mapReady, onPointQueryRef, onSelectClipRef]);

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
      const nextStyle = pathStyleFor(entry.item, selectedClipPath, hoveredClipPath, colors);
      for (const layer of entry.layers) {
        layer.setStyle?.({
          ...nextStyle,
          fillColor: nextStyle.color,
          fillOpacity: nextStyle.opacity,
        });
      }
    }
    for (const clipPath of [hoveredClipPath, selectedClipPath]) {
      if (clipPath === null) continue;
      for (const layer of clipLayersRef.current.get(clipPath)?.layers ?? []) layer.bringToFront?.();
    }
  }, [selectedClipPath, hoveredClipPath]);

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
  }, [mapReady, pointQueryCoord]);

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
      unwrapLonNear(lon, pointQueryCoord.lon),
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
  }, [mapReady, pointQueryCoord, previewFootprint, sharedStartId]);

  const handleZoomIn = useCallback(() => {
    mapRef.current?.zoomIn();
  }, []);

  const handleZoomOut = useCallback(() => {
    mapRef.current?.zoomOut();
  }, []);

  const handleFitAll = useCallback(() => {
    if (viewportTimerRef.current) {
      clearTimeout(viewportTimerRef.current);
      viewportTimerRef.current = null;
    }
    pendingFitAllRef.current = true;

    const L = leafletRef.current;
    const map = mapRef.current;
    const target = libraryBounds !== undefined ? libraryBounds : (fullBoundsRef.current ?? spatialBounds);
    if (L && map && target) {
      pendingFitAllRef.current = false;
      fitMapTo(map, L, target);
    } else if (lastDetailActiveRef.current) {
      lastDetailActiveRef.current = false;
      onDetailViewportChangeRef.current?.(null);
    }
  }, [fitMapTo, libraryBounds, onDetailViewportChangeRef, spatialBounds]);

  const activeClipItem =
    (hoveredClipPath ? itemByPath.get(hoveredClipPath) : undefined) ??
    (selectedClipPath ? itemByPath.get(selectedClipPath) : undefined) ??
    null;
  const activeFlight =
    activeClipItem && (onExportFlightTrack || onExportMapVideo)
      ? (exportFlights ?? flights).find(({ flightId }) => flightId === activeClipItem.flightId)
      : undefined;

  const canFitAll = libraryBounds !== undefined ? Boolean(libraryBounds) : Boolean(fullBounds ?? spatialBounds);
  const sharedStart = startResult.clusters.find((cluster) => cluster.id === sharedStartId);
  const hoveredStart = startResult.clusters.find((cluster) => cluster.id === hoveredCluster?.id);

  const togglePointQuery = () => {
    if (!onTogglePointQuery) return;
    const starting = !pointQueryActive;
    onTogglePointQuery();
    if (!starting) return;
    // A new search replaces what the map already shows, so nothing hides the reticle or swallows Escape.
    setSharedStartId(null);
    if (pointQueryCoord) onClearPointQuery?.();
    hostRef.current?.focus({ preventScroll: true });
  };

  // Results restored after Review open with focus on the page body; keep it on the map so Escape still ends the search,
  // but never pull focus away from a control the user moved to.
  const closePointResults = () => {
    const active = document.activeElement;
    const focusInResults = !active || active === document.body || Boolean(active.closest('.archive-point-popover'));
    onClearPointQuery?.();
    if (pointQueryActive && focusInResults) hostRef.current?.focus({ preventScroll: true });
  };

  const cancelPointQuery = () => {
    onTogglePointQuery?.();
    pointToggleRef.current?.focus();
  };

  // Keyboard users aim with the map center: arrow keys pan under a fixed reticle.
  const queryMapCenter = () => {
    const map = mapRef.current;
    if (!map || !onPointQuery) return;
    const center = map.getCenter();
    onPointQuery(
      { lat: clampLat(center.lat), lon: wrapLon(center.lng) },
      queryRadiusForZoom(map.getZoom()),
    );
  };

  const handleCanvasKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!pointQueryActive || event.target !== event.currentTarget) return;
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    queryMapCenter();
  };

  const handleContainerKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (!pointQueryActive || pointQueryCoord || sharedStart) return;
    event.preventDefault();
    cancelPointQuery();
  };

  return (
    <div className={`archive-map-container${pointQueryActive ? ' is-searching' : ''}`} role="region"
      aria-label={t('archiveMap.regionLabel')} onKeyDown={handleContainerKeyDown}>
      <div
        ref={hostRef}
        className={`archive-map-canvas${pointQueryActive ? ' is-point-query' : ''}`}
        data-testid="archive-map-canvas"
        tabIndex={0}
        aria-describedby={pointQueryActive ? pointPromptId : undefined}
        onKeyDown={handleCanvasKeyDown}
        onFocus={(event) => {
          if (event.target === event.currentTarget) setKeyboardPointing(event.currentTarget.matches(':focus-visible'));
        }}
        onBlur={(event) => {
          if (event.target === event.currentTarget) setKeyboardPointing(false);
        }}
      />
      {pointQueryActive && keyboardPointing && !pointQueryCoord ? (
        <span className="archive-map-reticle" aria-hidden="true" />
      ) : null}

      {sharedStart ? (
        <section className="archive-point-popover archive-start-chooser" aria-label={t('archiveMap.sharedStart')}
          onKeyDown={(event) => { if (event.key === 'Escape') setSharedStartId(null); }}>
          <header>
            <strong>{t('archiveMap.sharedStart')}</strong>
            <button type="button" onClick={() => setSharedStartId(null)}>{t('archivePointPopover.close')}</button>
          </header>
          {sharedStart.clipPaths.map((path) => {
            const item = itemByPath.get(path);
            return item ? <button key={path} type="button" aria-pressed={selectedClipPath === path}
              onClick={() => selectStart(item)}>{leafName(path)}</button> : null;
          })}
        </section>
      ) : null}

      <div className="archive-map-toolbar">
        {onStyleChange ? (
          <ArchiveMapStyleMenu style={style} onStyleChange={onStyleChange} />
        ) : null}

          {onTogglePointQuery ? (
            <button
              type="button"
              ref={pointToggleRef}
              className="archive-map-btn archive-map-point-toggle"
              aria-pressed={Boolean(pointQueryActive)}
              title={t('archiveMap.whatFilmedHereHint')}
              onClick={togglePointQuery}
            >
              <Crosshair aria-hidden="true" />
              <span>{t('archiveMap.whatFilmedHere')}</span>
            </button>
          ) : null}
        {pointQueryActive && onTogglePointQuery ? (
          <div className="archive-map-point-prompt">
            <span role="status" id={pointPromptId}>
              {keyboardPointing ? t('archiveMap.selectPointKeyboard') : t('archiveMap.selectPoint')}
            </span>
            <button type="button" className="archive-map-btn" onClick={cancelPointQuery}>{t('native.cancel')}</button>
          </div>
        ) : null}
      </div>
      <div className="archive-map-bottom">
        <div className="archive-map-nav" role="group" aria-label={t('archiveMap.controls')}>
          <button
            type="button"
            className="archive-map-icon-btn"
            aria-label={t('zoomStepper.zoomIn')}
            title={t('zoomStepper.zoomIn')}
            onClick={handleZoomIn}
          >
            <Plus aria-hidden="true" />
          </button>
          <button
            type="button"
            className="archive-map-icon-btn"
            aria-label={t('zoomStepper.zoomOut')}
            title={t('zoomStepper.zoomOut')}
            onClick={handleZoomOut}
          >
            <Minus aria-hidden="true" />
          </button>
          <button
            type="button"
            className="archive-map-icon-btn"
            aria-label={t('archiveMap.fitAll')}
            title={t('archiveMap.fitAll')}
            disabled={!canFitAll}
            onClick={handleFitAll}
          >
            <LocateFixed aria-hidden="true" />
          </button>
        </div>
        {!pointQueryCoord && hoveredCluster ? (
          <div className="archive-map-readout" role="status" aria-live="polite">
            <span className="archive-map-readout-title">
              {t('archiveWorkspace.recordingCount', { count: hoveredCluster.count })}
            </span>
            <span className="hint">{hoveredStart && !startClusterCanExpand(hoveredStart, zoom)
              ? t('archiveMap.chooseRecordingHint') : t('archiveMap.clusterZoomHint')}</span>
          </div>
        ) : !pointQueryCoord && activeClipItem ? (
          <div className="archive-map-readout" role="status" aria-live="polite">
            <div className="archive-map-readout-info">
              <span className="archive-map-readout-title">
                {leafName(activeClipItem.clip.path)}
              </span>
              <span className="archive-map-readout-meta readout">
                {t('archiveWorkspace.flightHeading', { index: activeClipItem.flightIndex + 1 })}
                {' · '}
                {formatArchiveDistance(activeClipItem.clip.telemetry?.trackDistanceM, t)}
                {' · '}
                {activeClipItem.clip.video?.durationSec !== null &&
                activeClipItem.clip.video?.durationSec !== undefined
                  ? formatTime(activeClipItem.clip.video.durationSec)
                  : '--'}
              </span>
              {activeClipItem.clip.availability === 'offline' ? (
                <span className="archive-badge archive-badge-offline">
                  {t('archiveWorkspace.offlineBadge')}
                </span>
              ) : null}
            </div>
            {selectedClipPath === activeClipItem.clip.path &&
            (activeFlight ||
              (onOpenClip && activeClipItem.clip.availability !== 'offline')) ? (
              <div className="archive-map-readout-actions">
                {activeFlight ? (
                  <ArchiveExportMenu
                    flight={activeFlight}
                    onExportFlightTrack={onExportFlightTrack}
                    onExportMapVideo={onExportMapVideo}
                  />
                ) : null}
                {onOpenClip && activeClipItem.clip.availability !== 'offline' ? (
                  <button
                    type="button"
                    className="archive-map-open-btn"
                    onClick={() => onOpenClip(activeClipItem.clip.path)}
                  >
                    {t('archiveMap.openSelected')}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : !pointQueryCoord && flights.length > 0 && spatialItems.length === 0 ? (
          <div className="archive-map-readout" role="status">
            <span className="hint">{t('archiveMap.noGpsInView')}</span>
          </div>
        ) : null}
      </div>

      {!mapReady || tilesLoading ? <BusyStatus>{t('mapCard.preparingMap')}</BusyStatus> : null}

      {pointQueryCoord && !sharedStart ? (
        <ArchivePointPopover
          coord={pointQueryCoord}
          hits={pointHits}
          loading={pointQueryLoading}
          onOpenClip={onOpenClip}
          onPreviewFootprint={setPreviewFootprint}
          onClose={closePointResults}
        />
      ) : null}
    </div>
  );
}
