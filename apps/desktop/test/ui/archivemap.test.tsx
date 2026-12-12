// @vitest-environment jsdom
import { useMemo } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type * as Leaflet from 'leaflet';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { project, unproject } from 'drone-path-core/geo';

import type { ArchiveFlightDto, ArchiveNearHit } from '../../shared/ipc.js';
import { ArchiveMap } from '../../ui/components/ArchiveMap.js';
import type { ArchiveMapProps } from '../../ui/components/ArchiveMap.js';
import { computeItemsBounds, extractClipSpatialItems } from '../../ui/lib/archivecluster.js';
import { installResizeObserverStub } from './harness.js';
import { mountDesktopStyles } from './stylesheet.js';

const leafletMock = vi.hoisted(() => {
  type Handler = (ev?: unknown) => void;
  type FakeGroup = { layers: Set<FakeLayer> };
  interface FakeLayer {
    options: Record<string, unknown>;
    handlers: Map<string, Handler[]>;
    styleHistory: Record<string, unknown>[];
    tooltip?: string;
    on: (ev: string, fn: Handler) => FakeLayer;
    trigger: (ev: string, evData?: unknown) => void;
    addTo: (group: FakeGroup) => FakeLayer;
    remove: () => void;
    setStyle: (opts: Record<string, unknown>) => void;
    bringToFront: () => void;
    bringToBack: () => void;
    bindTooltip: (text: string, opts?: unknown) => FakeLayer;
    setLatLng: (point: [number, number]) => void;
  }

  function makeLayer(kind: 'polyline' | 'polygon' | 'circleMarker' | 'marker', options: Record<string, unknown>, points?: [number, number][]): FakeLayer {
    const handlers = new Map<string, Handler[]>();
    const layer: FakeLayer = {
      options: points ? { ...options, _points: points } : options,
      handlers,
      styleHistory: [options],
      on(ev, fn) {
        const list = handlers.get(ev) ?? [];
        list.push(fn);
        handlers.set(ev, list);
        return layer;
      },
      trigger(ev, evData) {
        for (const fn of handlers.get(ev) ?? []) fn(evData);
      },
      addTo(group) {
        group.layers?.add(layer);
        return layer;
      },
      remove: vi.fn(),
      setLatLng: vi.fn(),
      setStyle(opts) {
        layer.options = { ...layer.options, ...opts };
        layer.styleHistory.push(opts);
      },
      bringToFront: vi.fn(),
      bringToBack: vi.fn(),
      bindTooltip(text) {
        layer.tooltip = text;
        return layer;
      },
    };
    if (kind === 'polyline') polylines.push(layer);
    else if (kind === 'polygon') polygons.push(layer);
    else if (kind === 'circleMarker') circleMarkers.push(layer);
    return layer;
  }

  let zoomLevel = 13;
  let currentCenter = { lat: 46.6, lng: 14.2 };
  let currentBounds = {
    getSouthWest: () => ({ lat: 46.5, lng: 14.1 }),
    getNorthEast: () => ({ lat: 46.7, lng: 14.3 }),
  };
  interface FakeTileLayer {
    url: string;
    options: Record<string, unknown>;
    handlers: Map<string, Handler[]>;
    on: (ev: string, fn: Handler) => FakeTileLayer;
    off: (ev: string, fn: Handler) => FakeTileLayer;
    trigger: (ev: string, evData?: unknown) => void;
    addTo: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
  }
  const mapHandlers = new Map<string, Handler[]>();
  const tileLayers: FakeTileLayer[] = [];
  const polylines: FakeLayer[] = [];
  const polygons: FakeLayer[] = [];
  const circleMarkers: FakeLayer[] = [];
  const startMarkers: { point: [number, number]; options: Record<string, unknown> }[] = [];
  const canvasInstances: Record<string, unknown>[] = [];
  const mapCalls: Record<string, unknown>[] = [];
  const panes = new Map<string, HTMLElement>();
  // Like Leaflet, every view change ends with a moveend, preceded by zoomend when the zoom changed.
  function fireMap(ev: string, evData?: unknown) {
    for (const fn of [...(mapHandlers.get(ev) ?? [])]) fn(evData);
  }

  const fakeMap = {
    fitBounds: vi.fn((bounds: { _southWest: { lat: number; lng: number }; _northEast: { lat: number; lng: number } }) => {
      currentBounds = {
        getSouthWest: () => bounds._southWest,
        getNorthEast: () => bounds._northEast,
      };
      currentCenter = {
        lat: (bounds._southWest.lat + bounds._northEast.lat) / 2,
        lng: (bounds._southWest.lng + bounds._northEast.lng) / 2,
      };
      fireMap('moveend');
    }),
    setView: vi.fn((center: [number, number], z: number) => {
      const zoomChanged = z !== zoomLevel;
      currentCenter = { lat: center[0], lng: center[1] };
      zoomLevel = z;
      if (zoomChanged) fireMap('zoomend');
      fireMap('moveend');
    }),
    getCenter: vi.fn(() => currentCenter),
    getZoom: vi.fn(() => zoomLevel),
    panInside: vi.fn(),
    getBounds: vi.fn(() => currentBounds),
    getPane: vi.fn((name: string) => panes.get(name)),
    createPane: vi.fn((name: string) => {
      const pane = document.createElement('div');
      panes.set(name, pane);
      return pane;
    }),
    getSize: vi.fn((): [number, number] => [100, 100]),
    latLngToContainerPoint: vi.fn(([lat, lon]: [number, number]) => {
      const scale = 1000 * 2 ** (zoomLevel - 13);
      return [50 + (lon - currentCenter.lng) * scale, 50 - (lat - currentCenter.lat) * scale] as const;
    }),
    zoomIn: vi.fn(() => {
      zoomLevel += 1;
      for (const fn of mapHandlers.get('zoomend') ?? []) fn();
    }),
    zoomOut: vi.fn(() => {
      zoomLevel -= 1;
      for (const fn of mapHandlers.get('zoomend') ?? []) fn();
    }),
    invalidateSize: vi.fn(),
    on: vi.fn((ev: string, fn: Handler) => {
      for (const type of ev.split(' ')) {
        const list = mapHandlers.get(type) ?? [];
        list.push(fn);
        mapHandlers.set(type, list);
      }
    }),
    off: vi.fn((ev: string, fn: Handler) => {
      for (const type of ev.split(' ')) {
        mapHandlers.set(type, (mapHandlers.get(type) ?? []).filter((handler) => handler !== fn));
      }
    }),
    once: vi.fn((ev: string, fn: Handler) => {
      const wrapper: Handler = (evData) => {
        fakeMap.off(ev, wrapper);
        fn(evData);
      };
      fakeMap.on(ev, wrapper);
    }),
    remove: vi.fn(),
  };

  const L = {
    map: vi.fn((_el: HTMLElement, opts: Record<string, unknown>) => {
      mapCalls.push(opts);
      return fakeMap;
    }),
    canvas: vi.fn((opts: Record<string, unknown>) => {
      const renderer = { _canvasOpts: opts, remove: vi.fn() };
      canvasInstances.push(renderer);
      return renderer;
    }),
    tileLayer: vi.fn((url: string, options: Record<string, unknown>) => {
      const handlers = new Map<string, Handler[]>();
      const tl: FakeTileLayer = {
        url,
        options,
        handlers,
        on(ev, fn) {
          const list = handlers.get(ev) ?? [];
          list.push(fn);
          handlers.set(ev, list);
          return tl;
        },
        off(ev, fn) {
          const list = handlers.get(ev);
          if (list) {
            handlers.set(
              ev,
              list.filter((entry) => entry !== fn),
            );
          }
          return tl;
        },
        trigger(ev, evData) {
          for (const fn of handlers.get(ev) ?? []) fn(evData);
        },
        addTo: vi.fn(() => tl),
        remove: vi.fn(),
      };
      tileLayers.push(tl);
      return tl;
    }),
    layerGroup: vi.fn(() => {
      const layers = new Set<FakeLayer>();
      const clearLayers = vi.fn(() => {
        for (const layer of layers) (layer.options.icon as { html?: HTMLElement } | undefined)?.html?.remove();
        for (const collection of [polylines, circleMarkers]) {
          collection.splice(0, collection.length, ...collection.filter((layer) => !layers.has(layer)));
        }
        layers.clear();
      });
      const removeLayer = vi.fn((layer: FakeLayer) => {
        layers.delete(layer);
        (layer.options.icon as { html?: HTMLElement } | undefined)?.html?.remove();
        for (const collection of [polylines, circleMarkers]) {
          const index = collection.indexOf(layer);
          if (index >= 0) collection.splice(index, 1);
        }
      });
      const group = {
        layers,
        addTo: vi.fn(() => group),
        clearLayers,
        removeLayer,
        remove: clearLayers,
      };
      return group;
    }),
    latLngBounds: vi.fn((sw: [number, number], ne: [number, number]) => ({
      _southWest: { lat: sw[0], lng: sw[1] },
      _northEast: { lat: ne[0], lng: ne[1] },
    })),
    polyline: vi.fn((_pts: [number, number][], opts: Record<string, unknown>) => makeLayer('polyline', opts)),
    polygon: vi.fn((pts: [number, number][], opts: Record<string, unknown>) => makeLayer('polygon', opts, pts)),
    circleMarker: vi.fn((_pt: [number, number], opts: Record<string, unknown>) =>
      makeLayer('circleMarker', opts),
    ),
    DomEvent: {
      stopPropagation: vi.fn(),
    },
    divIcon: vi.fn((options: Record<string, unknown>) => options),
    marker: vi.fn((point: [number, number], options: Record<string, unknown>) => {
      startMarkers.push({ point, options });
      const layer = makeLayer('marker', options);
      const addTo = layer.addTo;
      layer.addTo = (group) => {
        const html = (options.icon as { html?: HTMLElement } | undefined)?.html;
        if (html) panes.get(options.pane as string)?.append(html);
        return addTo(group);
      };
      return layer;
    }),
  };

  return {
    L,
    fakeMap,
    tileLayers,
    polylines,
    polygons,
    circleMarkers,
    startMarkers,
    canvasInstances,
    mapCalls,
    mapHandlers,
    setZoom(z: number) {
      zoomLevel = z;
    },
    setCenter(lat: number, lng: number) {
      currentCenter = { lat, lng };
    },
    triggerMap: fireMap,
    reset() {
      zoomLevel = 13;
      currentCenter = { lat: 46.6, lng: 14.2 };
      mapHandlers.clear();
      tileLayers.length = 0;
      polylines.length = 0;
      polygons.length = 0;
      circleMarkers.length = 0;
      startMarkers.length = 0;
      canvasInstances.length = 0;
      mapCalls.length = 0;
      for (const pane of panes.values()) pane.remove();
      panes.clear();
      vi.clearAllMocks();
    },
  };
});

