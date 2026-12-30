// @vitest-environment jsdom
import { useMemo } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type * as Leaflet from 'leaflet';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { project, unproject } from 'drone-path-core/geo';

import type { ArchiveFlightDto } from '../../shared/ipc.js';
import { ArchiveMap } from '../../ui/components/ArchiveMap.js';
import type { ArchiveMapProps } from '../../ui/components/ArchiveMap.js';
import { computeItemsBounds, extractClipSpatialItems } from '../../ui/lib/archivecluster.js';
import { installResizeObserverStub } from './harness.js';
import { mountDesktopStyles } from './stylesheet.js';

const leafletMock = await vi.hoisted(async () => {
  const { createLeafletFake } = await import('./harness.js');
  return createLeafletFake();
});

vi.mock('leaflet', async (importOriginal) => {
  const { leafletModuleMock } = await import('./harness.js');
  return leafletModuleMock(leafletMock, (await importOriginal<{ default: typeof Leaflet }>()).default);
});

const FLIGHTS: ArchiveFlightDto[] = [
  {
    flightId: 'f1',
    clips: [
      {
        path: 'E:\\Flights\\DJI_0001.MP4',
        mediaType: 'video',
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
        mediaType: 'video',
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
  vi.clearAllMocks();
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

    expect(screen.queryByRole('button', { name: 'Fit all' })).toBeNull();
    const zoomIn = screen.getByRole('button', { name: 'Zoom in' });
    const zoomOut = screen.getByRole('button', { name: 'Zoom out' });
    expect(zoomIn.getAttribute('title')).toBe('Zoom in');
    expect(zoomOut.getAttribute('title')).toBe('Zoom out');
    fireEvent.click(zoomIn);
    expect(leafletMock.fakeMap.zoomIn).toHaveBeenCalledTimes(1);
    fireEvent.click(zoomOut);
    expect(leafletMock.fakeMap.zoomOut).toHaveBeenCalledTimes(1);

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
    expect(onPointQuery).not.toHaveBeenCalled();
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

  it.each([false, true])('keeps coincident starts reachable with a landmark pin dropped: %s', async (pinDropped) => {
    const clip = FLIGHTS[0].clips[0];
    const onSelectClip = vi.fn();
    render(<LibraryArchiveMap flights={[{ flightId: 'shared', clips: [clip, { ...clip, path: 'second.mp4' }] }]}
      style="satellite" selectedClipPath={null} onSelectClip={onSelectClip}
      pointQueryCoord={pinDropped ? { lat: 46.6, lon: 14.2 } : null}
      initialMapView={{ center: { lat: 46.6, lon: 14.2 }, zoom: 19 }} />);
    await waitFor(() => expect(leafletMock.startMarkers).toHaveLength(1));
    const button = (leafletMock.startMarkers[0].options.icon as { html: HTMLButtonElement }).html;
    expect(button.textContent).toBe('2');
    fireEvent.focus(button);
    if (pinDropped) {
      expect(screen.getByText('46.6000° N, 14.2000° E')).toBeTruthy();
    } else {
      expect(screen.getByRole('status').textContent).toContain('Click to choose a recording');
    }
    fireEvent.click(button);
    expect(screen.getByRole('region', { name: 'Recordings at this start' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'second.mp4' }));
    expect(onSelectClip).toHaveBeenCalledWith('second.mp4');
    expect(screen.queryByRole('region', { name: 'Recordings at this start' })).toBeNull();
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

    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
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

  it('drops a landmark pin on empty map click and queries at 250 m without resetting the view', async () => {
    const onPointQuery = vi.fn();
    render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
        onPointQuery={onPointQuery}
      />,
    );

    await waitFor(() => expect(leafletMock.L.map).toHaveBeenCalledTimes(1));
    const setViewBefore = leafletMock.fakeMap.setView.mock.calls.length;
    const fitBoundsBefore = leafletMock.fakeMap.fitBounds.mock.calls.length;

    act(() => {
      leafletMock.triggerMap('click', { latlng: { lat: 46.7554, lng: 14.4532 } });
    });

    await waitFor(() =>
      expect(onPointQuery).toHaveBeenCalledWith({ lat: 46.7554, lon: 14.4532 }, 250),
    );
    expect(leafletMock.fakeMap.setView).toHaveBeenCalledTimes(setViewBefore);
    expect(leafletMock.fakeMap.fitBounds).toHaveBeenCalledTimes(fitBoundsBefore);
  });

  it('cancels the landmark query when the user double-clicks to zoom', async () => {
    vi.useFakeTimers();
    try {
      const onPointQuery = vi.fn();
      render(
        <LibraryArchiveMap
          flights={FLIGHTS}
          style="satellite"
          selectedClipPath={null}
          onSelectClip={vi.fn()}
          onPointQuery={onPointQuery}
        />,
      );

      await act(async () => {
        await vi.runAllTimersAsync();
      });

      act(() => {
        leafletMock.triggerMap('click', {
          latlng: { lat: 46.7554, lng: 14.4532 },
          originalEvent: { detail: 1 },
        });
        leafletMock.triggerMap('click', {
          latlng: { lat: 46.7554, lng: 14.4532 },
          originalEvent: { detail: 2 },
        });
        leafletMock.triggerMap('dblclick', { latlng: { lat: 46.7554, lng: 14.4532 } });
        vi.advanceTimersByTime(300);
      });

      expect(onPointQuery).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it.for(['Enter', ' '])('queries the map center at 250 m when %j is pressed on the map canvas', async (key) => {
    const onPointQuery = vi.fn();
    render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
        onPointQuery={onPointQuery}
      />,
    );
    const canvas = await screen.findByTestId('archive-map-canvas');
    await waitFor(() => expect(leafletMock.L.map).toHaveBeenCalledTimes(1));
    act(() => leafletMock.fakeMap.setView([46.6195, 14.2635], 17));

    fireEvent.keyDown(canvas, { key });
    expect(onPointQuery).toHaveBeenCalledWith({ lat: 46.6195, lon: 14.2635 }, 250);

    const control = document.createElement('button');
    canvas.append(control);
    fireEvent.keyDown(control, { key });
    expect(onPointQuery).toHaveBeenCalledTimes(1);
  });

  it('renders landmark pin, coordinate pill, and camera view cones with toggle control', async () => {
    const onToggleCameraCones = vi.fn();
    const coneFootprint = [
      { lat: 46.604, lon: 14.204 },
      { lat: 46.604, lon: 14.206 },
      { lat: 46.606, lon: 14.206 },
      { lat: 46.606, lon: 14.204 },
    ];
    const coneFootprint2 = [
      { lat: 46.601, lon: 14.201 },
      { lat: 46.601, lon: 14.207 },
      { lat: 46.607, lon: 14.207 },
      { lat: 46.607, lon: 14.201 },
    ];
    const gazeCones = [
      { key: `${FLIGHTS[0].clips[0].path}#10-15`, clipPath: FLIGHTS[0].clips[0].path, footprint: coneFootprint },
      { key: `${FLIGHTS[0].clips[0].path}#30-35`, clipPath: FLIGHTS[0].clips[0].path, footprint: coneFootprint2 },
    ];

    const { rerender } = render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
        pointQueryCoord={{ lat: 46.7554, lon: 14.4532 }}
        gazeCones={gazeCones}
        hoveredShotKey={`${FLIGHTS[0].clips[0].path}#30-35`}
        showCameraCones={true}
        onToggleCameraCones={onToggleCameraCones}
      />,
    );

    await waitFor(() => expect(leafletMock.polygons.length).toBeGreaterThanOrEqual(4));
    expect(screen.getByText('46.7554° N, 14.4532° E')).toBeTruthy();
    const activeCones = leafletMock.polygons.filter((p) => p.options.fillOpacity === 0.32);
    const inactiveCones = leafletMock.polygons.filter((p) => p.options.fillOpacity === 0.16);
    expect(activeCones).toHaveLength(1);
    expect(inactiveCones).toHaveLength(1);

    const conesBtn = screen.getByRole('button', { name: 'Camera view cones' });
    expect(conesBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(conesBtn);
    expect(onToggleCameraCones).toHaveBeenCalledTimes(1);

    const renderedPolygons = [...leafletMock.polygons];
    rerender(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={null}
        onSelectClip={vi.fn()}
        pointQueryCoord={{ lat: 46.7554, lon: 14.4532 }}
        gazeCones={gazeCones}
        showCameraCones={false}
        onToggleCameraCones={onToggleCameraCones}
      />,
    );
    expect(renderedPolygons[0].remove).toHaveBeenCalled();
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
      const { rerender } = render(
        <LibraryArchiveMap
          flights={[]}
          style="satellite"
          selectedClipPath={null}
          onSelectClip={vi.fn()}
          onDetailViewportChange={onDetailViewportChange}
        />,
      );

      await waitFor(() => expect(leafletMock.L.map).toHaveBeenCalledTimes(1));

      vi.useFakeTimers();
      leafletMock.fakeMap.fitBounds.mockImplementationOnce((bounds: { _southWest: { lat: number; lng: number }; _northEast: { lat: number; lng: number } }) => {
        leafletMock.setBounds(bounds._southWest, bounds._northEast);
        const settle = () => {
          leafletMock.setZoom(15);
          leafletMock.triggerMap('zoomend');
          leafletMock.triggerMap('moveend');
        };
        if (async) setTimeout(settle, 250);
        else settle();
      });

      rerender(
        <LibraryArchiveMap
          flights={FLIGHTS}
          style="satellite"
          selectedClipPath={null}
          onSelectClip={vi.fn()}
          onDetailViewportChange={onDetailViewportChange}
        />,
      );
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

  it('reports onMapViewChange on initial auto-fit, moveend, and zoom controls', async () => {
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

    leafletMock.setCenter(46.612, 194.25);
    leafletMock.setZoom(15);
    act(() => {
      leafletMock.triggerMap('moveend');
    });
    expect(onMapViewChange).toHaveBeenLastCalledWith({
      center: { lat: 46.612, lon: -165.75 },
      zoom: 15,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(onMapViewChange).toHaveBeenLastCalledWith({
      center: { lat: 46.612, lon: -165.75 },
      zoom: 16,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(onMapViewChange).toHaveBeenLastCalledWith({
      center: { lat: 46.612, lon: -165.75 },
      zoom: 15,
    });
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

  it('combines Open and Export into a split button for online clips with exports (#1055)', async () => {
    const onOpenClip = vi.fn();
    const onExportMapVideo = vi.fn();
    const onExportFlightTrack = vi.fn();
    render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={FLIGHTS[0].clips[0].path}
        onSelectClip={vi.fn()}
        onOpenClip={onOpenClip}
        onExportMapVideo={onExportMapVideo}
        onExportFlightTrack={onExportFlightTrack}
      />,
    );

    await waitFor(() => expect(leafletMock.polylines).toHaveLength(2));
    expect(screen.queryByRole('button', { name: 'Open in Review' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Export video…' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Export track…' })).toBeNull();

    const openButton = screen.getByRole('button', { name: 'Open' });
    const trigger = screen.getByRole('button', { name: 'Export' });
    expect(trigger.textContent).toBe('');
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('title')).toBe('Export');

    fireEvent.click(openButton);
    expect(onOpenClip).toHaveBeenCalledWith(FLIGHTS[0].clips[0].path);

    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('menuitem', { name: 'Flight track…' }));
    expect(onExportFlightTrack).toHaveBeenCalledWith('f1');

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Map video…' }));
    const offlineRow = screen.getByRole('menuitem', { name: 'DJI_0002.MP4' });
    expect(offlineRow.getAttribute('aria-disabled')).toBe('true');
    expect(offlineRow.getAttribute('title')).toContain('Offline or missing');
    fireEvent.click(screen.getByRole('menuitem', { name: 'DJI_0001.MP4' }));
    expect(onExportMapVideo).toHaveBeenCalledWith(FLIGHTS[0].clips[0]);
  });

  it('shows a neutral Export dropdown without Open when the selected clip is offline (#1055)', async () => {
    const onOpenClip = vi.fn();
    const onExportFlightTrack = vi.fn();
    const onExportMapVideo = vi.fn();
    const { rerender } = render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={FLIGHTS[0].clips[1].path}
        onSelectClip={vi.fn()}
        onOpenClip={onOpenClip}
        onExportFlightTrack={onExportFlightTrack}
        onExportMapVideo={onExportMapVideo}
      />,
    );

    await waitFor(() => expect(leafletMock.polylines).toHaveLength(2));
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull();

    const trigger = screen.getByRole('button', { name: 'Export' });
    expect(trigger.textContent).toBe('Export');
    expect(trigger.getAttribute('aria-disabled')).toBeNull();

    fireEvent.click(trigger);
    expect(screen.getByRole('menuitem', { name: 'Flight track…' }).getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Flight track…' }));
    expect(onExportFlightTrack).toHaveBeenCalledWith('f1');

    const offlineOnly: ArchiveFlightDto[] = [
      { ...FLIGHTS[0], clips: [FLIGHTS[0].clips[1]] },
    ];
    rerender(
      <LibraryArchiveMap
        flights={offlineOnly}
        style="satellite"
        selectedClipPath={FLIGHTS[0].clips[1].path}
        onSelectClip={vi.fn()}
        onOpenClip={onOpenClip}
        onExportFlightTrack={onExportFlightTrack}
        onExportMapVideo={onExportMapVideo}
      />,
    );
    await waitFor(() => expect(leafletMock.polylines).toHaveLength(1));
    fireEvent.click(screen.getByRole('button', { name: 'Export' }));
    const mapVideo = screen.getByRole('menuitem', { name: 'Map video…' });
    expect(mapVideo.getAttribute('aria-disabled')).toBe('true');
    expect(mapVideo.getAttribute('title')).toContain('Offline or missing');
  });

  it('renders a plain Open button without a dropdown when no export handlers are provided (#1055)', async () => {
    const onOpenClip = vi.fn();
    render(
      <LibraryArchiveMap
        flights={FLIGHTS}
        style="satellite"
        selectedClipPath={FLIGHTS[0].clips[0].path}
        onSelectClip={vi.fn()}
        onOpenClip={onOpenClip}
      />,
    );

    await waitFor(() => expect(leafletMock.polylines).toHaveLength(2));
    const openButton = screen.getByRole('button', { name: 'Open' });
    expect(screen.queryByRole('button', { name: 'Export' })).toBeNull();

    fireEvent.click(openButton);
    expect(onOpenClip).toHaveBeenCalledWith(FLIGHTS[0].clips[0].path);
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

  it('shows a collapsible large preview above the dock by default and lets users tuck and reopen it (#1084)', async () => {
    const onOpenClip = vi.fn();
    const flightsWithPoster: ArchiveFlightDto[] = [
      {
        ...FLIGHTS[0],
        clips: [
          { ...FLIGHTS[0].clips[0], posterId: 'aaaaaaaaaaaaaaaa' },
          FLIGHTS[0].clips[1],
        ],
      },
    ];
    render(
      <LibraryArchiveMap
        flights={flightsWithPoster}
        style="satellite"
        selectedClipPath={'E:\\Flights\\DJI_0001.MP4'}
        onSelectClip={vi.fn()}
        onOpenClip={onOpenClip}
      />,
    );

    await waitFor(() => expect(leafletMock.polylines).toHaveLength(2));

    expect(document.querySelector('img')?.getAttribute('src')).toContain('aaaaaaaaaaaaaaaa');
    fireEvent.click(screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }));
    expect(onOpenClip).toHaveBeenCalledExactlyOnceWith('E:\\Flights\\DJI_0001.MP4');

    const hideToggle = screen.getByRole('button', { name: 'Hide preview' });
    expect(hideToggle.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(hideToggle);
    expect(document.querySelector('img')).toBeNull();

    const showToggle = screen.getByRole('button', { name: 'Show preview' });
    expect(showToggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(showToggle);
    expect(document.querySelector('img')?.getAttribute('src')).toContain('aaaaaaaaaaaaaaaa');
  });
});