vi.mock('leaflet', async (importOriginal) => {
  const actual = (await importOriginal<{ default: typeof Leaflet }>()).default;
  return {
    default: {
      ...leafletMock.L,
      bounds: actual.bounds,
      LineUtil: actual.LineUtil,
      map: (...args: Parameters<typeof leafletMock.L.map>) => ({
        ...leafletMock.L.map(...args),
        getBounds: () => {
          const bounds = leafletMock.fakeMap.getBounds();
          return actual.latLngBounds(bounds.getSouthWest(), bounds.getNorthEast());
        },
        latLngToContainerPoint: (point: [number, number]) =>
          actual.point(...leafletMock.fakeMap.latLngToContainerPoint(point)),
      }),
    },
  };
});

const FLIGHTS: ArchiveFlightDto[] = [
  {
    flightId: 'f1',
    clips: [
      {
        path: 'E:\\Flights\\DJI_0001.MP4',
        size: 1000,
        mtimeMs: 1000,
        status: 'ok',
        availability: 'online',
        video: {
          fps: { num: 30, den: 1, value: 30, str: '30' },
          frames: 150,
          width: 1920,
          height: 1080,
          durationSec: 5,
        },
        cameraCreationTime: '2026-01-01T10:00:00Z',
        telemetry: { source: 'srt', method: 'srt-cues', fixCount: 2, noLock: 0, trackDistanceM: 120 },
        bbox: { minLat: 46.6, maxLat: 46.605, minLon: 14.2, maxLon: 14.205 },
        track: [
          [
            { lat: 46.6, lon: 14.2, tSec: 0 },
            { lat: 46.605, lon: 14.205, tSec: 5 },
          ],
        ],
        error: null,
        splitFromKey: null,
      },
      {
        path: 'E:\\Flights\\DJI_0002.MP4',
        size: 1000,
        mtimeMs: 2000,
        status: 'ok',
        availability: 'offline',
        video: {
          fps: { num: 30, den: 1, value: 30, str: '30' },
          frames: 300,
          width: 1920,
          height: 1080,
          durationSec: 10,
        },
        cameraCreationTime: '2026-01-01T10:02:00Z',
        telemetry: { source: 'srt', method: 'srt-cues', fixCount: 2, noLock: 0, trackDistanceM: 250 },
        bbox: { minLat: 46.606, maxLat: 46.61, minLon: 14.206, maxLon: 14.21 },
        track: [
          [
            { lat: 46.606, lon: 14.206, tSec: 0 },
            { lat: 46.61, lon: 14.21, tSec: 10 },
          ],
        ],
        error: null,
        splitFromKey: null,
      },
    ],
  },
];

/** Renders the map with the library bounds the workspace derives from the same flights. */
function LibraryArchiveMap(props: ArchiveMapProps) {
  const libraryBounds = useMemo(
    () => computeItemsBounds(extractClipSpatialItems(props.flights)),
    [props.flights],
  );
  return <ArchiveMap libraryBounds={libraryBounds} {...props} />;
}

let resizeObservers: ReturnType<typeof installResizeObserverStub> = [];
let stylesheet: HTMLStyleElement;

beforeEach(() => {
  leafletMock.reset();
  resizeObservers = installResizeObserverStub();
  stylesheet = mountDesktopStyles();
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  stylesheet.remove();
});

describe('ArchiveMap', () => {
  it('draws a start dot above a cluster and highlights both clips after zooming', async () => {
    const onSelectClip = vi.fn();
    const view = { center: { lat: 46.6, lon: 14.2 }, zoom: 10 };
    const { rerender } = render(
      <LibraryArchiveMap flights={FLIGHTS} style="satellite" selectedClipPath={null}
        onSelectClip={onSelectClip} initialMapView={view} />,
    );
    await waitFor(() => expect(leafletMock.circleMarkers[0]?.tooltip).toBe('2'));
    rerender(
      <LibraryArchiveMap flights={FLIGHTS} style="satellite" selectedClipPath={null}
        onSelectClip={onSelectClip} initialMapView={view} hoveredFlightId="f1" />,
    );
    expect(leafletMock.L.circleMarker).toHaveBeenLastCalledWith([46.6, 14.2],
      expect.objectContaining({ interactive: false, fillColor: '#f0a967' }));
    expect(leafletMock.fakeMap.getPane('archive-flight-hover')?.style.zIndex).toBe('660');
    expect(leafletMock.circleMarkers).toHaveLength(2);

    act(() => {
      leafletMock.setZoom(15);
      leafletMock.triggerMap('moveend');
    });
    expect(leafletMock.circleMarkers).toHaveLength(0);
    expect(leafletMock.polylines.filter(({ options }) => options.interactive === false)).toHaveLength(2);
    expect(leafletMock.L.polyline).toHaveBeenCalledWith(
      [[[46.6, 14.2], [46.605, 14.205]], [[46.606, 14.206], [46.61, 14.21]]],
      expect.objectContaining({ interactive: false, color: '#f0a967' }),
    );

    rerender(
      <LibraryArchiveMap flights={FLIGHTS} style="satellite" selectedClipPath={null}
        onSelectClip={onSelectClip} initialMapView={view} />,
    );
    expect(leafletMock.polylines).toHaveLength(2);
    expect(leafletMock.polylines.every(({ options }) => options.interactive !== false)).toBe(true);
    expect(leafletMock.fakeMap.setView).toHaveBeenCalledTimes(1);
    expect(leafletMock.fakeMap.fitBounds).not.toHaveBeenCalled();
    expect(onSelectClip).not.toHaveBeenCalled();
  });

  it('highlights a track that crosses the viewport and clears after panning it fully out of view', async () => {
    const clip = { ...FLIGHTS[0].clips[0], bbox: null, track: [[
      { lat: 46.6, lon: 14, tSec: 0 },
      { lat: 46.6, lon: 14.4, tSec: 5 },
    ]] };
    const flights = [FLIGHTS[0], { flightId: 'crossing', clips: [clip] },
      { flightId: 'no-gps', clips: [{ ...clip, bbox: null, track: [], telemetry: null }] }];
    const props = {
      flights, style: 'satellite' as const, selectedClipPath: null, onSelectClip: vi.fn(),
      initialMapView: { center: { lat: 46.6, lon: 14.2 }, zoom: 15 },
    };
    const { rerender } = render(<LibraryArchiveMap {...props} hoveredFlightId="crossing" />);
    const hoverLayers = () => [...leafletMock.polylines, ...leafletMock.circleMarkers]
      .filter(({ options }) => options.interactive === false);
    await waitFor(() => expect(hoverLayers()).toHaveLength(2));
    act(() => {
      leafletMock.setCenter(47, 15);
      leafletMock.triggerMap('moveend');
    });
    expect(hoverLayers()).toHaveLength(0);
    rerender(<LibraryArchiveMap {...props} hoveredFlightId="no-gps" />);
    expect(hoverLayers()).toHaveLength(0);
    expect(leafletMock.fakeMap.setView).toHaveBeenCalledTimes(1);
    expect(leafletMock.fakeMap.fitBounds).not.toHaveBeenCalled();
  });

  it.each([
    { name: 'one fix', track: [[{ lat: 46.6, lon: 14.2, tSec: 0 }]] },
    { name: 'a short track', track: [[{ lat: 46.6, lon: 14.2, tSec: 0 }, { lat: 46.6001, lon: 14.2001, tSec: 1 }]] },
  ])('shows a dot for $name in a later clip when the flight starts offscreen', async ({ track }) => {
    const flights = [{
      flightId: 'f1',
      clips: [
        { ...FLIGHTS[0].clips[0], bbox: null, track: [[{ lat: 47, lon: 15, tSec: 0 }]] },
        { ...FLIGHTS[0].clips[1], bbox: null, track },
      ],
    }];
    render(<LibraryArchiveMap flights={flights} style="satellite" selectedClipPath={null}
      onSelectClip={vi.fn()} initialMapView={{ center: { lat: 46.6, lon: 14.2 }, zoom: 15 }}
      hoveredFlightId="f1" />);
    await waitFor(() => expect(leafletMock.L.circleMarker).toHaveBeenCalledWith(
      [46.6, 14.2], expect.objectContaining({ interactive: false, fillColor: '#f0a967' }),
    ));
  });

  it('initializes Canvas-rendered Leaflet map with tile proxy and style switching', async () => {
    const onStyleChange = vi.fn();
    const { rerender } = render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
        onStyleChange={onStyleChange}
      />,
    );

    await waitFor(() => expect(leafletMock.L.map).toHaveBeenCalledTimes(1));
    expect(leafletMock.mapCalls[0]).toMatchObject({ preferCanvas: true });
    expect(leafletMock.L.canvas).toHaveBeenCalledWith({ padding: 0.5 });
    await waitFor(() => {
      expect(leafletMock.tileLayers[0]?.url).toBe('app://bundle/tiles/satellite/{z}/{x}/{y}.png');
      expect(leafletMock.fakeMap.fitBounds).toHaveBeenCalledTimes(1);
      expect(leafletMock.polylines).toHaveLength(2);
    });
    expect(leafletMock.polylines[0].options.renderer).toBe(leafletMock.canvasInstances[0]);

    const styleButton = screen.getByRole('button', { name: 'Map style' });
    expect(styleButton.getAttribute('title')).toBe('Map style');
    fireEvent.click(styleButton);
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Topographic' }));
    expect(onStyleChange).toHaveBeenCalledWith('topo');

    const fitAll = screen.getByRole('button', { name: 'Fit all' });
    expect(fitAll.getAttribute('title')).toBe('Fit all');
    expect(fitAll.textContent).toBe('');

    rerender(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="topo"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
        onStyleChange={onStyleChange}
      />,
    );
    expect(leafletMock.tileLayers.at(-1)?.url).toBe('app://bundle/tiles/topo/{z}/{x}/{y}.png');
  });

  it('keeps accessible halo bubbles at recorded starts after clusters expand', async () => {
    const onSelectClip = vi.fn();
    const onPointQuery = vi.fn();
    const { rerender } = render(
      <LibraryArchiveMap flights={FLIGHTS} style="satellite" selectedClipPath={null}
        onSelectClip={onSelectClip} onPointQuery={onPointQuery}
        initialMapView={{ center: { lat: 46.6, lon: 14.2 }, zoom: 11 }} />,
    );
    await waitFor(() => expect(leafletMock.circleMarkers[0]?.tooltip).toBe('2'));
    expect(leafletMock.startMarkers).toHaveLength(0);
    act(() => {
      leafletMock.setZoom(15);
      leafletMock.triggerMap('zoomend');
    });
    await waitFor(() => expect(leafletMock.startMarkers).toHaveLength(2));
    expect(leafletMock.startMarkers.map(({ point }) => point)).toEqual([[46.6, 14.2], [46.606, 14.206]]);
    const button = (leafletMock.startMarkers[0].options.icon as { html: HTMLButtonElement }).html;
    expect(button.getAttribute('aria-label')).toBe('Recording start: DJI_0001.MP4');
    fireEvent.focus(button);
    expect(screen.getByRole('status').textContent).toContain('DJI_0001.MP4');
    expect(leafletMock.fakeMap.panInside).toHaveBeenCalledWith([46.6, 14.2], { padding: [28, 28] });
    fireEvent.mouseDown(button);
    act(() => leafletMock.triggerMap('dragstart'));
    fireEvent.click(button, { detail: 1 });
    expect(onSelectClip).not.toHaveBeenCalled();
    expect(onPointQuery).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(onSelectClip).toHaveBeenCalledWith(FLIGHTS[0].clips[0].path);
    expect(onPointQuery).toHaveBeenCalledWith({ lat: 46.6, lon: 14.2 }, 50);
    rerender(
      <LibraryArchiveMap flights={FLIGHTS} style="satellite" selectedClipPath={FLIGHTS[0].clips[0].path}
        onSelectClip={onSelectClip} onPointQuery={onPointQuery} />,
    );
    expect(button.getAttribute('aria-pressed')).toBe('true');
    expect(button.dataset.selected).toBe('true');
    const offlineButton = (leafletMock.startMarkers[1].options.icon as { html: HTMLButtonElement }).html;
    expect(offlineButton.dataset.offline).toBe('true');
  });

  it.each(['keyboard', 'mouse', 'wheel'])('hands off start bubble focus only after keyboard expansion: %s', async (input) => {
    const clip = FLIGHTS[0].clips[0];
    const origin = project(14.2, 46.6, 15);
    const nearby = unproject(origin.x + 15, origin.y, 15);
    const onSelectClip = vi.fn();
    render(<LibraryArchiveMap flights={[{ flightId: 'nearby', clips: [
      clip, { ...clip, path: 'nearby.mp4', track: [[{ ...nearby, tSec: 0 }]] },
    ] }]} style="satellite" selectedClipPath={null} onSelectClip={onSelectClip}
      initialMapView={{ center: { lat: 46.6, lon: 14.2 }, zoom: 15 }} />);
    await waitFor(() => expect(leafletMock.startMarkers).toHaveLength(1));
    document.body.append(leafletMock.fakeMap.getPane('archive-start-markers')!);
    const bubble = screen.getByRole('button', { name: '2 recordings' });
    act(() => bubble.focus());
    leafletMock.fakeMap.panInside.mockClear();
    if (input === 'wheel') {
      act(() => leafletMock.fakeMap.setView([46.6, 14.2], 16));
    } else {
      leafletMock.fakeMap.fitBounds.mockImplementationOnce(() => {
        leafletMock.fakeMap.setView([46.6, 14.2], 16);
      });
      fireEvent.click(bubble, { detail: input === 'keyboard' ? 0 : 1 });
    }
    const starts = await screen.findAllByRole('button', { name: /Recording start:/ });
    expect(starts).toHaveLength(2);
    expect(bubble.isConnected).toBe(false);
    expect(leafletMock.fakeMap.panInside).not.toHaveBeenCalled();
    if (input === 'keyboard') {
      expect(starts).toContain(document.activeElement);
      fireEvent.click(document.activeElement!, { detail: 0 });
      expect(onSelectClip).toHaveBeenCalledOnce();
    } else {
      expect(document.activeElement).toBe(document.body);
    }
  });

  it('hands off keyboard focus when a start group splits into smaller groups', async () => {
    const origin = project(14.2, 46.6, 15);
    const clips = [0, 5, 22, 24, 26].map((dx, index) => ({
      ...FLIGHTS[0].clips[0],
      path: `${index}.mp4`,
      track: [[{ ...unproject(origin.x + dx, origin.y, 15), tSec: 0 }]],
    }));
    render(<LibraryArchiveMap flights={[{ flightId: 'nearby', clips }]} style="satellite"
      selectedClipPath={null} onSelectClip={vi.fn()}
      initialMapView={{ center: { lat: 46.6, lon: 14.2 }, zoom: 15 }} />);
    await waitFor(() => expect(leafletMock.startMarkers).toHaveLength(1));
    document.body.append(leafletMock.fakeMap.getPane('archive-start-markers')!);
    const bubble = screen.getByRole('button', { name: '5 recordings' });
    act(() => bubble.focus());
    leafletMock.fakeMap.panInside.mockClear();
    leafletMock.fakeMap.fitBounds.mockImplementationOnce(() => {
      leafletMock.fakeMap.setView([46.6, 14.2], 16);
    });

    fireEvent.click(bubble, { detail: 0 });

    const groups = await screen.findAllByRole('button', { name: /^[23] recordings$/ });
    expect(groups).toHaveLength(2);
    expect(screen.queryByRole('button', { name: /Recording start:/ })).toBeNull();
    expect(bubble.isConnected).toBe(false);
    expect(groups).toContain(document.activeElement);
    expect(leafletMock.fakeMap.panInside).not.toHaveBeenCalled();
  });

  it('retains a focused start button when panning loads more detailed tracks', async () => {
    const onSelectClip = vi.fn();
    const { rerender } = render(<LibraryArchiveMap flights={FLIGHTS} style="satellite" selectedClipPath={null}
      onSelectClip={onSelectClip} initialMapView={{ center: { lat: 46.6, lon: 14.2 }, zoom: 15 }} />);
    await waitFor(() => expect(leafletMock.startMarkers).toHaveLength(2));
    const button = (leafletMock.startMarkers[0].options.icon as { html: HTMLButtonElement }).html;
    fireEvent.focus(button);
    const detailed = FLIGHTS.map((flight) => ({ ...flight, clips: flight.clips.map((clip) => ({
      ...clip, track: clip.track?.map((segment) => [...segment, { lat: 46.61, lon: 14.215, tSec: 12 }]),
    })) }));
    rerender(<LibraryArchiveMap flights={detailed} style="satellite" selectedClipPath={null} onSelectClip={onSelectClip} />);
    await waitFor(() => expect(leafletMock.polylines).toHaveLength(2));
    expect(leafletMock.startMarkers).toHaveLength(2);
    expect((leafletMock.startMarkers[0].options.icon as { html: HTMLButtonElement }).html).toBe(button);
    fireEvent.click(button, { detail: 0 });
    expect(onSelectClip).toHaveBeenCalledWith(FLIGHTS[0].clips[0].path);
  });

  it('keeps keyboard focus on a recording start when the track set reloads', async () => {
    const onSelectClip = vi.fn();
    const { rerender } = render(
      <LibraryArchiveMap flights={FLIGHTS} style="satellite" selectedClipPath={null} onSelectClip={onSelectClip}
        initialMapView={{ center: { lat: 46.6, lon: 14.2 }, zoom: 15 }} />,
    );
    await waitFor(() => expect(leafletMock.startMarkers).toHaveLength(2));
    document.body.append(leafletMock.fakeMap.getPane('archive-start-markers')!);
    const button = (leafletMock.startMarkers[0].options.icon as { html: HTMLButtonElement }).html;
    act(() => button.focus());
    expect(leafletMock.fakeMap.panInside).toHaveBeenCalledTimes(1);
    rerender(
      <LibraryArchiveMap flights={FLIGHTS.map((flight) => ({ ...flight }))} style="satellite" selectedClipPath={null}
        onSelectClip={onSelectClip} />,
    );
    await waitFor(() => expect(leafletMock.startMarkers).toHaveLength(2));
    expect(button.isConnected).toBe(true);
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(onSelectClip).toHaveBeenCalledWith(FLIGHTS[0].clips[0].path);
  });

  it('does not pan back to a focused start after a wheel-zoom view update', async () => {
    render(<LibraryArchiveMap flights={FLIGHTS} style="satellite" selectedClipPath={null} onSelectClip={vi.fn()}
      initialMapView={{ center: { lat: 46.6, lon: 14.2 }, zoom: 15 }} />);
    await waitFor(() => expect(leafletMock.startMarkers).toHaveLength(2));
    document.body.append(leafletMock.fakeMap.getPane('archive-start-markers')!);
    const button = (leafletMock.startMarkers[0].options.icon as { html: HTMLButtonElement }).html;
    act(() => button.focus());
    expect(leafletMock.fakeMap.panInside).toHaveBeenCalledTimes(1);
    act(() => leafletMock.fakeMap.setView([46.7, 14.3], 16));
    expect(leafletMock.fakeMap.latLngToContainerPoint([46.6, 14.2])[0]).toBeLessThan(0);
    expect(leafletMock.fakeMap.panInside).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(button);
  });

  it('uses the first valid recorded fix and never invents a start from a bounding box', async () => {
    const clip = FLIGHTS[0].clips[0];
    render(<LibraryArchiveMap flights={[{ flightId: 'sparse', clips: [
      { ...clip, track: [[], [{ lat: NaN, lon: 14, tSec: 0 }, { lat: 46.6, lon: 14.2, tSec: 1 }]] },
      { ...clip, path: 'bbox-only.mp4', track: [] },
      { ...clip, path: 'no-gps.mp4', track: [], bbox: null },
    ] }]} style="satellite" selectedClipPath={null} onSelectClip={vi.fn()}
      initialMapView={{ center: { lat: 46.6, lon: 14.2 }, zoom: 15 }} />);
    await waitFor(() => expect(leafletMock.startMarkers).toHaveLength(1));
    expect(leafletMock.startMarkers[0].point).toEqual([46.6, 14.2]);
  });

  it.each([false, true])('keeps coincident starts reachable with point results open: %s', async (pointResultsOpen) => {
    const clip = FLIGHTS[0].clips[0];
    const onSelectClip = vi.fn();
    render(<LibraryArchiveMap flights={[{ flightId: 'shared', clips: [clip, { ...clip, path: 'second.mp4' }] }]}
      style="satellite" selectedClipPath={null} onSelectClip={onSelectClip}
      pointQueryCoord={pointResultsOpen ? { lat: 46.6, lon: 14.2 } : null}
      initialMapView={{ center: { lat: 46.6, lon: 14.2 }, zoom: 19 }} />);
    await waitFor(() => expect(leafletMock.startMarkers).toHaveLength(1));
    const button = (leafletMock.startMarkers[0].options.icon as { html: HTMLButtonElement }).html;
    expect(button.textContent).toBe('2');
    fireEvent.focus(button);
    if (pointResultsOpen) {
      expect(screen.getByRole('region', { name: 'Recordings at selected point' })).toBeTruthy();
    } else {
      expect(screen.getByRole('status').textContent).toContain('Click to choose a recording');
    }
    fireEvent.click(button);
    expect(screen.getByRole('region', { name: 'Recordings at this start' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Recordings at selected point' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'second.mp4' }));
    expect(onSelectClip).toHaveBeenCalledWith('second.mp4');
    expect(screen.queryByRole('region', { name: 'Recordings at this start' })).toBeNull();
    if (pointResultsOpen) expect(screen.getByRole('region', { name: 'Recordings at selected point' })).toBeTruthy();
  });

  it('does not overlap start-count bubbles when greedy cluster centers coincide', async () => {
    const origin = project(14.2, 46.6, 19);
    const clips = [0, 27.5, 27.5, 27.5, 27.5, 29, 18.5, 18.5].map((dx, index) => {
      const point = unproject(origin.x + dx, origin.y, 19);
      return { ...FLIGHTS[0].clips[0], path: `${index}.mp4`, track: [[{ ...point, tSec: 0 }]] };
    });
    render(<LibraryArchiveMap flights={[{ flightId: 'overlapping', clips }]} style="satellite"
      selectedClipPath={null} onSelectClip={vi.fn()}
      initialMapView={{ center: { lat: 46.6, lon: 14.2 }, zoom: 19 }} />);
    await waitFor(() => expect(leafletMock.startMarkers).toHaveLength(2));
    const pixels = leafletMock.startMarkers.map(({ point }) => project(point[1], point[0], 19));
    expect(Math.hypot(pixels[1].x - pixels[0].x, pixels[1].y - pixels[0].y)).toBeGreaterThan(28);
    expect(leafletMock.startMarkers.map(({ options }) => (options.icon as { html: HTMLButtonElement }).html.textContent)).toEqual(['5', '3']);
  });

  it('highlights hovered and selected tracks with readout and emits selection', async () => {
    const onSelectClip = vi.fn();
    const onOpenClip = vi.fn();
    const { rerender } = render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={onSelectClip}
        onOpenClip={onOpenClip}
      />,
    );

    await waitFor(() => expect(leafletMock.polylines).toHaveLength(2));

    act(() => {
      leafletMock.polylines[0].trigger('mouseover');
    });
    expect(screen.getByRole('status').textContent).toContain('DJI_0001.MP4');
    expect(screen.getByRole('status').textContent).toContain('120 m');

    act(() => {
      leafletMock.polylines[0].trigger('click');
    });
    expect(onSelectClip).toHaveBeenCalledWith('E:\\Flights\\DJI_0001.MP4');

    rerender(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={'E:\\Flights\\DJI_0001.MP4'}
        onSelectClip={onSelectClip}
        onOpenClip={onOpenClip}
      />,
    );
    expect(leafletMock.polylines[0].options.color).toBe('#e87f54');

    fireEvent.click(screen.getByRole('button', { name: 'Open in Review' }));
    expect(onOpenClip).toHaveBeenCalledWith('E:\\Flights\\DJI_0001.MP4');
  });

  it('restyles only the clips whose hover or selection state changed', async () => {
    const { rerender } = render(
      <LibraryArchiveMap flights={FLIGHTS} style="satellite" selectedClipPath={null} onSelectClip={vi.fn()} />,
    );
    await waitFor(() => expect(leafletMock.polylines).toHaveLength(2));
    const [first, second] = leafletMock.polylines;
    const secondStyles = second.styleHistory.length;

    act(() => {
      first.trigger('mouseover');
    });
    expect(first.options.color).toBe('#f0a967');
    act(() => {
      first.trigger('mouseout');
    });
    expect(first.options.color).toBe('rgba(232, 232, 232, 0.75)');
    expect(second.styleHistory).toHaveLength(secondStyles);

    rerender(
      <LibraryArchiveMap flights={FLIGHTS} style="satellite" selectedClipPath={'E:\\Flights\\DJI_0001.MP4'}
        onSelectClip={vi.fn()} />,
    );
    expect(first.options.color).toBe('#e87f54');
    expect(second.styleHistory).toHaveLength(secondStyles);

    act(() => {
      second.trigger('mouseover');
    });
    expect(second.options.color).toBe('#f0a967');
    expect(first.options.color).toBe('#e87f54');
  });

  it('draws every unselected flight in the neutral track tone and keeps the accent for selection', async () => {
    const second = {
      flightId: 'f2',
      clips: FLIGHTS[0].clips.map((clip) => ({ ...clip, path: clip.path.replace('DJI_', 'DJI_1') })),
    };
    render(
      <LibraryArchiveMap flights={[...FLIGHTS, second]} style="satellite"
        selectedClipPath={'E:\\Flights\\DJI_10001.MP4'} onSelectClip={vi.fn()} />,
    );
    await waitFor(() => expect(leafletMock.polylines).toHaveLength(4));
    expect(leafletMock.polylines.map(({ options }) => [options.color, options.dashArray])).toEqual([
      ['rgba(232, 232, 232, 0.75)', undefined],
      ['rgba(232, 232, 232, 0.68)', '6 4'],
      ['#e87f54', undefined],
      ['rgba(232, 232, 232, 0.68)', '6 4'],
    ]);
  });

  it('renders clusters at low zoom and zooms into cluster bounds when clicked', async () => {
    leafletMock.setZoom(8);
    render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
      />,
    );

    await waitFor(() => expect(leafletMock.circleMarkers).toHaveLength(1));
    expect(leafletMock.circleMarkers[0].tooltip).toBe('2');
    expect(leafletMock.polylines).toHaveLength(0);

    const beforeFits = leafletMock.fakeMap.fitBounds.mock.calls.length;
    act(() => {
      leafletMock.circleMarkers[0].trigger('click');
    });
    expect(leafletMock.fakeMap.fitBounds.mock.calls.length).toBe(beforeFits + 1);
  });

  it('keeps cluster markers beneath tracks in their drawing order', async () => {
    leafletMock.setZoom(8);
    const shift = (lat: number) => lat + 1;
    const distant: ArchiveFlightDto = {
      flightId: 'f2',
      clips: FLIGHTS[0].clips.map((clip) => ({
        ...clip,
        path: clip.path.replace('DJI_', 'DJI_9'),
        bbox: clip.bbox && { ...clip.bbox, minLat: shift(clip.bbox.minLat), maxLat: shift(clip.bbox.maxLat) },
        track: clip.track.map((segment) => segment.map((pt) => ({ ...pt, lat: shift(pt.lat) }))),
      })),
    };
    render(
      <LibraryArchiveMap flights={[...FLIGHTS, distant]} style="satellite" selectedClipPath={null}
        onSelectClip={vi.fn()} />,
    );

    await waitFor(() => expect(leafletMock.circleMarkers).toHaveLength(2));
    const [first, second] = leafletMock.circleMarkers.map(
      ({ bringToBack }) => vi.mocked(bringToBack).mock.invocationCallOrder[0],
    );
    expect(second).toBeLessThan(first);
  });

  it('exposes the point search toggle, prompt, and cancel control in keyboard order', async () => {
    const onToggle = vi.fn();
    render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
        onStyleChange={vi.fn()}
        pointQueryActive
        onTogglePointQuery={onToggle}
      />,
    );

    const canvas = await screen.findByTestId('archive-map-canvas');
    const toggle = screen.getByRole('button', { name: 'What filmed here?' });
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    expect(canvas.classList.contains('is-point-query')).toBe(true);
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('Select a point on the map')).toBeTruthy();
    const toolbar = toggle.parentElement!;
    expect([...toolbar.querySelectorAll('button')]).toEqual([
      screen.getByRole('button', { name: 'Map style' }),
      toggle,
      cancel,
    ]);
    fireEvent.click(cancel);
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(toggle);
  });

  describe('point search from the keyboard', () => {
    function renderPointSearch(props: Partial<Parameters<typeof ArchiveMap>[0]> = {}) {
      const onPointQuery = vi.fn();
      const onTogglePointQuery = vi.fn();
      const element = (overrides: Partial<Parameters<typeof ArchiveMap>[0]>) => (
        <LibraryArchiveMap
          flights={FLIGHTS}
          style="satellite"
          selectedClipPath={null}
          onSelectClip={vi.fn()}
          onTogglePointQuery={onTogglePointQuery}
          onPointQuery={onPointQuery}
          {...props}
          {...overrides}
        />
      );
      const view = render(element({}));
      return { ...view, onPointQuery, onTogglePointQuery, rerenderWith: (overrides: Partial<Parameters<typeof ArchiveMap>[0]>) => view.rerender(element(overrides)) };
    }

    it('moves focus to the map when the search starts', async () => {
      const { rerenderWith } = renderPointSearch({ pointQueryActive: false });
      const canvas = await screen.findByTestId('archive-map-canvas');
      await waitFor(() => expect(leafletMock.L.map).toHaveBeenCalledTimes(1));

      fireEvent.click(screen.getByRole('button', { name: 'What filmed here?' }));
      rerenderWith({ pointQueryActive: true });

      expect(document.activeElement).toBe(canvas);
      expect(canvas.getAttribute('aria-describedby')).toBe(screen.getByRole('status').id);
    });

    it('shows the keyboard instructions and center reticle only while the map has keyboard focus', async () => {
      renderPointSearch({ pointQueryActive: true });
      const canvas = await screen.findByTestId('archive-map-canvas');
      const reticle = () => document.querySelector('.archive-map-reticle');
      expect(screen.getByRole('status').textContent).toBe('Select a point on the map');
      expect(reticle()).toBeNull();

      act(() => canvas.focus());
      expect(screen.getByRole('status').textContent).toBe('Aim with the arrow keys, then press Enter');
      expect(reticle()).not.toBeNull();

      act(() => canvas.blur());
      expect(screen.getByRole('status').textContent).toBe('Select a point on the map');
      expect(reticle()).toBeNull();
    });

    it.for(['Enter', ' '])('searches at the map center when %j is pressed on the map', async (key) => {
      const { onPointQuery } = renderPointSearch({ pointQueryActive: true });
      const canvas = await screen.findByTestId('archive-map-canvas');
      await waitFor(() => expect(leafletMock.L.map).toHaveBeenCalledTimes(1));
      act(() => leafletMock.fakeMap.setView([46.6195, 14.2635], 17));

      fireEvent.keyDown(canvas, { key });

      expect(onPointQuery).toHaveBeenCalledWith({ lat: 46.6195, lon: 14.2635 }, 50);
    });

    it('ignores Enter on the map while the search is off or a map control has focus', async () => {
      const { onPointQuery, rerenderWith } = renderPointSearch({ pointQueryActive: false });
      const canvas = await screen.findByTestId('archive-map-canvas');
      await waitFor(() => expect(leafletMock.L.map).toHaveBeenCalledTimes(1));
      fireEvent.keyDown(canvas, { key: 'Enter' });

      rerenderWith({ pointQueryActive: true });
      const control = document.createElement('button');
      canvas.append(control);
      fireEvent.keyDown(control, { key: 'Enter' });

      expect(onPointQuery).not.toHaveBeenCalled();
    });

    it('closes open point results when the search starts', async () => {
      const onClearPointQuery = vi.fn();
      renderPointSearch({
        pointQueryActive: false,
        pointQueryCoord: { lat: 46.6195, lon: 14.2635 },
        pointHits: [],
        onClearPointQuery,
      });
      const canvas = await screen.findByTestId('archive-map-canvas');

      fireEvent.click(screen.getByRole('button', { name: 'What filmed here?' }));

      expect(onClearPointQuery).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(canvas);
    });

    it('closes the shared-start chooser when the search starts', async () => {
      const clip = FLIGHTS[0].clips[0];
      const { rerenderWith } = renderPointSearch({
        flights: [{ flightId: 'shared', clips: [clip, { ...clip, path: 'second.mp4' }] }],
        initialMapView: { center: { lat: 46.6, lon: 14.2 }, zoom: 19 },
        pointQueryActive: false,
      });
      await waitFor(() => expect(leafletMock.startMarkers).toHaveLength(1));
      fireEvent.click((leafletMock.startMarkers[0].options.icon as { html: HTMLButtonElement }).html);
      expect(screen.getByRole('region', { name: 'Recordings at this start' })).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: 'What filmed here?' }));
      rerenderWith({ pointQueryActive: true });

      expect(screen.queryByRole('region', { name: 'Recordings at this start' })).toBeNull();
      expect(document.activeElement).toBe(screen.getByTestId('archive-map-canvas'));
    });

    it('leaves the search with Escape before a point is chosen and returns focus to the toggle', async () => {
      const { onTogglePointQuery } = renderPointSearch({ pointQueryActive: true });
      const canvas = await screen.findByTestId('archive-map-canvas');
      canvas.focus();

      fireEvent.keyDown(canvas, { key: 'Escape' });

      expect(onTogglePointQuery).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'What filmed here?' }));
    });

    it('closes only the results with Escape once a point is chosen', async () => {
      const onClearPointQuery = vi.fn();
      const { onTogglePointQuery } = renderPointSearch({
        pointQueryActive: true,
        pointQueryCoord: { lat: 46.6195, lon: 14.2635 },
        pointHits: [],
        onClearPointQuery,
      });
      const popover = await screen.findByRole('region', { name: 'Recordings at selected point' });

      fireEvent.keyDown(popover, { key: 'Escape' });

      expect(onClearPointQuery).toHaveBeenCalledTimes(1);
      expect(onTogglePointQuery).not.toHaveBeenCalled();
    });

    it('keeps focus on the map after closing restored results so Escape still leaves the search', async () => {
      const onClearPointQuery = vi.fn();
      const { onTogglePointQuery, rerenderWith } = renderPointSearch({
        pointQueryActive: true,
        pointQueryCoord: { lat: 46.6195, lon: 14.2635 },
        pointHits: [],
        onClearPointQuery,
      });
      const popover = await screen.findByRole('region', { name: 'Recordings at selected point' });
      const canvas = screen.getByTestId('archive-map-canvas');

      fireEvent.keyDown(popover, { key: 'Escape' });
      rerenderWith({ pointQueryCoord: null, pointHits: null });

      expect(onClearPointQuery).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(canvas);
      fireEvent.keyDown(canvas, { key: 'Escape' });
      expect(onTogglePointQuery).toHaveBeenCalledTimes(1);
    });

    it('leaves focus on another control when Escape closes the results from there', async () => {
      const onClearPointQuery = vi.fn();
      renderPointSearch({
        pointQueryActive: true,
        pointQueryCoord: { lat: 46.6195, lon: 14.2635 },
        pointHits: [],
        onClearPointQuery,
      });
      await screen.findByRole('region', { name: 'Recordings at selected point' });
      const toggle = screen.getByRole('button', { name: 'What filmed here?' });
      toggle.focus();

      fireEvent.keyDown(toggle, { key: 'Escape' });

      expect(onClearPointQuery).toHaveBeenCalledTimes(1);
      expect(document.activeElement).toBe(toggle);
    });
  });

  it('queries point on track click without resetting view and toggles ground point-query mode', async () => {
    const onSelectClip = vi.fn();
    const onPointQuery = vi.fn();
    const onTogglePointQuery = vi.fn();
    const { rerender } = render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={onSelectClip}
        pointQueryActive={false}
        onTogglePointQuery={onTogglePointQuery}
        onPointQuery={onPointQuery}
      />,
    );

    await waitFor(() => expect(leafletMock.polylines).toHaveLength(2));
    const fitsBefore = leafletMock.fakeMap.fitBounds.mock.calls.length;

    // Ground click does nothing while point-query mode is off.
    act(() => {
      leafletMock.triggerMap('click', { latlng: { lat: 46.602, lng: 14.202 } });
    });
    expect(onPointQuery).not.toHaveBeenCalled();

    // Track polyline click selects the clip and queries the clicked coordinate.
    act(() => {
      leafletMock.polylines[0].trigger('click', { latlng: { lat: 46.603, lng: 14.203 } });
    });
    expect(onSelectClip).toHaveBeenCalledWith('E:\\Flights\\DJI_0001.MP4');
    expect(onPointQuery).toHaveBeenCalledWith({ lat: 46.603, lon: 14.203 }, expect.any(Number));
    expect(leafletMock.fakeMap.fitBounds.mock.calls.length).toBe(fitsBefore);

    const toggle = screen.getByRole('button', { name: 'What filmed here?' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(onTogglePointQuery).toHaveBeenCalledTimes(1);

    rerender(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={onSelectClip}
        pointQueryActive={true}
        onTogglePointQuery={onTogglePointQuery}
        onPointQuery={onPointQuery}
        pointQueryCoord={{ lat: 46.604, lon: 14.204 }}
        pointHits={[]}
      />,
    );

    expect(screen.getByRole('button', { name: 'What filmed here?' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('archive-map-canvas').className).toContain('is-point-query');
    expect(leafletMock.L.circleMarker).toHaveBeenCalledWith(
      [46.604, 14.204],
      expect.objectContaining({ interactive: false }),
    );
    const focusMarker = leafletMock.circleMarkers.at(-1)!;

    act(() => {
      leafletMock.triggerMap('click', { latlng: { lat: 46.608, lng: 14.208 } });
    });
    expect(onPointQuery).toHaveBeenLastCalledWith({ lat: 46.608, lon: 14.208 }, expect.any(Number));

    rerender(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={onSelectClip}
        pointQueryActive={true}
        onTogglePointQuery={onTogglePointQuery}
        onPointQuery={onPointQuery}
        pointQueryCoord={null}
        pointHits={null}
      />,
    );
    expect(focusMarker.remove).toHaveBeenCalledTimes(1);
  });

  it('renders ranked track and gaze hits in popover, seeks on click, handles offline hits, and supports empty dismissal', async () => {
    const onOpenClip = vi.fn();
    const onClearPointQuery = vi.fn();
    const hits: ArchiveNearHit[] = [
      {
        clip: FLIGHTS[0].clips[0],
        tSec: 65,
        distanceM: 0,
        matchType: 'gaze',
      },
      {
        clip: {
          ...FLIGHTS[0].clips[0],
          path: 'E:\\Flights\\DJI_0003.MP4',
        },
        tSec: 12,
        distanceM: 42.4,
        matchType: 'track',
      },
      {
        clip: FLIGHTS[0].clips[1],
        tSec: 8,
        distanceM: 18,
        matchType: 'track',
      },
    ];

    const { rerender } = render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
        onOpenClip={onOpenClip}
        pointQueryCoord={{ lat: 46.605, lon: 14.205 }}
        pointHits={hits}
        pointQueryLoading={false}
        onClearPointQuery={onClearPointQuery}
      />,
    );

    const popover = await screen.findByRole('region', { name: 'Recordings at selected point' });
    expect(popover.textContent).toContain('Camera view');
    expect(popover.textContent).toContain('Track');
    expect(popover.textContent).toContain('1:05');
    expect(popover.textContent).toContain('0:12');
    expect(popover.textContent).toContain('0 m');
    expect(popover.textContent).toContain('42 m');

    const gazeHitBtn = screen.getByRole('button', { name: 'Open DJI_0001.MP4 at 1:05 in Review' });
    fireEvent.click(gazeHitBtn);
    expect(onOpenClip).toHaveBeenCalledWith('E:\\Flights\\DJI_0001.MP4', 65, { lat: 46.605, lon: 14.205 });

    const trackHitBtn = screen.getByRole('button', { name: 'Open DJI_0003.MP4 at 0:12 in Review' });
    fireEvent.click(trackHitBtn);
    expect(onOpenClip).toHaveBeenCalledWith('E:\\Flights\\DJI_0003.MP4', 12, { lat: 46.605, lon: 14.205 });

    const offlineBtn = screen.getByRole<HTMLButtonElement>('button', {
      name: 'DJI_0002.MP4 at 0:08 (offline)',
    });
    expect(offlineBtn.getAttribute('aria-disabled')).toBe('true');
    expect(offlineBtn.disabled).toBe(false);
    fireEvent.click(offlineBtn);
    expect(onOpenClip).toHaveBeenCalledTimes(2);
    expect(offlineBtn.textContent).toContain('Offline');
    expect(offlineBtn.textContent).toContain('Offline or missing. Reconnect the drive or rescan to open.');

    // Escape closes popover.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClearPointQuery).toHaveBeenCalledTimes(1);

    // Empty hits show non-blocking feedback without clearing map polylines.
    rerender(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
        onOpenClip={onOpenClip}
        pointQueryCoord={{ lat: 46.605, lon: 14.205 }}
        pointHits={[]}
        pointQueryLoading={false}
        onClearPointQuery={onClearPointQuery}
      />,
    );
    expect(screen.getByText('No recordings passed near or filmed this spot.')).toBeTruthy();
    expect(leafletMock.polylines).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClearPointQuery).toHaveBeenCalledTimes(2);
  });

  it('previews indexed gaze footprints on hover and focus (including offline clips) without panning or zooming', async () => {
    const onOpenClip = vi.fn();
    const onlineFootprint = [
      { lat: 46.604, lon: 14.204 },
      { lat: 46.604, lon: 14.206 },
      { lat: 46.606, lon: 14.206 },
      { lat: 46.606, lon: 14.204 },
    ];
    const offlineFootprint = [
      { lat: 46.603, lon: 14.203 },
      { lat: 46.603, lon: 14.207 },
      { lat: 46.607, lon: 14.207 },
      { lat: 46.607, lon: 14.203 },
    ];
    const hits: ArchiveNearHit[] = [
      {
        clip: FLIGHTS[0].clips[0],
        tSec: 49,
        distanceM: 0,
        matchType: 'gaze',
        footprint: onlineFootprint,
      },
      {
        clip: { ...FLIGHTS[0].clips[0], path: 'E:\\Flights\\DJI_0003.MP4' },
        tSec: 12,
        distanceM: 25,
        matchType: 'track',
      },
      {
        clip: FLIGHTS[0].clips[1],
        tSec: 19,
        distanceM: 0,
        matchType: 'gaze',
        footprint: offlineFootprint,
      },
    ];

    render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
        onOpenClip={onOpenClip}
        pointQueryCoord={{ lat: 46.605, lon: 14.205 }}
        pointHits={hits}
        pointQueryLoading={false}
        onClearPointQuery={vi.fn()}
      />,
    );

    await screen.findByRole('region', { name: 'Recordings at selected point' });
    await waitFor(() => expect(leafletMock.circleMarkers.length).toBeGreaterThan(0));
    const queryPin = leafletMock.circleMarkers.at(-1)!;
    const setViewCalls = leafletMock.fakeMap.setView.mock.calls.length;
    const fitBoundsCalls = leafletMock.fakeMap.fitBounds.mock.calls.length;

    const onlineGazeBtn = screen.getByRole('button', { name: 'Open DJI_0001.MP4 at 0:49 in Review' });
    const trackBtn = screen.getByRole('button', { name: 'Open DJI_0003.MP4 at 0:12 in Review' });
    const offlineGazeBtn = screen.getByRole('button', { name: 'DJI_0002.MP4 at 0:19 (offline)' });

    // Keyboard focus on a Camera view match renders one non-interactive footprint (halo + fill) and keeps the pin on top.
    fireEvent.focus(onlineGazeBtn);
    expect(leafletMock.polygons).toHaveLength(2);
    expect(leafletMock.polygons[0].options.interactive).toBe(false);
    expect(leafletMock.polygons[1].options.interactive).toBe(false);
    expect(leafletMock.polygons[1].options.color).toBe('#7fa3c4');
    expect(queryPin.bringToFront).toHaveBeenCalled();
    expect(leafletMock.fakeMap.setView).toHaveBeenCalledTimes(setViewCalls);
    expect(leafletMock.fakeMap.fitBounds).toHaveBeenCalledTimes(fitBoundsCalls);
    expect(onOpenClip).not.toHaveBeenCalled();

    // Focusing a track-only match clears the preview while leaving the query pin intact.
    const firstPreview = [...leafletMock.polygons];
    fireEvent.focus(trackBtn);
    expect(firstPreview[0].remove).toHaveBeenCalled();
    expect(firstPreview[1].remove).toHaveBeenCalled();
    expect(queryPin.remove).not.toHaveBeenCalled();

    // Focusing an offline Camera view match previews its cached footprint without opening playback.
    fireEvent.focus(offlineGazeBtn);
    expect(leafletMock.polygons).toHaveLength(4);
    expect(leafletMock.polygons[3].options._points).toEqual([
      [46.603, 14.203],
      [46.603, 14.207],
      [46.607, 14.207],
      [46.607, 14.203],
    ]);
    fireEvent.click(offlineGazeBtn);
    expect(onOpenClip).not.toHaveBeenCalled();

    // Pointer hover and mouse leave also show and clear the preview.
    const offlinePreview = leafletMock.polygons.slice(2, 4);
    fireEvent.mouseEnter(onlineGazeBtn);
    expect(offlinePreview[0].remove).toHaveBeenCalled();
    expect(leafletMock.polygons).toHaveLength(6);
    const hoverPreview = leafletMock.polygons.slice(4, 6);
    fireEvent.mouseLeave(onlineGazeBtn.closest('ul')!);
    expect(hoverPreview[0].remove).toHaveBeenCalled();
    expect(hoverPreview[1].remove).toHaveBeenCalled();
  });

  it('shows Preparing map… while map initializes or tile layer emits loading and hides it on load', async () => {
    const { rerender } = render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
      />,
    );

    expect(screen.getByText('Preparing map…')).toBeTruthy();

    await waitFor(() => expect(leafletMock.tileLayers).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText('Preparing map…')).toBeNull());

    const satelliteLayer = leafletMock.tileLayers[0];
    act(() => {
      satelliteLayer.trigger('loading');
    });
    expect(screen.getByText('Preparing map…')).toBeTruthy();

    act(() => {
      satelliteLayer.trigger('load');
    });
    expect(screen.queryByText('Preparing map…')).toBeNull();

    // Switching styles while tiles are loading cleans up the previous layer and clears loading.
    act(() => {
      satelliteLayer.trigger('loading');
    });
    expect(screen.getByText('Preparing map…')).toBeTruthy();

    rerender(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="topo"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
      />,
    );
    expect(satelliteLayer.remove).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Preparing map…')).toBeNull();

    const topoLayer = leafletMock.tileLayers[1];
    act(() => {
      topoLayer.trigger('loading');
    });
    expect(screen.getByText('Preparing map…')).toBeTruthy();

    act(() => {
      topoLayer.trigger('load');
    });
    expect(screen.queryByText('Preparing map…')).toBeNull();
  });

  it('restores initialMapView via setView without calling fitBounds', async () => {
    const { rerender } = render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
        initialMapView={{ center: { lat: 46.607, lon: 14.208 }, zoom: 16 }}
      />,
    );

    await waitFor(() => expect(leafletMock.L.map).toHaveBeenCalledTimes(1));
    expect(leafletMock.fakeMap.setView).toHaveBeenCalledWith([46.607, 14.208], 16);
    expect(leafletMock.fakeMap.fitBounds).not.toHaveBeenCalled();

    // Updating flights later must not override the restored camera with auto-fit.
    rerender(
      <LibraryArchiveMap
        flights={[
          {
            flightId: 'f2',
            clips: [FLIGHTS[0].clips[0]],
          },
        ]}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
        initialMapView={{ center: { lat: 46.607, lon: 14.208 }, zoom: 16 }}
      />,
    );
    expect(leafletMock.fakeMap.fitBounds).not.toHaveBeenCalled();
  });

  describe.for([
    { timing: 'synchronously', async: false },
    { timing: 'after an animation', async: true },
  ])('when a programmatic fit fires zoomend and moveend $timing', ({ async }) => {
    it('reports detail tracks for the fitted view once the fit settles', async () => {
      const onDetailViewportChange = vi.fn();
      render(
        <LibraryArchiveMap
          flights={FLIGHTS}
          style="satellite"
          selectedClipPath={null}
          onSelectClip={vi.fn()}
            onDetailViewportChange={onDetailViewportChange}
        />,
      );

      await waitFor(() => expect(leafletMock.L.map).toHaveBeenCalledTimes(1));

      vi.useFakeTimers();
      leafletMock.fakeMap.fitBounds.mockImplementationOnce(() => {
        const settle = () => {
          leafletMock.setZoom(15);
          leafletMock.triggerMap('zoomend');
          leafletMock.triggerMap('moveend');
        };
        if (async) setTimeout(settle, 250);
        else settle();
      });

      fireEvent.click(screen.getByRole('button', { name: 'Fit all' }));
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(onDetailViewportChange).toHaveBeenCalledTimes(1);
      expect(onDetailViewportChange).toHaveBeenLastCalledWith({
        minLat: 46.6,
        maxLat: 46.61,
        minLon: 14.2,
        maxLon: 14.21,
      });
    });
  });

  it('reports onMapViewChange on moveend, zoomend, and Fit all', async () => {
    const onMapViewChange = vi.fn();
    render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
        onMapViewChange={onMapViewChange}
      />,
    );

    await waitFor(() => expect(leafletMock.L.map).toHaveBeenCalledTimes(1));

    leafletMock.setCenter(46.612, 194.25);
    leafletMock.setZoom(15);
    act(() => {
      leafletMock.triggerMap('moveend');
    });
    expect(onMapViewChange).toHaveBeenLastCalledWith({
      center: { lat: 46.612, lon: -165.75 },
      zoom: 15,
    });

    act(() => {
      leafletMock.fakeMap.zoomIn();
    });
    expect(onMapViewChange).toHaveBeenLastCalledWith({
      center: { lat: 46.612, lon: -165.75 },
      zoom: 16,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Fit all' }));
    expect(leafletMock.fakeMap.fitBounds).toHaveBeenCalledTimes(2);
    const fittedView = onMapViewChange.mock.calls.at(-1)?.[0] as {
      center: { lat: number; lon: number };
      zoom: number;
    };
    expect(fittedView.center.lat).toBeCloseTo(46.605, 6);
    expect(fittedView.center.lon).toBeCloseTo(14.205, 6);
    expect(fittedView.zoom).toBe(16);
  });

  it('emits onDetailViewportChange at zoom >= 14 and clears below 14', async () => {
    const onDetailViewportChange = vi.fn();
    leafletMock.setZoom(12);
    render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
        onDetailViewportChange={onDetailViewportChange}
      />,
    );

    await waitFor(() => expect(leafletMock.L.map).toHaveBeenCalledTimes(1));
    expect(onDetailViewportChange).not.toHaveBeenCalled();

    vi.useFakeTimers();
    try {
      leafletMock.setZoom(14);
      act(() => {
        leafletMock.triggerMap('zoomend');
      });
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(onDetailViewportChange).toHaveBeenLastCalledWith({
        minLat: 46.6,
        maxLat: 46.61,
        minLon: 14.2,
        maxLon: 14.21,
      });

      leafletMock.setZoom(12);
      act(() => {
        leafletMock.triggerMap('zoomend');
      });
      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(onDetailViewportChange).toHaveBeenLastCalledWith(null);
    } finally {
      vi.useRealTimers();
    }
  });

  it('captures the auto-fitted view on initial load and preserves the map center on resize', async () => {
    const onMapViewChange = vi.fn();
    render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
        onMapViewChange={onMapViewChange}
      />,
    );

    await waitFor(() => expect(leafletMock.fakeMap.fitBounds).toHaveBeenCalledTimes(1));
    const initialView = onMapViewChange.mock.calls.at(-1)?.[0] as {
      center: { lat: number; lon: number };
      zoom: number;
    };
    expect(initialView.center.lat).toBeCloseTo(46.605, 6);
    expect(initialView.center.lon).toBeCloseTo(14.205, 6);
    expect(initialView.zoom).toBe(13);

    act(() => {
      resizeObservers[0]?.cb([], {} as ResizeObserver);
    });
    expect(leafletMock.fakeMap.invalidateSize).toHaveBeenCalledWith({ animate: false, pan: true });
    expect(leafletMock.fakeMap.getCenter().lat).toBeCloseTo(initialView.center.lat, 6);
    expect(leafletMock.fakeMap.getCenter().lng).toBeCloseTo(initialView.center.lon, 6);
  });

  it('flushes pending detail viewport exit when unmounted before the debounce expires', async () => {
    const onDetailViewportChange = vi.fn();
    leafletMock.setZoom(14);
    const { unmount } = render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
        onDetailViewportChange={onDetailViewportChange}
      />,
    );

    await waitFor(() => expect(onDetailViewportChange).toHaveBeenCalledTimes(1));

    vi.useFakeTimers();
    try {
      leafletMock.setZoom(12);
      act(() => {
        leafletMock.triggerMap('zoomend');
      });
      unmount();
      expect(onDetailViewportChange).toHaveBeenLastCalledWith(null);
    } finally {
      vi.useRealTimers();
    }
  });

  it('groups flight track and map video exports in one Export menu on the selected flight (#599)', async () => {
    const onExportMapVideo = vi.fn();
    const onExportFlightTrack = vi.fn();
    render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={FLIGHTS[0].clips[0].path}
        onSelectClip={vi.fn()}
        onOpenClip={vi.fn()}
        onExportMapVideo={onExportMapVideo}
        onExportFlightTrack={onExportFlightTrack}
      />,
    );

    await waitFor(() => expect(leafletMock.polylines).toHaveLength(2));
    expect(screen.queryByRole('button', { name: 'Export video…' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Export track…' })).toBeNull();
    const trigger = screen.getByRole('button', { name: 'Export' });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Flight track…' }));
    expect(onExportFlightTrack).toHaveBeenCalledWith('f1');

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Map video…' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'DJI_0001.MP4' }));
    expect(onExportMapVideo).toHaveBeenCalledWith(FLIGHTS[0].clips[0]);
  });

  it('offers every recording of the selected flight for a map video while a filename search narrows the map', async () => {
    const onExportMapVideo = vi.fn();
    const [first, second] = FLIGHTS[0].clips;
    const online = { ...second, availability: 'online' as const };
    render(
      <LibraryArchiveMap
        flights={[{ ...FLIGHTS[0], clips: [first] }]}
        exportFlights={[{ ...FLIGHTS[0], clips: [first, online] }]}
        style="satellite"
        selectedClipPath={FLIGHTS[0].clips[0].path}
        onSelectClip={vi.fn()}
        onExportMapVideo={onExportMapVideo}
      />,
    );

    await waitFor(() => expect(leafletMock.polylines).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Map video…' }));
    expect(onExportMapVideo).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('menuitem', { name: 'DJI_0002.MP4' }));
    expect(onExportMapVideo).toHaveBeenCalledWith(online);
  });

  it('keeps unchanged clip layers across zoom, pan, and rerenders and rebuilds only changed tracks', async () => {
    const { rerender } = render(
      <LibraryArchiveMap flights={FLIGHTS} style="satellite" selectedClipPath={null} onSelectClip={vi.fn()} />,
    );
    await waitFor(() => expect(leafletMock.polylines).toHaveLength(2));
    const [first, second] = leafletMock.polylines;

    act(() => {
      leafletMock.setZoom(15);
      leafletMock.triggerMap('zoomend');
      leafletMock.triggerMap('moveend');
    });
    rerender(
      <LibraryArchiveMap flights={[{ ...FLIGHTS[0] }]} style="satellite" selectedClipPath={null}
        onSelectClip={vi.fn()} />,
    );
    expect(leafletMock.L.polyline).toHaveBeenCalledTimes(2);
    expect(leafletMock.polylines).toEqual([first, second]);

    const detailTrack = [[
      { lat: 46.606, lon: 14.206, tSec: 0 },
      { lat: 46.608, lon: 14.208, tSec: 5 },
      { lat: 46.61, lon: 14.21, tSec: 10 },
    ]];
    const withDetail: ArchiveFlightDto[] = [{
      ...FLIGHTS[0],
      clips: [FLIGHTS[0].clips[0], { ...FLIGHTS[0].clips[1], track: detailTrack }],
    }];
    rerender(
      <LibraryArchiveMap flights={withDetail} style="satellite" selectedClipPath={null} onSelectClip={vi.fn()} />,
    );
    expect(leafletMock.L.polyline).toHaveBeenCalledTimes(3);
    expect(leafletMock.L.polyline).toHaveBeenLastCalledWith(
      [[46.606, 14.206], [46.608, 14.208], [46.61, 14.21]],
      expect.anything(),
    );
    expect(leafletMock.polylines).toHaveLength(2);
    expect(leafletMock.polylines[0]).toBe(first);
    expect(leafletMock.polylines).not.toContain(second);

    rerender(
      <LibraryArchiveMap flights={[{ ...FLIGHTS[0], clips: [FLIGHTS[0].clips[0]] }]} style="satellite"
        selectedClipPath={null} onSelectClip={vi.fn()} />,
    );
    expect(leafletMock.L.polyline).toHaveBeenCalledTimes(3);
    expect(leafletMock.polylines).toEqual([first]);
  });
});
