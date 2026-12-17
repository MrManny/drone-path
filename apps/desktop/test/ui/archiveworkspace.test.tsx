// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import type { Scene } from 'drone-path-engine/renderer/scene';
import type {
  ArchiveNearHit,
  ArchivePickFolderResult,
  ArchivePointFramingSample,
  ArchivePointShotMatch,
  ArchivePruneOfflineResult,
  ArchiveQueryFilters,
  ArchiveQueryResult,
  ArchiveScanProgress,
  ArchiveScanResult,
  ExportOutcome,
  IpcAck,
  PickOutputResult,
  PickResult,
} from '../../shared/ipc.js';
import Page from '../../ui/app/page.js';
import { SESSION, installRafStub, installResizeObserverStub } from './harness.js';

vi.mock('../../ui/components/MapIsland.js', async () => {
  const { createFakeScene, delayedMapIslandMock } = await import('./harness.js');
  return delayedMapIslandMock(createFakeScene());
});

vi.mock('drone-path-engine/renderer/boot', async () => {
  const { createFakeScene } = await import('./harness.js');
  return {
    bootScene: (): Scene => createFakeScene(),
  };
});

vi.mock('../../ui/components/ReplayIsland.js', () => ({
  ReplayIsland: ({ onReady }: { onReady: (camera: object, buildings: null) => void }) => (
    <button type="button" onClick={() => onReady({}, null)}>Ready replay</button>
  ),
}));

const workspaceLeafletMock = vi.hoisted(() => {
  type Handler = (ev?: unknown) => void;
  let zoomLevel = 13;
  let currentCenter = { lat: 46.6, lng: 14.2 };
  let currentBounds = {
    sw: { lat: 46.5, lng: 14.1 },
    ne: { lat: 46.7, lng: 14.3 },
  };
  const mapHandlers = new Map<string, Handler[]>();
  const panes = new Map<string, HTMLElement>();
  // Like Leaflet, every view change ends with a moveend.
  function fireMap(ev: string, evData?: unknown) {
    for (const fn of [...(mapHandlers.get(ev) ?? [])]) fn(evData);
  }
  const fakeMap = {
    fitBounds: vi.fn(() => fireMap('moveend')),
    setView: vi.fn((center: [number, number], z: number) => {
      currentCenter = { lat: center[0], lng: center[1] };
      zoomLevel = z;
      fireMap('moveend');
    }),
    getCenter: vi.fn(() => currentCenter),
    getZoom: vi.fn(() => zoomLevel),
    getPane: vi.fn((name: string) => panes.get(name)),
    createPane: vi.fn((name: string) => {
      const pane = document.createElement('div');
      panes.set(name, pane);
      return pane;
    }),
    getBounds: vi.fn(() => ({
      getSouthWest: () => currentBounds.sw,
      getNorthEast: () => currentBounds.ne,
    })),
    zoomIn: vi.fn(),
    zoomOut: vi.fn(),
    panInside: vi.fn(),
    invalidateSize: vi.fn(),
    on: vi.fn((ev: string, fn: Handler) => {
      const list = mapHandlers.get(ev) ?? [];
      list.push(fn);
      mapHandlers.set(ev, list);
    }),
    off: vi.fn((ev: string, fn: Handler) => {
      mapHandlers.set(ev, (mapHandlers.get(ev) ?? []).filter((handler) => handler !== fn));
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
  const makeLayer = () => {
    const handlers = new Map<string, Handler[]>();
    const layer = {
      on: (ev: string, fn: Handler) => {
        const list = handlers.get(ev) ?? [];
        list.push(fn);
        handlers.set(ev, list);
        return layer;
      },
      trigger: (ev: string, evData?: unknown) => {
        for (const fn of handlers.get(ev) ?? []) fn(evData);
      },
      addTo: () => layer,
      remove: vi.fn(),
      setStyle: vi.fn(),
      bringToFront: vi.fn(),
      bindTooltip: () => layer,
      setLatLng: vi.fn(),
    };
    return layer;
  };
  const polylines: ReturnType<typeof makeLayer>[] = [];
  const mapFn = vi.fn(() => fakeMap);
  return {
    L: {
      map: mapFn,
      canvas: vi.fn(() => ({})),
      tileLayer: vi.fn(() => ({ addTo: vi.fn(), remove: vi.fn() })),
      layerGroup: vi.fn(() => {
        const group = {
          addTo: vi.fn(() => group),
          remove: vi.fn(),
          clearLayers: vi.fn(() => {
            polylines.length = 0;
          }),
          removeLayer: vi.fn((layer: ReturnType<typeof makeLayer>) => {
            const index = polylines.indexOf(layer);
            if (index >= 0) polylines.splice(index, 1);
          }),
        };
        return group;
      }),
      latLngBounds: vi.fn((sw: [number, number], ne: [number, number]) => ({
        _southWest: { lat: sw[0], lng: sw[1] },
        _northEast: { lat: ne[0], lng: ne[1] },
      })),
      polyline: vi.fn((_coords?: unknown) => {
        const layer = makeLayer();
        polylines.push(layer);
        return layer;
      }),
      circleMarker: vi.fn(() => makeLayer()),
      marker: vi.fn(() => makeLayer()),
      divIcon: vi.fn((options: unknown) => options),
      DomEvent: { stopPropagation: vi.fn() },
    },
    fakeMap,
    polylines,
    setViewState(center: { lat: number; lng: number }, zoom: number) {
      currentCenter = center;
      zoomLevel = zoom;
    },
    setBounds(sw: { lat: number; lng: number }, ne: { lat: number; lng: number }) {
      currentBounds = { sw, ne };
    },
    triggerMap: fireMap,
    reset() {
      zoomLevel = 13;
      currentCenter = { lat: 46.6, lng: 14.2 };
      currentBounds = {
        sw: { lat: 46.5, lng: 14.1 },
        ne: { lat: 46.7, lng: 14.3 },
      };
      mapHandlers.clear();
      panes.clear();
      polylines.length = 0;
      mapFn.mockClear();
      fakeMap.fitBounds.mockClear();
      fakeMap.setView.mockClear();
      fakeMap.getCenter.mockClear();
      fakeMap.getZoom.mockClear();
    },
  };
});

vi.mock('leaflet', () => ({ default: workspaceLeafletMock.L }));

vi.mock('../../ui/components/ExportPreview.js', async () => {
  const { stubExportPreviewMock } = await import('./harness.js');
  return stubExportPreviewMock();
});

const SAMPLE_ROOT = 'E:\\Drone\\Flights';
const SAMPLE_CLIP_PATH = `${SAMPLE_ROOT}\\DJI_0001.MP4`;
const SAMPLE_OFFLINE_PATH = 'E:\\Drone\\Flights\\DJI_0002.MP4';
const SAMPLE_POSTER_ID = '0123456789abcdef0123456789abcdef';

const SAMPLE_QUERY: ArchiveQueryResult = {
  totalCount: 2,
  offlineCount: 1,
  flights: [
    {
      flightId: 'flight-1',
      clips: [
        {
          path: SAMPLE_CLIP_PATH,
          size: 1024,
          mtimeMs: 1000,
          status: 'ok',
          availability: 'online',
          posterId: SAMPLE_POSTER_ID,
          video: {
            fps: { num: 30, den: 1, value: 30, str: '30' },
            frames: 90,
            width: 1920,
            height: 1080,
            durationSec: 3,
          },
          cameraCreationTime: '2026-01-01T10:00:00Z',
          telemetry: {
            source: 'srt',
            method: 'srt-cues',
            fixCount: 3,
            noLock: 0,
            trackDistanceM: 120,
          },
          bbox: { minLat: 46.6, maxLat: 46.61, minLon: 14.2, maxLon: 14.21 },
          track: [[{ lat: 46.6, lon: 14.2, tSec: 0 }]],
          error: null,
          splitFromKey: null,
        },
        {
          path: SAMPLE_OFFLINE_PATH,
          size: 2048,
          mtimeMs: 2000,
          status: 'ok',
          availability: 'offline',
          video: {
            fps: { num: 30, den: 1, value: 30, str: '30' },
            frames: 150,
            width: 1920,
            height: 1080,
            durationSec: 5,
          },
          cameraCreationTime: '2026-01-01T10:05:00Z',
          telemetry: null,
          bbox: null,
          track: [],
          error: null,
          splitFromKey: null,
        },
      ],
    },
  ],
};

async function expandFirstFlight() {
  const disclosure = await screen.findByRole('button', { name: 'Show recordings for DJI_0001.MP4' });
  if (disclosure.getAttribute('aria-expanded') === 'false') fireEvent.click(disclosure);
}

function installArchiveBridge(options: {
  initialRoots?: string[];
  queryResult?: ArchiveQueryResult;
  scanResult?: ArchiveScanResult;
  pruneResult?: ArchivePruneOfflineResult;
  pointHits?: ArchiveNearHit[];
  pointShots?: ArchivePointShotMatch[];
  pointFraming?: ArchivePointFramingSample[];
} = {}) {
  let roots = [...(options.initialRoots ?? [])];
  let progressListener: ((progress: ArchiveScanProgress) => void) | undefined;
  let exportDoneListener: ((outcome: ExportOutcome) => void) | undefined;

  const bridge = {
    getLanguage: vi.fn(async () => ({ preference: null as string | null, locale: 'en' })),
    saveLanguage: vi.fn(async (preference: string | null) => ({
      ok: true,
      preference,
      locale: preference ?? 'en',
    })),
    getSettings: vi.fn(async () => DEFAULT_CONFIG),
    saveSettings: vi.fn(async () => ({ ok: true })),
    getSession: vi.fn(async () => SESSION),
    pickRecording: vi.fn(async (): Promise<PickResult> => ({ ok: false, canceled: true })),
    onPreparing: vi.fn(() => () => {}),
    onPrepareProgress: vi.fn(() => () => {}),
    onUpdateReady: vi.fn(() => () => {}),
    onUpdateRestartFailed: vi.fn(() => () => {}),
    getUpdateState: vi.fn(async () => ({ ready: false })),
    restartToUpdate: vi.fn(async (): Promise<IpcAck> => ({ ok: true })),
    pickExportOutput: vi.fn(async (): Promise<PickOutputResult> => ({ ok: false, canceled: true })),
    startExport: vi.fn(async (): Promise<IpcAck> => ({ ok: true })),
    cancelExport: vi.fn(async (): Promise<IpcAck> => ({ ok: true })),
    openExportOutput: vi.fn(async (): Promise<IpcAck> => ({ ok: true })),
    onExportCapture: vi.fn(() => () => {}),
    onExportDone: vi.fn((cb: (outcome: ExportOutcome) => void) => {
      exportDoneListener = cb;
      return () => {
        exportDoneListener = undefined;
      };
    }),
    pickTrackOutput: vi.fn(async (): Promise<PickOutputResult> => ({ ok: false, canceled: true })),
    saveTrack: vi.fn(async (): Promise<IpcAck> => ({ ok: true })),
    closeWindow: vi.fn(async () => {}),
    listArchiveRoots: vi.fn(async () => [...roots]),
    pickArchiveFolder: vi.fn(async (): Promise<ArchivePickFolderResult> => {
      const added = 'E:\\Drone\\Added';
      roots = [...roots, added];
      return { ok: true, root: added, roots: [...roots] };
    }),
    removeArchiveRoot: vi.fn(async (dir: string) => {
      roots = roots.filter((r) => r !== dir);
      return { ok: true as const, roots: [...roots] };
    }),
    scanArchive: vi.fn(async (): Promise<ArchiveScanResult> => options.scanResult ?? { ok: true, scanned: 2 }),
    cancelArchiveScan: vi.fn(async (): Promise<IpcAck> => ({ ok: true })),
    queryArchive: vi.fn(async (_filters?: ArchiveQueryFilters) => options.queryResult ?? SAMPLE_QUERY),
    findArchiveAtPoint: vi.fn(async (): Promise<ArchiveNearHit[]> => options.pointHits ?? []),
    findArchiveShotsAtPoint: vi.fn(async (): Promise<ArchivePointShotMatch[]> => options.pointShots ?? []),
    readArchivePointFraming: vi.fn(async (): Promise<ArchivePointFramingSample[]> => options.pointFraming ?? []),
    openArchiveClip: vi.fn(async (): Promise<PickResult> => ({ ok: true })),
    revealArchiveClip: vi.fn(async (): Promise<IpcAck> => ({ ok: true })),
    pickArchiveExportOutput: vi.fn(
      async (): Promise<PickOutputResult> => ({ ok: true, path: 'E:\\Drone\\archive.html' }),
    ),
    exportArchive: vi.fn(async (): Promise<IpcAck> => ({ ok: true })),
    revealExportOutput: vi.fn(async (): Promise<IpcAck> => ({ ok: true })),
    pruneArchiveOffline: vi.fn(
      async (): Promise<ArchivePruneOfflineResult> => options.pruneResult ?? { ok: true, removed: 1 },
    ),
    onArchiveScanProgress: vi.fn((cb: (progress: ArchiveScanProgress) => void) => {
      progressListener = cb;
      return () => {
        progressListener = undefined;
      };
    }),
  };
  (window as { dronepath?: unknown }).dronepath = bridge;
  return {
    bridge,
    emitProgress(progress: ArchiveScanProgress) {
      act(() => {
        progressListener?.(progress);
      });
    },
    emitExportDone(outcome: ExportOutcome) {
      act(() => {
        exportDoneListener?.(outcome);
      });
    },
  };
}

beforeEach(() => {
  workspaceLeafletMock.reset();
  installRafStub();
  installResizeObserverStub();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete (window as { dronepath?: unknown }).dronepath;
});

function previewThumbnail(element: Element) {
  return element.querySelector<HTMLElement>('.archive-clip-poster')!;
}

function previewImage(element: Element) {
  return element.querySelector<HTMLImageElement>('.archive-clip-preview-img');
}

function advancePreview(ms: number): void {
  act(() => { vi.advanceTimersByTime(ms); });
}

const OFFLINE_PREVIEW_ID = 'fedcba9876543210fedcba9876543210';

function installPreviewArchiveBridge() {
  const flight = SAMPLE_QUERY.flights[0];
  const [online, offline] = flight.clips;
  installArchiveBridge({
    initialRoots: [SAMPLE_ROOT],
    queryResult: {
      ...SAMPLE_QUERY,
      flights: [{
        ...flight,
        clips: [
          { ...online, telemetry: null, bbox: null, track: [] },
          { ...offline, posterId: OFFLINE_PREVIEW_ID },
        ],
      }],
    },
  });
}

describe('Unified archive-first explorer shell', () => {
  it('launches directly into the two-pane explorer on cold start with folder onboarding and open-file option', async () => {
    const { bridge } = installArchiveBridge({ initialRoots: [] });
    render(<Page />);
    await waitFor(() => expect(bridge.listArchiveRoots).toHaveBeenCalledTimes(1));
    expect(document.querySelector('.archive-sidebar')).not.toBeNull();
    expect(screen.getByRole('region', { name: 'Archive flight map' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Start your flight archive' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add folder…' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open file…' })).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(bridge.scanArchive).not.toHaveBeenCalled();
  });

  it('opens directly into the two-pane explorer and starts a background scan when watched folders exist', async () => {
    const { bridge } = installArchiveBridge({ initialRoots: ['E:\\Drone\\Flights'] });
    render(<Page />);

    await screen.findByRole('button', { name: 'Folders · 1' });
    expect(bridge.scanArchive).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('region', { name: 'Archive flight map' })).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(screen.getByText('2 recordings')).toBeTruthy();
    expect(screen.getByText(/1 offline/)).toBeTruthy();
    await expandFirstFlight();
    expect(screen.getByText('Offline')).toBeTruthy();

    const offlineButton = screen.getByRole<HTMLButtonElement>('button', {
      name: 'DJI_0002.MP4 (offline)',
    });
    expect(offlineButton.disabled).toBe(true);
    expect(offlineButton.className).toContain('archive-clip-row-offline');
    expect(within(offlineButton).getByText('0:05')).toBeTruthy();
    fireEvent.click(offlineButton);
    expect(bridge.openArchiveClip).not.toHaveBeenCalled();

    const offlineReveal = screen.getByRole<HTMLButtonElement>('button', { name: 'Reveal DJI_0002.MP4 in folder' });
    expect(offlineReveal.disabled).toBe(true);
    expect(offlineReveal.title).toBe(offlineButton.title);
    expect(offlineReveal.title).toMatch(/^Offline or missing at .*DJI_0002\.MP4\. Reconnect the drive or rescan\.$/);
    expect(screen.getByRole('button', { name: 'Reveal DJI_0001.MP4 in folder' }).title).toBe('Reveal in folder');
  });

  it('swaps the main pane to PlayerStage without unmounting the sidepane', async () => {
    const { bridge } = installArchiveBridge({ initialRoots: ['E:\\Drone\\Flights'] });
    render(<Page />);

    const sidebar = document.querySelector('.archive-sidebar') as HTMLElement;
    await expandFirstFlight();
    const searchInput = screen.getByRole<HTMLInputElement>('combobox', { name: 'Search filenames or tags' });
    fireEvent.change(searchInput, { target: { value: 'DJI_0001' } });

    const clipButton = screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' });
    fireEvent.click(clipButton);

    await waitFor(() => expect(document.querySelector('.pane-video video')).not.toBeNull());
    expect(bridge.openArchiveClip).toHaveBeenCalledWith({
      path: SAMPLE_CLIP_PATH,
      settings: expect.objectContaining({ zoom: 0 }),
    });

    // Sidepane remains mounted with its search and expansion state intact alongside the player.
    expect(document.querySelector('.archive-sidebar')).toBe(sidebar);
    expect(searchInput.value).toBe('DJI_0001');
    expect(document.querySelector('.transport')).not.toBeNull();
    expect(document.querySelector('.timeline')).not.toBeNull();
    expect(screen.queryByRole('region', { name: 'Archive flight map' })).toBeNull();

    expect(bridge.listArchiveRoots).toHaveBeenCalledTimes(1);
  });

  it('supports File -> Open folder…, rescanning, canceling, and removing watched folders', async () => {
    const { bridge, emitProgress } = installArchiveBridge({
      initialRoots: [],
      queryResult: { flights: [], totalCount: 0, offlineCount: 0 },
    });
    render(<Page />);
    await waitFor(() => expect(bridge.listArchiveRoots).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('menuitem', { name: 'File' }));
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Open folder…' }));

    await screen.findByRole('button', { name: 'Folders · 1' });
    expect(bridge.pickArchiveFolder).toHaveBeenCalledTimes(1);
    expect(bridge.scanArchive).toHaveBeenCalledWith(['E:\\Drone\\Added']);

    emitProgress({
      phase: 'scanning',
      scanned: 1,
      currentPath: 'E:\\Drone\\Added\\DJI_0010.MP4',
      status: 'running',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Folders · 1' }));
    const foldersDialog = screen.getByRole('dialog', { name: 'Watched folders' });
    const status = within(foldersDialog).getByRole('status');
    expect(status.textContent).toBe('Scanning… 1 file');
    fireEvent.mouseEnter(status.parentElement!);
    expect(within(foldersDialog).getByRole('tooltip').textContent).toBe('DJI_0010.MP4');
    expect(screen.getAllByRole('button', { name: 'Cancel scan' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel scan' }));
    expect(bridge.cancelArchiveScan).toHaveBeenCalledTimes(1);

    emitProgress({ phase: 'canceled', scanned: 1, status: 'canceled' });
    const folders = screen.getByRole('dialog', { name: 'Watched folders' });
    expect(within(folders).getByRole('status').textContent).toBe('Scan canceled.');
    fireEvent.click(within(folders).getByRole('button', { name: 'Rescan' }));
    expect(bridge.scanArchive).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Added' }));
    await waitFor(() => expect(bridge.removeArchiveRoot).toHaveBeenCalledWith('E:\\Drone\\Added'));
  });

  it('renders the master map region and supports keyboard clip navigation and style switching', async () => {
    const twoOnlineQuery: ArchiveQueryResult = {
      totalCount: 2,
      offlineCount: 0,
      flights: [
        {
          flightId: 'flight-1',
          clips: [
            SAMPLE_QUERY.flights[0].clips[0],
            {
              ...SAMPLE_QUERY.flights[0].clips[0],
              path: SAMPLE_OFFLINE_PATH,
            },
          ],
        },
      ],
    };
    const { bridge } = installArchiveBridge({
      initialRoots: ['E:\\Drone\\Flights'],
      queryResult: twoOnlineQuery,
    });
    render(<Page />);

    await screen.findByRole('region', { name: 'Archive flight map' });
    await expandFirstFlight();
    const firstClip = screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' });
    const secondClip = screen.getByRole('button', { name: 'Open DJI_0002.MP4 in Review' });

    act(() => {
      firstClip.focus();
    });
    expect(firstClip.getAttribute('data-selected')).toBe('true');

    fireEvent.keyDown(firstClip, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(secondClip);
    expect(secondClip.getAttribute('data-selected')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Map style' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Topographic' }));
    expect(bridge.saveSettings).toHaveBeenCalledWith(expect.objectContaining({ style: 'topo' }));
  });

  it('marks offline watched folders and gates missing-clip pruning behind confirmation', async () => {
    const offlineRoot = 'F:\\DroneSD';
    const offlineOnlyQuery: ArchiveQueryResult = {
      totalCount: 2,
      offlineCount: 1,
      offlineRoots: [offlineRoot],
      flights: [
        {
          flightId: 'flight-1',
          clips: [
            SAMPLE_QUERY.flights[0].clips[0],
            {
              ...SAMPLE_QUERY.flights[0].clips[1],
              path: 'F:\\DroneSD\\DJI_0002.MP4',
            },
          ],
        },
      ],
    };
    const { bridge } = installArchiveBridge({
      initialRoots: ['E:\\Drone\\Flights', offlineRoot],
      queryResult: offlineOnlyQuery,
      pruneResult: { ok: true, removed: 1 },
    });
    render(<Page />);

    const toggleFolders = await screen.findByRole('button', { name: 'Folders · 2' });
    fireEvent.click(toggleFolders);
    await waitFor(() => expect(screen.getByText('DroneSD')).toBeTruthy());
    const offlineFolderRow = screen.getByText('DroneSD').closest('li') as HTMLElement;
    expect(offlineFolderRow.className).toContain('archive-folder-row-offline');
    expect(within(offlineFolderRow).getByText('Offline')).toBeTruthy();
    expect(within(offlineFolderRow).getByRole<HTMLButtonElement>('button', { name: 'Remove DroneSD' }).disabled).toBe(false);

    const pruneTrigger = screen.getByRole<HTMLButtonElement>('button', { name: 'Remove offline entries…' });
    await waitFor(() => expect(pruneTrigger.disabled).toBe(false));
    fireEvent.click(pruneTrigger);

    const dialog = screen.getByRole('dialog', { name: 'Remove offline entries?' });
    expect(within(dialog).getByText(/Remove 1 offline recording from the archive index\./)).toBeTruthy();

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Remove offline entries?' })).toBeNull();
    expect(bridge.pruneArchiveOffline).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Remove offline entries…' }));
    const reopenedDialog = screen.getByRole('dialog', { name: 'Remove offline entries?' });
    bridge.queryArchive.mockResolvedValueOnce({
      totalCount: 1,
      offlineCount: 0,
      flights: [
        {
          flightId: 'flight-1',
          clips: [SAMPLE_QUERY.flights[0].clips[0]],
        },
      ],
    });
    let finishPrune!: (result: ArchivePruneOfflineResult) => void;
    bridge.pruneArchiveOffline.mockImplementationOnce(() => new Promise((resolve) => {
      finishPrune = resolve;
    }));
    fireEvent.click(within(reopenedDialog).getByRole('button', { name: 'Remove 1 entry' }));
    fireEvent.keyDown(reopenedDialog, { key: 'Escape' });
    fireEvent.keyDown(reopenedDialog, { key: 'o', ctrlKey: true });
    expect(screen.getByRole('dialog', { name: 'Remove offline entries?' })).toBe(reopenedDialog);
    expect(bridge.pickRecording).not.toHaveBeenCalled();
    expect(bridge.pruneArchiveOffline).toHaveBeenCalledTimes(1);
    await act(async () => finishPrune({ ok: true, removed: 1 }));
    await waitFor(() => expect(screen.getByText('Removed 1 missing recording from the archive.')).toBeTruthy());
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Remove offline entries…' }).disabled).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'Watched folders' }));
  });

  it('queries point matches from ground click, opens clip at seekSec, and preserves point state across switches', async () => {
    const pointHits: ArchiveNearHit[] = [
      {
        clip: SAMPLE_QUERY.flights[0].clips[0],
        tSec: 2,
        distanceM: 0,
        matchType: 'gaze',
      },
      {
        clip: SAMPLE_QUERY.flights[0].clips[1],
        tSec: 4,
        distanceM: 15,
        matchType: 'track',
      },
    ];
    const { bridge } = installArchiveBridge({
      initialRoots: ['E:\\Drone\\Flights'],
      pointHits,
    });
    render(<Page />);

    const whatFilmedBtn = await screen.findByRole('button', { name: 'What filmed here?' });
    fireEvent.click(whatFilmedBtn);
    expect(whatFilmedBtn.getAttribute('aria-pressed')).toBe('true');

    await waitFor(() => expect(workspaceLeafletMock.L.map).toHaveBeenCalledTimes(1));
    act(() => {
      workspaceLeafletMock.triggerMap('click', { latlng: { lat: 46.601, lng: 14.201 } });
    });

    await waitFor(() =>
      expect(bridge.findArchiveAtPoint).toHaveBeenCalledWith(
        { lat: 46.601, lon: 14.201 },
        expect.any(Number),
        true,
      ),
    );

    const popover = await screen.findByRole('region', { name: 'Recordings at selected point' });
    expect(within(popover).getByText('Camera view')).toBeTruthy();
    expect(within(popover).getByText('Track')).toBeTruthy();
    expect(within(popover).getByText('Offline')).toBeTruthy();
    const offlineBtn = within(popover).getByRole<HTMLButtonElement>('button', {
      name: 'DJI_0002.MP4 at 0:04 (offline)',
    });
    expect(offlineBtn.getAttribute('aria-disabled')).toBe('true');
    expect(offlineBtn.disabled).toBe(false);
    fireEvent.click(offlineBtn);
    expect(bridge.openArchiveClip).not.toHaveBeenCalled();

    fireEvent.click(
      within(popover).getByRole('button', { name: 'Open DJI_0001.MP4 at 0:02 in Review' }),
    );
    await waitFor(() => expect(document.querySelector('.pane-video video')).not.toBeNull());
    expect(bridge.openArchiveClip).toHaveBeenCalledWith({
      path: SAMPLE_CLIP_PATH,
      settings: expect.objectContaining({ zoom: 0 }),
      seekSec: 2,
    });
    // Opening a point-search result respects the current Camera view toggle (off by default).
    expect(screen.getByRole('button', { name: 'Camera view' }).getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByRole('button', { name: 'Expand flights pane' })).toBeTruthy();
  });

  it('shows non-blocking empty feedback for ground clicks with no matches and dismisses cleanly', async () => {
    const { bridge } = installArchiveBridge({
      initialRoots: ['E:\\Drone\\Flights'],
      pointHits: [],
    });
    render(<Page />);

    const whatFilmedBtn = await screen.findByRole('button', { name: 'What filmed here?' });
    fireEvent.click(whatFilmedBtn);

    await waitFor(() => expect(workspaceLeafletMock.L.map).toHaveBeenCalledTimes(1));
    act(() => {
      workspaceLeafletMock.triggerMap('click', { latlng: { lat: 46.62, lng: 14.22 } });
    });

    await waitFor(() => expect(bridge.findArchiveAtPoint).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('No recordings passed near or filmed this spot.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('region', { name: 'Recordings at selected point' })).toBeNull();
  });

  it('surfaces an error notice if findArchiveAtPoint fails', async () => {
    const { bridge } = installArchiveBridge({ initialRoots: ['E:\\Drone\\Flights'] });
    bridge.findArchiveAtPoint.mockRejectedValueOnce(new Error('archive query failed'));
    render(<Page />);

    fireEvent.click(await screen.findByRole('button', { name: 'What filmed here?' }));
    await waitFor(() => expect(workspaceLeafletMock.L.map).toHaveBeenCalledTimes(1));
    act(() => {
      workspaceLeafletMock.triggerMap('click', { latlng: { lat: 46.62, lng: 14.22 } });
    });

    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy());
    expect(screen.queryByRole('region', { name: 'Recordings at selected point' })).toBeNull();
  });

  it('renders lazy clip posters with error fallback and wires Reveal in folder', async () => {
    const { bridge } = installArchiveBridge({ initialRoots: ['E:\\Drone\\Flights'] });
    render(<Page />);

    const disclosure = await screen.findByRole('button', { name: 'Show recordings for DJI_0001.MP4' });
    const img = disclosure.querySelector<HTMLImageElement>('img');
    expect(img).not.toBeNull();
    expect(img!.getAttribute('loading')).toBe('lazy');
    expect(img!.getAttribute('src')).toBe(`app://bundle/archive/poster/${SAMPLE_POSTER_ID}`);

    fireEvent.error(img!);
    expect(disclosure.querySelector('img')).toBeNull();
    expect(disclosure.querySelector('.archive-clip-poster svg')).not.toBeNull();

    await expandFirstFlight();
    const revealOnline = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Reveal DJI_0001.MP4 in folder',
    });
    const revealOffline = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Reveal DJI_0002.MP4 in folder',
    });
    expect(revealOnline.disabled).toBe(false);
    expect(revealOffline.disabled).toBe(true);

    fireEvent.click(revealOnline);
    await waitFor(() => expect(bridge.revealArchiveClip).toHaveBeenCalledWith(SAMPLE_CLIP_PATH));
  });

  it('ignores a quick sweep, then loads and loops a summary preview until pointer leave', async () => {
    installPreviewArchiveBridge();
    render(<Page />);
    const button = await screen.findByRole('button', { name: 'Show recordings for DJI_0001.MP4' });
    const summary = button.parentElement!;
    const thumbnail = previewThumbnail(button);
    const poster = thumbnail.querySelector('.archive-clip-poster-img');
    vi.useFakeTimers();

    fireEvent.pointerOver(summary);
    advancePreview(299);
    expect(previewImage(thumbnail)).toBeNull();
    fireEvent.pointerOut(summary);
    advancePreview(500);
    expect(thumbnail.dataset['previewState']).toBe('idle');
    expect(previewImage(thumbnail)).toBeNull();

    fireEvent.pointerOver(summary);
    advancePreview(300);
    const strip = previewImage(thumbnail)!;
    expect(strip.getAttribute('src')).toBe(`app://bundle/archive-previews/${SAMPLE_POSTER_ID}.jpg`);
    expect(strip.hidden).toBe(true);
    expect(thumbnail.dataset['previewState']).toBe('loading');
    expect(thumbnail.contains(poster)).toBe(true);

    fireEvent.load(strip);
    expect(strip.hidden).toBe(false);
    expect(thumbnail.dataset['previewState']).toBe('playing');
    expect(thumbnail.dataset['previewFrame']).toBe('0');
    advancePreview(400);
    expect(thumbnail.dataset['previewFrame']).toBe('1');
    expect(strip.style.transform).toBe('translateX(-12.5%)');
    advancePreview(6 * 400);
    expect(thumbnail.dataset['previewFrame']).toBe('7');
    advancePreview(400);
    expect(thumbnail.dataset['previewFrame']).toBe('0');

    fireEvent.pointerOut(summary);
    advancePreview(400);
    expect(thumbnail.dataset['previewState']).toBe('idle');
    expect(previewImage(thumbnail)).toBeNull();
    expect(thumbnail.querySelector('.archive-clip-poster-img')).toBe(poster);
  });

  it('starts preview on keyboard focus and stops on blur, independently for summary and row', async () => {
    installPreviewArchiveBridge();
    render(<Page />);
    await expandFirstFlight();
    const summary = screen.getByRole('button', { name: 'Show recordings for DJI_0001.MP4' });
    const row = screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' });
    vi.useFakeTimers();

    act(() => summary.focus());
    advancePreview(300);
    fireEvent.load(previewImage(summary)!);
    expect(previewThumbnail(summary).dataset['previewState']).toBe('playing');
    act(() => row.focus());
    expect(previewImage(summary)).toBeNull();
    advancePreview(300);
    fireEvent.load(previewImage(row)!);
    expect(previewThumbnail(row).dataset['previewState']).toBe('playing');
    expect(previewImage(summary)).toBeNull();
    act(() => row.blur());
    expect(previewImage(row)).toBeNull();

    act(() => row.focus());
    advancePreview(299);
    act(() => row.blur());
    advancePreview(300);
    expect(previewImage(row)).toBeNull();

    fireEvent.pointerOver(row);
    advancePreview(300);
    expect(previewImage(row)).not.toBeNull();
    expect(previewImage(summary)).toBeNull();
  });

  it('includes focusable offline recording rows in arrow navigation', async () => {
    installPreviewArchiveBridge();
    render(<Page />);
    await expandFirstFlight();
    const online = screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' });
    const offline = screen.getByRole('button', { name: 'DJI_0002.MP4 (offline)' }).parentElement!;
    const summary = screen.getByRole('button', { name: /Show recordings for/ });

    act(() => online.focus());
    fireEvent.keyDown(online, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(offline);
    fireEvent.keyDown(offline, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(online);
    fireEvent.keyDown(online, { key: 'ArrowDown' });
    fireEvent.keyDown(offline, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(summary);
  });

  it('previews an offline row even if its poster failed and keeps the static thumbnail if the strip is missing', async () => {
    installPreviewArchiveBridge();
    render(<Page />);
    await expandFirstFlight();
    const button = screen.getByRole('button', { name: 'DJI_0002.MP4 (offline)' });
    const row = button.parentElement!;
    const thumbnail = previewThumbnail(button);
    vi.useFakeTimers();

    fireEvent.pointerOver(button);
    advancePreview(300);
    fireEvent.error(previewImage(thumbnail)!);
    expect(thumbnail.dataset['previewState']).toBe('idle');
    expect(thumbnail.querySelector('.archive-clip-poster-img')).not.toBeNull();
    fireEvent.pointerOut(button);
    fireEvent.error(thumbnail.querySelector('.archive-clip-poster-img')!);
    expect(thumbnail.querySelector('svg')).not.toBeNull();
    act(() => row.focus());
    expect(document.activeElement).toBe(row);
    advancePreview(300);
    const strip = previewImage(thumbnail)!;
    expect(strip.getAttribute('src')).toBe(`app://bundle/archive-previews/${OFFLINE_PREVIEW_ID}.jpg`);
    fireEvent.load(strip);
    expect(thumbnail.dataset['previewState']).toBe('playing');
    act(() => row.blur());
    expect(previewImage(thumbnail)).toBeNull();
  });

  it('does not request previews under reduced motion and stops playing when the setting changes', async () => {
    const media = Object.assign(new EventTarget(), { matches: true });
    vi.stubGlobal('matchMedia', vi.fn(() => media));
    installPreviewArchiveBridge();
    render(<Page />);
    const button = await screen.findByRole('button', { name: 'Show recordings for DJI_0001.MP4' });
    vi.useFakeTimers();

    function changeMotion(matches: boolean): void {
      media.matches = matches;
      act(() => { media.dispatchEvent(Object.assign(new Event('change'), { matches })); });
    }

    fireEvent.pointerOver(button);
    advancePreview(1000);
    expect(previewImage(button)).toBeNull();
    fireEvent.pointerOut(button);
    changeMotion(false);
    fireEvent.pointerOver(button);
    advancePreview(300);
    fireEvent.load(previewImage(button)!);
    expect(previewThumbnail(button).dataset['previewState']).toBe('playing');
    changeMotion(true);
    expect(previewImage(button)).toBeNull();
    expect(previewThumbnail(button).dataset['previewState']).toBe('idle');
  });

  it('summarizes a flight using the first filename and all clip totals', async () => {
    const [first, second] = SAMPLE_QUERY.flights[0].clips;
    const longName = 'DJI_0001_a_long_first_recording_filename_0001.MP4';
    installArchiveBridge({
      initialRoots: [SAMPLE_ROOT],
      queryResult: {
        ...SAMPLE_QUERY,
        flights: [{
          flightId: 'flight',
          clips: [
            { ...first, path: longName, posterId: undefined },
            { ...second, posterId: SAMPLE_POSTER_ID, telemetry: { ...first.telemetry!, trackDistanceM: 230 } },
          ],
        }, {
          flightId: 'no-gps',
          clips: [{ ...second, availability: 'online' }],
        }],
      },
    });
    render(<Page />);

    const card = await screen.findByRole('button', {
      name: 'Show recordings for ' + longName, description: /0:08.*350 m.*GPS track/,
    });
    const details = card.querySelector('.archive-flight-details')!;
    expect([...details.children].map((child) => child.classList[0])).toEqual([
      'archive-flight-title', 'archive-flight-meta-row',
    ]);
    expect(details.querySelector('.archive-flight-title')?.textContent).toBe(longName);
    const prefix = details.querySelector('.archive-flight-name-prefix');
    expect(prefix?.nextElementSibling?.textContent).toBe('0001.MP4');
    expect(details.querySelector('.archive-flight-title')?.getAttribute('title')).toBe(longName);
    expect(details.querySelector('.archive-flight-date')).toBeNull();
    expect(details.querySelector('.archive-flight-meta')?.textContent).toBe('0:08 · 350 m');
    expect(details.querySelector('.lucide-locate-fixed')).not.toBeNull();
    expect(within(card).queryByText('GPS track')).toBeNull();
    expect(card.querySelector('img')?.getAttribute('src')).toBe('app://bundle/archive/poster/' + SAMPLE_POSTER_ID);

    const noGps = screen.getByRole('button', { name: 'Open DJI_0002.MP4 in Review', description: /0:05.*No GPS/ });
    expect(noGps.querySelector('.archive-flight-meta')?.textContent).toBe('0:05 · No GPS');
    expect(noGps.querySelector('.lucide-locate-off')).not.toBeNull();
    expect(within(noGps).getByText('No GPS')).toBeTruthy();
  });

  it('opens a single clip directly from its flight card without a reveal icon', async () => {
    const { bridge } = installArchiveBridge({
      initialRoots: ['E:\\Drone\\Flights'],
      queryResult: {
        flights: [{ flightId: 'solo', clips: [SAMPLE_QUERY.flights[0].clips[0]] }],
        totalCount: 1,
        offlineCount: 0,
      },
    });
    render(<Page />);

    const card = await screen.findByRole('button', { name: 'Open DJI_0001.MP4 in Review' });
    expect(card.getAttribute('aria-expanded')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reveal DJI_0001.MP4 in folder' })).toBeNull();
    expect(card.querySelector('.archive-flight-title')?.getAttribute('title')).toBe('DJI_0001.MP4');
    expect(screen.getByRole('button', { name: 'Edit tags for DJI_0001.MP4' })).toBeTruthy();
    fireEvent.focus(card);
    expect(card.getAttribute('data-selected')).toBe('true');
    expect(card.querySelector('.lucide-check')).toBeNull();
    fireEvent.click(card);
    await waitFor(() => expect(bridge.openArchiveClip).toHaveBeenCalledWith(
      expect.objectContaining({ path: SAMPLE_CLIP_PATH }),
    ));
  });

  it('keeps the filter rail above the scroll area and combines inclusive whole-flight duration and GPS filters', async () => {
    const [mixed, noGps] = SAMPLE_QUERY.flights[0].clips;
    const shortPath = 'SHORT.MP4';
    const longPath = 'LONG.MP4';
    const queryResult = {
      totalCount: 4,
      offlineCount: 1,
      flights: [
        SAMPLE_QUERY.flights[0],
        { flightId: 'short', clips: [{ ...noGps, path: shortPath, availability: 'online' as const }] },
        { flightId: 'long', clips: [{ ...mixed, path: longPath, video: { ...mixed.video!, durationSec: 12 } }] },
      ],
    };
    const { bridge } = installArchiveBridge({ initialRoots: [SAMPLE_ROOT], queryResult });
    const { container } = render(<Page />);
    await expandFirstFlight();

    const queryCount = bridge.queryArchive.mock.calls.length;
    const toggle = screen.getByRole('button', { name: 'Filters' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(toggle.querySelector('svg.lucide-funnel')).not.toBeNull();

    const rail = screen.getByRole('region', { name: 'Archive filters' });
    expect(rail.nextElementSibling?.classList.contains('archive-list-scroll')).toBe(true);
    expect(container.querySelector('.archive-index-status')).toBeNull();

    fireEvent.mouseEnter(screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }));
    const min = within(rail).getByRole('slider', { name: 'Minimum flight duration' });
    const max = within(rail).getByRole('slider', { name: 'Maximum flight duration' });
    const gps = within(rail).getByRole('combobox', { name: 'GPS' });
    fireEvent.change(min, { target: { value: '8' } });
    fireEvent.change(max, { target: { value: '8' } });
    fireEvent.change(gps, { target: { value: 'yes' } });

    expect(within(toggle).getByText('2')).toBeTruthy();
    expect(max.getAttribute('max')).toBe('12');
    expect(screen.getByText('2 recordings')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Open (SHORT|LONG)/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }).getAttribute('data-selected')).toBe('true');

    fireEvent.change(gps, { target: { value: 'no' } });
    expect(screen.getByText('No flights match your filters.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open DJI_0001.MP4 in Review' })).toBeNull();

    const clear = within(rail).getByRole<HTMLButtonElement>('button', { name: 'Clear all' });
    fireEvent.click(clear);
    expect(clear.disabled).toBe(true);
    expect(screen.getByText('4 recordings')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }).getAttribute('data-selected')).toBe('true');
    expect(bridge.queryArchive.mock.calls).toHaveLength(queryCount);
  });

  it('exports the archive via the export modal with format, redaction, gaze, and offline options', async () => {
    const { bridge } = installArchiveBridge({ initialRoots: ['E:\\Drone\\Flights'] });
    render(<Page />);

    await expandFirstFlight();
    fireEvent.click(screen.getByRole('button', { name: 'Export archive…' }));

    const dialog = screen.getByRole('dialog', { name: 'Export archive' });
    fireEvent.change(within(dialog).getByLabelText('Format'), { target: { value: 'html' } });
    fireEvent.click(within(dialog).getByLabelText('Offline map (no online basemaps)'));
    fireEvent.click(within(dialog).getByLabelText('Redact launch area'));
    fireEvent.change(within(dialog).getByLabelText('Radius'), { target: { value: '300' } });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Export…' }));
    await waitFor(() => expect(bridge.pickArchiveExportOutput).toHaveBeenCalledWith('html'));
    await waitFor(() =>
      expect(bridge.exportArchive).toHaveBeenCalledWith({
        outPath: 'E:\\Drone\\archive.html',
        format: 'html',
        redactLaunchM: 300,
        includeGaze: false,
        offline: true,
      }),
    );

    await screen.findByText('Archive exported.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Reveal in folder' }));
    await waitFor(() =>
      expect(bridge.revealExportOutput).toHaveBeenCalledWith({ out: 'E:\\Drone\\archive.html' }),
    );
  });

  it('does not offer archive export when no filenames match', async () => {
    const { bridge } = installArchiveBridge({ initialRoots: [SAMPLE_ROOT] });
    render(<Page />);

    await expandFirstFlight();
    fireEvent.change(screen.getByRole('combobox', { name: 'Search filenames or tags' }), { target: { value: 'missing' } });
    expect(screen.getByText('No filenames match your search.')).toBeTruthy();
    const exportButton = screen.getByRole('button', { name: 'Export filtered recordings…' });
    expect(exportButton.getAttribute('aria-disabled')).toBe('true');
    expect(exportButton.getAttribute('title')).toBe('No recordings match the filters.');
    fireEvent.click(exportButton);
    expect(screen.queryByRole('dialog', { name: 'Export archive' })).toBeNull();
    expect(bridge.pickArchiveExportOutput).not.toHaveBeenCalled();
  });

  it('explains that archive export waits for a running scan', async () => {
    const { bridge, emitProgress } = installArchiveBridge({ initialRoots: [SAMPLE_ROOT] });
    render(<Page />);

    await expandFirstFlight();
    const exportButton = screen.getByRole('button', { name: 'Export archive…' });
    expect(exportButton.getAttribute('aria-disabled')).toBeNull();
    emitProgress({ phase: 'scanning', scanned: 1, currentPath: SAMPLE_CLIP_PATH, status: 'running' });
    expect(exportButton.getAttribute('aria-disabled')).toBe('true');
    expect(exportButton.getAttribute('title')).toBe('Wait for the scan to finish.');
    fireEvent.click(exportButton);
    expect(screen.queryByRole('dialog', { name: 'Export archive' })).toBeNull();
    expect(bridge.pickArchiveExportOutput).not.toHaveBeenCalled();
  });

  it('explains that an empty archive has nothing to export', async () => {
    const { bridge } = installArchiveBridge({
      initialRoots: [SAMPLE_ROOT],
      queryResult: { flights: [], totalCount: 0, offlineCount: 0 },
    });
    render(<Page />);

    await waitFor(() => expect(bridge.queryArchive).toHaveBeenCalled());
    const exportButton = screen.getByRole('button', { name: 'Export archive…' });
    expect(exportButton.getAttribute('aria-disabled')).toBe('true');
    expect(exportButton.getAttribute('title')).toBe('No recordings to export.');
  });

  it('explains that structured filters matching no flights leave nothing to export', async () => {
    const [withGps] = SAMPLE_QUERY.flights[0].clips;
    installArchiveBridge({
      initialRoots: [SAMPLE_ROOT],
      queryResult: { ...SAMPLE_QUERY, flights: [{ flightId: 'with-gps', clips: [withGps] }] },
    });
    render(<Page />);

    await screen.findByRole('button', { name: 'Open DJI_0001.MP4 in Review' });
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'GPS' }), { target: { value: 'no' } });
    const exportButton = screen.getByRole('button', { name: 'Export filtered recordings…' });
    expect(exportButton.getAttribute('aria-disabled')).toBe('true');
    expect(exportButton.getAttribute('title')).toBe('No recordings match the filters.');
  });

  it('exports the intersection of filename search and structured filters', async () => {
    const [withGps, withoutGps] = SAMPLE_QUERY.flights[0].clips;
    const queryResult = {
      ...SAMPLE_QUERY,
      flights: [
        { flightId: 'with-gps', clips: [withGps] },
        { flightId: 'without-gps', clips: [withoutGps] },
      ],
    };
    const { bridge } = installArchiveBridge({ initialRoots: [SAMPLE_ROOT], queryResult });
    render(<Page />);

    await screen.findByRole('button', { name: 'Open DJI_0001.MP4 in Review' });
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'GPS' }), { target: { value: 'yes' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Search filenames or tags' }), { target: { value: 'DJI_0001' } });
    fireEvent.click(screen.getByRole('button', { name: 'Export filtered recordings…' }));

    const dialog = screen.getByRole('dialog', { name: 'Export archive' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Export…' }));
    await waitFor(() => expect(bridge.exportArchive).toHaveBeenCalledWith(expect.objectContaining({
      flightIds: ['with-gps'],
      clipPaths: [withGps.path],
    })));
  });

  it('keeps filename search live, then picks tags by keyboard and mouse as intersecting filters', async () => {
    const [first, second] = SAMPLE_QUERY.flights[0].clips;
    installArchiveBridge({
      initialRoots: [SAMPLE_ROOT],
      queryResult: {
        totalCount: 3,
        offlineCount: 0,
        flights: [
          { flightId: 'both', clips: [{ ...first, tags: ['Castle', 'Älms'] }] },
          { flightId: 'one', clips: [{ ...second, path: 'Castle-pass.MP4', availability: 'online', tags: ['Castle'] }] },
          { flightId: 'filename', clips: [{ ...first, path: 'Castle-only.MP4', tags: [] }] },
        ],
      },
    });
    render(<Page />);

    const search = screen.getByRole<HTMLInputElement>('combobox', { name: 'Search filenames or tags' });
    await screen.findByRole('button', { name: 'Open Castle-only.MP4 in Review' });
    fireEvent.change(search, { target: { value: 'cas' } });
    const castle = screen.getByRole('option', { name: 'Castle 2 recordings' });
    expect(screen.getByRole('button', { name: 'Open Castle-only.MP4 in Review' })).toBeTruthy();
    expect(search.getAttribute('aria-expanded')).toBe('true');

    fireEvent.keyDown(search, { key: 'ArrowDown' });
    expect(search.getAttribute('aria-activedescendant')).toBe(castle.id);
    fireEvent.keyDown(search, { key: 'Escape' });
    expect(screen.queryByRole('listbox', { name: 'Suggested tags' })).toBeNull();
    expect(search.value).toBe('cas');
    fireEvent.keyDown(search, { key: 'ArrowUp' });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(search.value).toBe('');
    expect(screen.getByRole('button', { name: 'Clear tag filter: Castle' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open Castle-only.MP4 in Review' })).toBeNull();

    fireEvent.change(search, { target: { value: 'äl' } });
    fireEvent.click(screen.getByRole('option', { name: 'Älms 1 recording' }));
    expect(search.value).toBe('');
    expect(screen.getByRole('button', { name: 'Clear tag filter: Älms' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open Castle-pass.MP4 in Review' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Clear tag filter: Älms' }));
    expect(screen.getByRole('button', { name: 'Open Castle-pass.MP4 in Review' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open Castle-only.MP4 in Review' })).toBeNull();
  });

  it('exports only the tagged recording when a flight contains tagged and untagged clips', async () => {
    const [first, second] = SAMPLE_QUERY.flights[0].clips;
    const { bridge } = installArchiveBridge({
      initialRoots: [SAMPLE_ROOT],
      queryResult: {
        ...SAMPLE_QUERY,
        flights: [{ flightId: 'mixed', clips: [{ ...first, tags: ['Castle'] }, second] }],
      },
    });
    render(<Page />);

    fireEvent.click(await screen.findByRole('button', { name: 'Filter by tag: Castle' }));
    fireEvent.click(screen.getByRole('button', { name: 'Export filtered recordings…' }));
    const dialog = screen.getByRole('dialog', { name: 'Export archive' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Export…' }));
    await waitFor(() => expect(bridge.exportArchive).toHaveBeenCalledWith(expect.objectContaining({
      clipPaths: [first.path],
    })));
  });

  it('disables archive export when an exact tag matches none of the remaining flights', async () => {
    const [withGps, withoutGps] = SAMPLE_QUERY.flights[0].clips;
    installArchiveBridge({
      initialRoots: [SAMPLE_ROOT],
      queryResult: {
        ...SAMPLE_QUERY,
        flights: [
          { flightId: 'with-gps', clips: [{ ...withGps, tags: ['Castle'] }] },
          { flightId: 'without-gps', clips: [withoutGps] },
        ],
      },
    });
    render(<Page />);

    fireEvent.click(await screen.findByRole('button', { name: 'Filter by tag: Castle' }));
    const exportButton = screen.getByRole('button', { name: 'Export filtered recordings…' });
    expect(exportButton.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'GPS' }), { target: { value: 'no' } });
    expect(screen.getByRole('button', { name: 'Clear tag filter: Castle' })).toBeTruthy();
    expect(exportButton.getAttribute('aria-disabled')).toBe('true');
  });

  it('exports only the matching recording within a flight when filename search and tag chips are active', async () => {
    const [first, second] = SAMPLE_QUERY.flights[0].clips;
    const { bridge } = installArchiveBridge({
      initialRoots: [SAMPLE_ROOT],
      queryResult: {
        ...SAMPLE_QUERY,
        flights: [{
          flightId: 'mixed',
          clips: [{ ...first, tags: ['Castle', 'Evening'] }, { ...second, tags: ['Castle'] }],
        }],
      },
    });
    render(<Page />);

    fireEvent.click(await screen.findByRole('button', { name: 'Filter by tag: Castle' }));
    fireEvent.click(screen.getByRole('button', { name: 'Filter by tag: Evening' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Search filenames or tags' }), {
      target: { value: 'DJI_0002' },
    });
    expect(screen.getByText('No recordings match your search.')).toBeTruthy();
    const exportButton = screen.getByRole('button', { name: 'Export filtered recordings…' });
    expect(exportButton.getAttribute('aria-disabled')).toBe('true');
    fireEvent.change(screen.getByRole('combobox', { name: 'Search filenames or tags' }), {
      target: { value: 'DJI_0001' },
    });
    expect(exportButton.getAttribute('aria-disabled')).toBeNull();
    fireEvent.click(exportButton);
    const dialog = screen.getByRole('dialog', { name: 'Export archive' });
    expect(within(dialog).getByText('Exports the recordings matching the active filters.')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Export…' }));
    await waitFor(() => expect(bridge.exportArchive).toHaveBeenCalledWith(expect.objectContaining({
      clipPaths: [first.path],
    })));
  });

  it('keeps the selected clip and filters when opening a point-search match in Review', async () => {
    const pointHits: ArchiveNearHit[] = [
      {
        clip: SAMPLE_QUERY.flights[0].clips[0],
        tSec: 12,
        distanceM: 18,
        matchType: 'track',
      },
    ];
    const { bridge } = installArchiveBridge({
      initialRoots: ['E:\\Drone\\Flights'],
      pointHits,
    });
    const initialQuery = Promise.withResolvers<ArchiveQueryResult>();
    bridge.queryArchive.mockReturnValueOnce(initialQuery.promise);
    render(<Page />);

    await waitFor(() => expect(workspaceLeafletMock.L.map).toHaveBeenCalledTimes(1));
    expect(workspaceLeafletMock.fakeMap.fitBounds).not.toHaveBeenCalled();

    await act(async () => initialQuery.resolve(SAMPLE_QUERY));
    await waitFor(() => expect(workspaceLeafletMock.fakeMap.fitBounds).toHaveBeenCalledTimes(1));

    const filterToggle = screen.getByRole('button', { name: 'Filters' });
    fireEvent.click(filterToggle);
    expect(filterToggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('region', { name: 'Archive filters' })).toBeTruthy();

    await expandFirstFlight();
    const clipButton = screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' });
    fireEvent.focus(clipButton);
    expect(clipButton.getAttribute('data-selected')).toBe('true');

    workspaceLeafletMock.setViewState({ lat: 46.609, lng: 14.209 }, 16);
    act(() => {
      workspaceLeafletMock.triggerMap('moveend');
    });

    fireEvent.click(screen.getByRole('button', { name: 'What filmed here?' }));
    act(() => {
      workspaceLeafletMock.triggerMap('click', { latlng: { lat: 46.602, lng: 14.202 } });
    });

    const popover = await screen.findByRole('region', { name: 'Recordings at selected point' });
    expect(within(popover).getByText('Track')).toBeTruthy();
    fireEvent.click(
      within(popover).getByRole('button', { name: 'Open DJI_0001.MP4 at 0:12 in Review' }),
    );
    await waitFor(() => expect(document.querySelector('.pane-video video')).not.toBeNull());
    expect(bridge.openArchiveClip).toHaveBeenCalledWith({
      path: SAMPLE_CLIP_PATH,
      settings: expect.objectContaining({ zoom: 0 }),
      seekSec: 12,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Expand flights pane' }));
    expect(
      screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }).getAttribute('data-selected'),
    ).toBe('true');
    expect(screen.getByRole('button', { name: 'Filters' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('region', { name: 'Archive filters' })).toBeTruthy();
  });

  it('keeps folders in their own dialog and shows the collapsed flight summary', async () => {
    installArchiveBridge({ initialRoots: ['E:\\Drone\\Flights'] });
    render(<Page />);

    const toggle = await screen.findByRole('button', { name: 'Folders · 1' });
    expect(screen.queryByRole('dialog', { name: 'Watched folders' })).toBeNull();
    expect(screen.queryByText('Archive index')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove Flights' })).toBeNull();
    expect(screen.getByText('0:08')).toBeTruthy();

    fireEvent.click(toggle);
    expect(screen.getByRole('dialog', { name: 'Watched folders' })).toBeTruthy();
    expect(screen.getByText('E:\\Drone\\Flights')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove Flights' })).toBeTruthy();
  });

  it('keeps workspace shortcuts out of the Folders dialog and restores focus on Escape', async () => {
    const { bridge } = installArchiveBridge({ initialRoots: ['E:\\Drone\\Flights'] });
    render(<Page />);
    const opener = await screen.findByRole('button', { name: 'Folders · 1' });
    opener.focus();
    fireEvent.click(opener);
    const folders = screen.getByRole('dialog', { name: 'Watched folders' });

    fireEvent.keyDown(folders, { key: 'f', altKey: true });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(folders);
    fireEvent.keyDown(folders, { key: 'o', ctrlKey: true });
    expect(bridge.pickRecording).not.toHaveBeenCalled();

    fireEvent.keyDown(folders, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Watched folders' })).toBeNull();
    expect(document.activeElement).toBe(opener);
    fireEvent.keyDown(opener, { key: 'o', ctrlKey: true });
    expect(bridge.pickRecording).toHaveBeenCalledTimes(1);
  });

  it('clears selectedClipPath only when its watched folder is removed', async () => {
    const { bridge } = installArchiveBridge({
      initialRoots: ['E:\\Drone\\Flights', 'F:\\Drone\\Other'],
    });
    render(<Page />);

    await expandFirstFlight();
    const clipButton = screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' });
    fireEvent.focus(clipButton);
    expect(clipButton.getAttribute('data-selected')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Folders · 2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Other' }));
    await waitFor(() => expect(bridge.removeArchiveRoot).toHaveBeenCalledWith('F:\\Drone\\Other'));
    expect(
      screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }).getAttribute('data-selected'),
    ).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Remove Flights' }));
    await waitFor(() => expect(bridge.removeArchiveRoot).toHaveBeenCalledWith('E:\\Drone\\Flights'));
    expect(
      screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }).getAttribute('data-selected'),
    ).toBeNull();
  });

  it('stops suggesting tags only used by recordings in a removed folder', async () => {
    const [first] = SAMPLE_QUERY.flights[0].clips;
    const otherRoot = 'F:\\Drone\\Other';
    const retained = { flightId: 'retained', clips: [{ ...first, tags: ['Castle'] }] };
    const { bridge } = installArchiveBridge({
      initialRoots: [SAMPLE_ROOT, otherRoot],
      queryResult: {
        totalCount: 2,
        offlineCount: 0,
        flights: [
          retained,
          { flightId: 'removed', clips: [{ ...first, path: `${otherRoot}\\ridge.mp4`, tags: ['Castle gardens'] }] },
        ],
      },
    });
    Object.assign(bridge, {
      archiveTagState: vi.fn(async () => ({ revision: 1, suggestions: ['Castle', 'Castle gardens'] })),
    });
    render(<Page />);

    await screen.findByRole('button', { name: 'Open ridge.mp4 in Review' });
    const search = screen.getByRole('combobox', { name: 'Search filenames or tags' });
    fireEvent.change(search, { target: { value: 'cas' } });
    expect(await screen.findByRole('option', { name: 'Castle gardens 1 recording' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Folders · 2' }));
    bridge.queryArchive.mockResolvedValue({ totalCount: 1, offlineCount: 0, flights: [retained] });
    const folders = screen.getByRole('dialog', { name: 'Watched folders' });
    fireEvent.click(within(folders).getByRole('button', { name: 'Remove Other' }));
    await waitFor(() => expect(bridge.removeArchiveRoot).toHaveBeenCalledWith(otherRoot));
    fireEvent.keyDown(folders, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('button', { name: 'Open ridge.mp4 in Review' })).toBeNull());
    fireEvent.change(search, { target: { value: 'cast' } });
    const options = within(screen.getByRole('listbox', { name: 'Suggested tags' }));
    expect(options.getByRole('option', { name: 'Castle 1 recording' })).toBeTruthy();
    expect(options.getAllByRole('option')).toHaveLength(1);
  });

  it('toggles the persistent sidepane and keeps it usable after a failed open', async () => {
    const { bridge } = installArchiveBridge({ initialRoots: ['E:\\Drone\\Flights'] });
    render(<Page />);

    await expandFirstFlight();
    const sidebar = document.querySelector('.archive-sidebar') as HTMLElement;
    const searchInput = screen.getByRole<HTMLInputElement>('combobox', { name: 'Search filenames or tags' });
    fireEvent.change(searchInput, { target: { value: 'DJI_0001' } });

    const collapseBtn = screen.getByRole('button', { name: 'Collapse flights pane' });
    expect(collapseBtn.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(collapseBtn);

    expect(sidebar.hidden).toBe(true);
    expect(sidebar.className).toContain('is-collapsed');
    expect(screen.getByRole('button', { name: 'Expand flights pane' }).getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('region', { name: 'Archive flight map' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Expand flights pane' }));
    expect(sidebar.hidden).toBe(false);
    expect(searchInput.value).toBe('DJI_0001');

    fireEvent.click(screen.getByRole('button', { name: 'Collapse flights pane' }));

    // Triggering a failed single-file open while collapsed still surfaces the error notice over the map.
    bridge.pickRecording.mockResolvedValueOnce({
      ok: false,
      code: 'NOT_READABLE_MP4',
      params: { name: 'bad.mp4' },
      detail: 'bad file',
    });
    fireEvent.keyDown(window, { key: 'o', ctrlKey: true });
    const alert = await screen.findByRole('alert');
    expect(alert.closest('.explorer-notices')).not.toBeNull();
    fireEvent.click(within(alert).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Expand flights pane' }));
    expect(sidebar.hidden).toBe(false);
    expect(searchInput.value).toBe('DJI_0001');

    // Opening a clip collapses the sidebar, but the toggle still works in Review.
    fireEvent.click(screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }));
    await waitFor(() => expect(document.querySelector('.pane-video video')).not.toBeNull());
    expect(sidebar.hidden).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Expand flights pane' }));
    expect(sidebar.hidden).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Collapse flights pane' }));
    expect(sidebar.hidden).toBe(true);
    expect(document.querySelector('.pane-video video')).not.toBeNull();
  });

  it('keeps player shortcuts working in player view including Picture in picture via P', async () => {
    installArchiveBridge({ initialRoots: ['E:\\Drone\\Flights'] });
    render(<Page />);

    await expandFirstFlight();
    fireEvent.click(screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }));
    await waitFor(() => expect(document.querySelector('.pane-video video')).not.toBeNull());

    const stage = document.querySelector('.stage') as HTMLElement;
    expect(stage.classList.contains('stage-overlay')).toBe(false);
    fireEvent.keyDown(window, { key: 'p' });
    expect(stage.classList.contains('stage-overlay')).toBe(true);
    fireEvent.keyDown(window, { key: 'p' });
    expect(stage.classList.contains('stage-overlay')).toBe(false);
  });

  it('suppresses player hotkeys while ArchiveExportModal or Folders is open without bypassing busy Escape protection', async () => {
    let resolveExport!: (ack: IpcAck) => void;
    const { bridge } = installArchiveBridge({ initialRoots: ['E:\\Drone\\Flights'] });
    bridge.exportArchive.mockImplementationOnce(
      () =>
        new Promise<IpcAck>((resolve) => {
          resolveExport = resolve;
        }),
    );
    render(<Page />);

    await expandFirstFlight();
    fireEvent.click(screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }));
    await waitFor(() => expect(document.querySelector('.pane-video video')).not.toBeNull());

    const stage = document.querySelector('.stage') as HTMLElement;
    const playButton = () => screen.getByRole('button', { name: 'Play' });
    expect(playButton()).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Expand flights pane' }));
    // Folders dialog open over player suppresses P and K.
    fireEvent.click(screen.getByRole('button', { name: 'Folders · 1' }));
    expect(screen.getByRole('dialog', { name: 'Watched folders' })).toBeTruthy();
    fireEvent.keyDown(window, { key: 'p' });
    fireEvent.keyDown(window, { key: 'k' });
    expect(stage.classList.contains('stage-overlay')).toBe(false);
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Watched folders' })).toBeNull();

    // ArchiveExportModal open over player suppresses P and K, and locks Escape while exporting.
    fireEvent.click(screen.getByRole('button', { name: 'Export archive…' }));
    const exportDialog = screen.getByRole('dialog', { name: 'Export archive' });
    fireEvent.keyDown(window, { key: 'p' });
    fireEvent.keyDown(window, { key: 'k' });
    expect(stage.classList.contains('stage-overlay')).toBe(false);
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();

    fireEvent.click(within(exportDialog).getByRole('button', { name: 'Export…' }));
    await waitFor(() => expect(bridge.exportArchive).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Export archive' })).toBeTruthy();

    await act(async () => {
      resolveExport({ ok: true });
    });
    await screen.findByText('Archive exported.');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Export archive' })).toBeNull();
  });

  it('surfaces archive.error outside the collapsed sidepane in both map and player views', async () => {
    const { bridge, emitProgress } = installArchiveBridge({ initialRoots: ['E:\\Drone\\Flights'] });
    render(<Page />);

    await screen.findByRole('button', { name: 'Show recordings for DJI_0001.MP4' });
    fireEvent.click(screen.getByRole('button', { name: 'Collapse flights pane' }));

    // Map view while collapsed: archive error surfaces in .explorer-notices.
    bridge.findArchiveAtPoint.mockRejectedValueOnce(new Error('map query failed'));
    fireEvent.click(screen.getByRole('button', { name: 'What filmed here?' }));
    act(() => {
      workspaceLeafletMock.triggerMap('click', { latlng: { lat: 46.62, lng: 14.22 } });
    });
    const mapAlert = await screen.findByRole('alert');
    expect(mapAlert.closest('.explorer-notices')).not.toBeNull();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    fireEvent.click(within(mapAlert).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();

    // Expand, then let opening a clip automatically collapse the sidepane.
    fireEvent.click(screen.getByRole('button', { name: 'Expand flights pane' }));
    await expandFirstFlight();
    fireEvent.click(screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }));
    await waitFor(() => expect(document.querySelector('.pane-video video')).not.toBeNull());

    // Player view while collapsed: archive error surfaces via PlayerPane notice (.player-notices).
    bridge.pickArchiveFolder.mockRejectedValueOnce(new Error('folder pick failed'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'File' }));
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Open folder…' }));
    const playerAlert = await screen.findByRole('alert');
    expect(playerAlert.closest('.player-notices')).not.toBeNull();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    fireEvent.click(within(playerAlert).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('alert')).toBeNull();

    emitProgress({ phase: 'scanning', scanned: 1, currentPath: SAMPLE_CLIP_PATH, status: 'running' });
    const playerScanLabel = screen.getByText('Scanning…');
    expect(playerScanLabel.closest('.player-notices')).not.toBeNull();
    expect(playerScanLabel.parentElement?.textContent).toBe('Scanning… 1 file');
    fireEvent.focus(playerScanLabel.closest('[tabindex="0"]')!);
    expect(screen.getByRole('tooltip').textContent).toBe('DJI_0001.MP4');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel scan' }));
    expect(bridge.cancelArchiveScan).toHaveBeenCalledTimes(1);

    bridge.pickRecording.mockResolvedValueOnce({
      ok: false,
      code: 'NOT_READABLE_MP4',
      params: { name: 'bad.mp4' },
      detail: 'bad file',
    });
    fireEvent.keyDown(window, { key: 'o', ctrlKey: true });
    expect((await screen.findByRole('alert')).closest('.player-notices')).not.toBeNull();
  });

  it('lists multiple watched folders in the Folders dialog', async () => {
    const otherRoot = 'F:\\Drone\\Other';
    installArchiveBridge({ initialRoots: [SAMPLE_ROOT, otherRoot] });
    render(<Page />);

    fireEvent.click(await screen.findByRole('button', { name: 'Folders · 2' }));
    const dialog = within(screen.getByRole('dialog', { name: 'Watched folders' }));
    expect(dialog.getByText(SAMPLE_ROOT)).toBeTruthy();
    expect(dialog.getByText(otherRoot)).toBeTruthy();
  });

  it('offers Add folder… and Rescan when a finished scan indexed no recordings', async () => {
    const { bridge } = installArchiveBridge({
      initialRoots: ['E:\\Drone\\Flights'],
      queryResult: { flights: [], totalCount: 0, offlineCount: 0 },
    });
    render(<Page />);

    const message = await screen.findByText(
      'No drone recordings found in your watched folders. Add another folder or rescan.',
    );
    const emptyState = within(message.closest('.archive-empty') as HTMLElement);
    fireEvent.click(emptyState.getByRole('button', { name: 'Add folder…' }));
    await waitFor(() => expect(bridge.pickArchiveFolder).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(bridge.scanArchive).toHaveBeenLastCalledWith(['E:\\Drone\\Added']));

    const scansBefore = bridge.scanArchive.mock.calls.length;
    const settled = await screen.findByText(
      'No drone recordings found in your watched folders. Add another folder or rescan.',
    );
    fireEvent.click(
      within(settled.closest('.archive-empty') as HTMLElement).getByRole('button', { name: 'Rescan' }),
    );
    await waitFor(() => expect(bridge.scanArchive).toHaveBeenCalledTimes(scansBefore + 1));
  });

  it('shows the single inline scan status instead of "no recordings" while the first scan runs', async () => {
    let finishScan: (result: ArchiveScanResult) => void = () => {};
    const { bridge } = installArchiveBridge({
      initialRoots: ['E:\\Drone\\Flights'],
      queryResult: { flights: [], totalCount: 0, offlineCount: 0 },
    });
    bridge.scanArchive.mockImplementationOnce(
      () => new Promise<ArchiveScanResult>((resolve) => { finishScan = resolve; }),
    );
    render(<Page />);

    expect(await screen.findByText('Scanning…')).toBeTruthy();
    expect(screen.getAllByText('Scanning…')).toHaveLength(1);
    expect(screen.queryByText(/No drone recordings found/)).toBeNull();
    expect(document.querySelector('.archive-empty')).toBeNull();

    await act(async () => {
      finishScan({ ok: true, scanned: 0 });
    });
    expect(
      await screen.findByText('No drone recordings found in your watched folders. Add another folder or rescan.'),
    ).toBeTruthy();
    expect(screen.queryByText('Scanning…')).toBeNull();
  });

  it('shows a known zero duration as 0:00', async () => {
    installArchiveBridge({
      initialRoots: ['E:\\Drone\\Flights'],
      queryResult: {
        totalCount: 1,
        offlineCount: 0,
        flights: [
          {
            flightId: 'flight-zero',
            clips: [
              {
                ...SAMPLE_QUERY.flights[0].clips[0],
                video: {
                  fps: { num: 30, den: 1, value: 30, str: '30' },
                  frames: 0,
                  width: 1920,
                  height: 1080,
                  durationSec: 0,
                },
              },
            ],
          },
        ],
      },
    });
    const { container } = render(<Page />);

    await screen.findByRole('button', { name: 'Open DJI_0001.MP4 in Review' });
    expect(container.querySelector('.archive-flight-meta')?.textContent).toBe('0:00 · 120 m');
  });

  it('groups and sorts flights by start date and searches filenames within the active Archive filters', async () => {
    const [first, second] = SAMPLE_QUERY.flights[0].clips;
    const older = {
      flightId: 'older',
      startMs: Date.parse('2026-01-01T23:58:00Z'),
      clips: [first, { ...second, cameraCreationTime: '2026-01-02T00:01:00Z' }],
    };
    const newer = { flightId: 'newer', clips: [{ ...first, path: 'DJI_0003.MP4', cameraCreationTime: '2026-01-03T12:00:00Z', telemetry: null, bbox: null, track: [] }] };
    const undated = { flightId: 'undated', clips: [{ ...first, path: 'DJI_0004.MP4', cameraCreationTime: null }] };
    const all = { flights: [newer, undated, older], totalCount: 4, offlineCount: 1 };
    const { bridge } = installArchiveBridge({ initialRoots: ['E:\\Drone\\Flights'], queryResult: all });
    const { container } = render(<Page />);

    await screen.findByRole('heading', { name: 'January 1, 2026' });
    const headings = () => [...container.querySelectorAll('.archive-date-heading')].map((heading) => heading.textContent);
    expect(headings()).toEqual(['January 1, 2026', 'January 3, 2026', 'Undated']);
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort flights' }), { target: { value: 'newest' } });
    expect(headings()).toEqual(['January 3, 2026', 'January 1, 2026', 'Undated']);

    const groupSelect = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Group flights' });
    expect(groupSelect.value).toBe('date');
    fireEvent.change(groupSelect, { target: { value: 'none' } });
    expect(headings()).toEqual([]);
    const ungroupedCards = [...container.querySelectorAll('.archive-flight-list > .archive-flight')];
    expect(ungroupedCards).toHaveLength(3);
    expect(ungroupedCards.map((el) => el.querySelector('.archive-flight-date')?.textContent)).toEqual([
      'January 3, 2026',
      'January 1, 2026',
      'Undated',
    ]);
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort flights' }), { target: { value: 'oldest' } });
    expect(
      [...container.querySelectorAll('.archive-flight-list > .archive-flight .archive-flight-date')].map(
        (el) => el.textContent,
      ),
    ).toEqual(['January 1, 2026', 'January 3, 2026', 'Undated']);
    fireEvent.change(groupSelect, { target: { value: 'date' } });
    expect(headings()).toEqual(['January 1, 2026', 'January 3, 2026', 'Undated']);
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort flights' }), { target: { value: 'newest' } });
    expect(headings()).toEqual(['January 3, 2026', 'January 1, 2026', 'Undated']);

    const search = screen.getByRole('combobox', { name: 'Search filenames or tags' });
    const queryCount = bridge.queryArchive.mock.calls.length;
    fireEvent.change(search, { target: { value: '  dji_0002.mp4  ' } });
    expect(screen.getByText('1 match out of 4')).toBeTruthy();
    expect(headings()).toEqual(['January 1, 2026']);
    expect(bridge.queryArchive.mock.calls).toHaveLength(queryCount);
    const card = screen.getByRole('button', { name: 'Show recordings for DJI_0001.MP4' });
    expect(card.querySelector('.archive-flight-title')?.textContent).toBe('DJI_0001.MP4');
    fireEvent.click(card);
    const rows = [...container.querySelectorAll('.archive-clip-row')];
    expect(rows.map((row) => row.getAttribute('data-archive-clip'))).toEqual([SAMPLE_CLIP_PATH, SAMPLE_OFFLINE_PATH]);
    const matchingRow = within(rows[1] as HTMLElement);
    expect(matchingRow.getByText('Match')).toBeTruthy();
    expect(matchingRow.getByText('DJI_0002.MP4').getAttribute('title')).toBe(SAMPLE_OFFLINE_PATH);

    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'GPS' }), { target: { value: 'no' } });
    await screen.findByText('No filenames match your search.');
    expect(screen.getByText('0 matches out of 1')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Export filtered recordings…' }).getAttribute('aria-disabled')).toBe('true');
  });

  it('expands a flight and scrolls to the clip selected from the map', async () => {
    const [first, second] = SAMPLE_QUERY.flights[0].clips;
    const track = [[first.track[0][0], { lat: 46.61, lon: 14.21, tSec: 1 }]];
    installArchiveBridge({
      initialRoots: ['E:\\Drone\\Flights'],
      queryResult: { ...SAMPLE_QUERY, flights: [{ ...SAMPLE_QUERY.flights[0], clips: [{ ...first, track }, second] }] },
    });
    const scrollIntoView = vi.fn();
    const prior = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    try {
      render(<Page />);
      const card = await screen.findByRole('button', { name: 'Show recordings for DJI_0001.MP4' });
      expect(card.getAttribute('aria-expanded')).toBe('false');
      await waitFor(() => expect(workspaceLeafletMock.polylines.length).toBeGreaterThan(0));
      act(() => workspaceLeafletMock.polylines[0].trigger('click'));
      const clip = screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' });
      expect(card.getAttribute('aria-expanded')).toBe('true');
      expect(clip.getAttribute('data-selected')).toBe('true');
      expect(scrollIntoView.mock.contexts).toContain(clip);
    } finally {
      HTMLElement.prototype.scrollIntoView = prior;
    }
  });

  it('cancels map search and ignores results from an in-flight query', async () => {
    const { bridge } = installArchiveBridge({ initialRoots: ['E:\\Drone\\Flights'] });
    let resolveHits!: (hits: ArchiveNearHit[]) => void;
    bridge.findArchiveAtPoint.mockImplementation(() => new Promise((resolve) => { resolveHits = resolve; }));
    render(<Page />);
    const toggle = await screen.findByRole('button', { name: 'What filmed here?' });
    await screen.findByRole('button', { name: 'Show recordings for DJI_0001.MP4' });
    await waitFor(() => expect(workspaceLeafletMock.L.map).toHaveBeenCalled());
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(screen.getByTestId('archive-map-canvas').classList.contains('is-point-query')).toBe(true);
    act(() => workspaceLeafletMock.triggerMap('click', { latlng: { lat: 46.6, lng: 14.2 } }));
    await screen.findByRole('region', { name: 'Recordings at selected point' });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(document.activeElement).toBe(toggle);
    await act(async () => resolveHits([]));
    expect(screen.queryByRole('region', { name: 'Recordings at selected point' })).toBeNull();
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  });

  it('fetches full-detail tracks at zoom >= 14 and reverts to overview when zoomed out', async () => {
    const detailTrack = [
      [
        { tSec: 0, lat: 46.6, lon: 14.2 },
        { tSec: 1, lat: 46.603, lon: 14.203 },
        { tSec: 2, lat: 46.607, lon: 14.207 },
        { tSec: 3, lat: 46.61, lon: 14.21 },
      ],
    ];
    const { bridge } = installArchiveBridge({ initialRoots: ['E:\\Drone\\Flights'] });
    bridge.queryArchive.mockImplementation(async (filters?: ArchiveQueryFilters) => {
      if (filters?.detail === 'full') {
        return {
          ...SAMPLE_QUERY,
          flights: [
            {
              ...SAMPLE_QUERY.flights[0],
              clips: [
                { ...SAMPLE_QUERY.flights[0].clips[0], track: detailTrack },
                SAMPLE_QUERY.flights[0].clips[1],
              ],
            },
          ],
        };
      }
      return SAMPLE_QUERY;
    });

    render(<Page />);
    await screen.findByRole('button', { name: 'Show recordings for DJI_0001.MP4' });
    await waitFor(() => expect(workspaceLeafletMock.L.map).toHaveBeenCalledTimes(1));

    const detailCallsBefore = bridge.queryArchive.mock.calls.filter(
      ([arg]) => arg?.detail === 'full',
    );
    expect(detailCallsBefore).toHaveLength(0);

    vi.useFakeTimers();
    try {
      workspaceLeafletMock.setViewState({ lat: 46.605, lng: 14.205 }, 15);
      act(() => {
        workspaceLeafletMock.triggerMap('zoomend');
      });
      await act(async () => {
        vi.advanceTimersByTime(200);
        await Promise.resolve();
      });
    } finally {
      vi.useRealTimers();
    }

    await waitFor(() => {
      const detailCalls = bridge.queryArchive.mock.calls.filter(([arg]) => arg?.detail === 'full');
      expect(detailCalls.length).toBeGreaterThanOrEqual(1);
    });
    await waitFor(() => {
      const hasFourPointPolyline = workspaceLeafletMock.L.polyline.mock.calls.some(
        ([coords]) => Array.isArray(coords) && coords.length === 4,
      );
      expect(hasFourPointPolyline).toBe(true);
    });

    const detailCountAtZoom15 = bridge.queryArchive.mock.calls.filter(
      ([arg]) => arg?.detail === 'full',
    ).length;

    vi.useFakeTimers();
    try {
      workspaceLeafletMock.setViewState({ lat: 46.605, lng: 14.205 }, 12);
      act(() => {
        workspaceLeafletMock.triggerMap('zoomend');
      });
      await act(async () => {
        vi.advanceTimersByTime(200);
        await Promise.resolve();
      });
    } finally {
      vi.useRealTimers();
    }

    await waitFor(() => {
      expect(workspaceLeafletMock.polylines).toHaveLength(0);
    });
    expect(
      bridge.queryArchive.mock.calls.filter(([arg]) => arg?.detail === 'full').length,
    ).toBe(detailCountAtZoom15);
  });

  it('switches recordings directly from the sidepane while the player is open without losing scroll, search, filters, or expanded flights', async () => {
    const [first, second] = SAMPLE_QUERY.flights[0].clips;
    const secondPath = `${SAMPLE_ROOT}\\DJI_0002.MP4`;
    const thirdPath = `${SAMPLE_ROOT}\\DJI_0003.MP4`;
    const queryResult: ArchiveQueryResult = {
      totalCount: 3,
      offlineCount: 0,
      flights: [
        {
          flightId: 'flight-1',
          clips: [
            first,
            { ...second, path: secondPath, availability: 'online' },
          ],
        },
        {
          flightId: 'flight-2',
          clips: [
            { ...first, path: thirdPath, cameraCreationTime: '2026-01-02T10:00:00Z' },
          ],
        },
      ],
    };
    const secondSession = {
      ...SESSION,
      durationSec: 5,
      video: { ...SESSION.video, src: '/video-2', frames: 150 },
    };
    const { bridge } = installArchiveBridge({ initialRoots: [SAMPLE_ROOT], queryResult });
    bridge.getSession
      .mockResolvedValueOnce(SESSION)
      .mockResolvedValueOnce(secondSession);

    render(<Page />);

    await expandFirstFlight();
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'GPS' }), { target: { value: 'yes' } });
    const searchInput = screen.getByRole<HTMLInputElement>('combobox', { name: 'Search filenames or tags' });
    fireEvent.change(searchInput, { target: { value: 'DJI_000' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort flights' }), { target: { value: 'newest' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Group flights' }), { target: { value: 'none' } });

    const scrollContainer = document.querySelector('.archive-list-scroll') as HTMLDivElement;
    scrollContainer.scrollTop = 180;

    // Open first clip into PlayerPane.
    fireEvent.click(screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }));
    await waitFor(() => {
      const video = document.querySelector<HTMLVideoElement>('.pane-video video');
      expect(video?.getAttribute('src')).toBe('/video');
    });
    expect(screen.getByText('Recording · 0:03')).toBeTruthy();
    expect(scrollContainer.scrollTop).toBe(180);

    // Switch directly to the second clip from the sidepane while the player stays open.
    fireEvent.click(screen.getByRole('button', { name: 'Expand flights pane' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open DJI_0002.MP4 in Review' }));
    await waitFor(() => {
      const video = document.querySelector<HTMLVideoElement>('.pane-video video');
      expect(video?.getAttribute('src')).toBe('/video-2');
    });

    expect(bridge.openArchiveClip).toHaveBeenNthCalledWith(2, {
      path: secondPath,
      settings: expect.objectContaining({ zoom: 0 }),
    });
    expect(screen.getByText('Recording · 0:05')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Expand flights pane' }));
    expect(scrollContainer.scrollTop).toBe(180);
    expect(searchInput.value).toBe('DJI_000');
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Sort flights' }).value).toBe('newest');
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Group flights' }).value).toBe('none');
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'GPS' }).value).toBe('yes');
    expect(screen.getByRole('button', { name: 'Show recordings for DJI_0001.MP4' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Open DJI_0002.MP4 in Review' }).getAttribute('data-selected')).toBe('true');
  });

  it('opens a standalone file via File -> Open… without disturbing the flight pane', async () => {
    const pointHits: ArchiveNearHit[] = [
      {
        clip: SAMPLE_QUERY.flights[0].clips[0],
        tSec: 2,
        distanceM: 5,
        matchType: 'gaze',
      },
    ];
    const standaloneSession = {
      ...SESSION,
      durationSec: 7,
      video: { ...SESSION.video, src: '/standalone-video', frames: 210 },
    };
    const { bridge } = installArchiveBridge({
      initialRoots: [SAMPLE_ROOT],
      pointHits,
    });
    bridge.pickRecording.mockResolvedValueOnce({ ok: true });
    bridge.getSession.mockResolvedValueOnce(standaloneSession);

    render(<Page />);
    await waitFor(() => expect(workspaceLeafletMock.L.map).toHaveBeenCalledTimes(1));

    await expandFirstFlight();
    fireEvent.focus(screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Search filenames or tags' }), {
      target: { value: 'DJI_0001' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'GPS' }), { target: { value: 'yes' } });

    workspaceLeafletMock.setViewState({ lat: 46.615, lng: 14.215 }, 16);
    act(() => {
      workspaceLeafletMock.triggerMap('moveend');
    });

    fireEvent.click(screen.getByRole('button', { name: 'What filmed here?' }));
    act(() => {
      workspaceLeafletMock.triggerMap('click', { latlng: { lat: 46.601, lng: 14.201 } });
    });
    await screen.findByRole('region', { name: 'Recordings at selected point' });

    // Open a standalone recording via File -> Open…
    fireEvent.click(screen.getByRole('menuitem', { name: 'File' }));
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Open…' }));
    await waitFor(() => {
      const video = document.querySelector<HTMLVideoElement>('.pane-video video');
      expect(video?.getAttribute('src')).toBe('/standalone-video');
    });
    expect(screen.getByText('Recording · 0:07')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Expand flights pane' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Expand flights pane' }));
    expect(screen.getByRole('button', { name: 'Folders · 1' })).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Search filenames or tags' }).value).toBe('DJI_0001');
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'GPS' }).value).toBe('yes');
    expect(screen.getByRole('button', { name: 'Show recordings for DJI_0001.MP4' }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }).getAttribute('data-selected')).toBe('true');
  });

  it('exports a map video for the selected flight from the Export menu without opening Review or resetting explorer state (#496, #599)', async () => {
    const [first, second] = SAMPLE_QUERY.flights[0].clips;
    const secondFlightClip = {
      ...first,
      path: `${SAMPLE_ROOT}\\DJI_0003.MP4`,
      cameraCreationTime: '2026-01-02T10:00:00Z',
    };
    const queryResult: ArchiveQueryResult = {
      totalCount: 3,
      offlineCount: 1,
      flights: [
        { flightId: 'flight-1', clips: [first, second] },
        { flightId: 'flight-2', clips: [secondFlightClip] },
      ],
    };
    const { bridge, emitExportDone } = installArchiveBridge({
      initialRoots: [SAMPLE_ROOT],
      queryResult,
    });
    bridge.pickExportOutput.mockResolvedValue({
      ok: true,
      path: 'E:\\Drone\\out\\DJI_0001_map.mp4',
    });

    render(<Page />);
    await waitFor(() => expect(workspaceLeafletMock.L.map).toHaveBeenCalledTimes(1));

    // Set search, filters, map viewport, and expanded clip selection before exporting.
    const search = screen.getByRole<HTMLInputElement>('combobox', { name: 'Search filenames or tags' });
    fireEvent.change(search, { target: { value: 'DJI_000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'GPS' }), { target: { value: 'yes' } });
    workspaceLeafletMock.setViewState({ lat: 46.607, lng: 14.207 }, 15);
    act(() => {
      workspaceLeafletMock.triggerMap('moveend');
    });

    await expandFirstFlight();
    expect(screen.queryByRole('button', { name: /^Export video for/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Export flight track for/ })).toBeNull();
    fireEvent.focus(screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }));

    // Map video for a multi-recording flight asks which recording to render.
    fireEvent.click(await screen.findByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Map video…' }));
    const offlineRow = screen.getByRole('menuitem', { name: 'DJI_0002.MP4' });
    expect(offlineRow.getAttribute('aria-disabled')).toBe('true');
    expect(offlineRow.getAttribute('title')).toBe('No GPS flight data');
    fireEvent.click(screen.getByRole('menuitem', { name: 'DJI_0001.MP4' }));
    expect(bridge.openArchiveClip).not.toHaveBeenCalled();
    expect(document.querySelector('.pane-video')).toBeNull();

    const exportDialog = screen.getByRole('dialog', { name: 'Export map video' });
    fireEvent.click(within(exportDialog).getByRole('button', { name: 'Start export' }));
    await waitFor(() => expect(bridge.pickExportOutput).toHaveBeenCalledWith(SAMPLE_CLIP_PATH));
    await waitFor(() =>
      expect(bridge.startExport).toHaveBeenCalledWith(
        expect.objectContaining({ outPath: 'E:\\Drone\\out\\DJI_0001_map.mp4' }),
        SAMPLE_CLIP_PATH,
      ),
    );

    emitExportDone({
      status: 'ok',
      summary: {
        video: SAMPLE_CLIP_PATH,
        out: 'E:\\Drone\\out\\DJI_0001_map.mp4',
        status: 'ok',
        elapsedSec: 2,
        frames: 90,
        fps: '30',
        width: 768,
        height: 768,
      },
    });
    await within(exportDialog).findByRole('button', { name: 'Reveal in folder' });
    expect(exportDialog.querySelector('.phase-status')?.textContent).toBe('Export finished.');
    fireEvent.click(within(exportDialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Export map video' })).toBeNull();

    // Explorer search, filters, selection, expanded state, and map viewport are intact.
    expect(search.value).toBe('DJI_000');
    expect(screen.getByRole('button', { name: /^Filters/ }).getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('combobox', { name: 'GPS' })).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }).getAttribute('data-selected'),
    ).toBe('true');
    expect(workspaceLeafletMock.fakeMap.getZoom()).toBe(15);

    // A single-recording flight opens the map video export directly.
    fireEvent.focus(screen.getByRole('button', { name: 'Open DJI_0003.MP4 in Review' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Map video…' }));
    const soloDialog = screen.getByRole('dialog', { name: 'Export map video' });
    fireEvent.click(within(soloDialog).getByRole('button', { name: 'Start export' }));
    await waitFor(() =>
      expect(bridge.startExport).toHaveBeenLastCalledWith(
        expect.objectContaining({ outPath: 'E:\\Drone\\out\\DJI_0001_map.mp4' }),
        secondFlightClip.path,
      ),
    );
  });

  it('exports a selected flight track via ArchiveExportModal without resetting explorer state (#496)', async () => {
    const [first] = SAMPLE_QUERY.flights[0].clips;
    const secondFlightClip = {
      ...first,
      path: `${SAMPLE_ROOT}\\DJI_0003.MP4`,
    };
    const queryResult: ArchiveQueryResult = {
      totalCount: 2,
      offlineCount: 0,
      flights: [
        { flightId: 'flight-1', clips: [first] },
        { flightId: 'flight-2', clips: [secondFlightClip] },
      ],
    };
    const { bridge } = installArchiveBridge({
      initialRoots: [SAMPLE_ROOT],
      queryResult,
    });
    render(<Page />);

    await screen.findByRole('button', { name: 'Open DJI_0001.MP4 in Review' });
    const search = screen.getByRole<HTMLInputElement>('combobox', { name: 'Search filenames or tags' });
    fireEvent.change(search, { target: { value: 'DJI' } });
    fireEvent.focus(screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Export' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Flight track…' }));
    const dialog = screen.getByRole('dialog', { name: 'Export flight' });
    expect(within(dialog).getByText('Exports the selected flight (DJI_0001.MP4).')).toBeTruthy();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Export…' }));
    await waitFor(() =>
      expect(bridge.exportArchive).toHaveBeenCalledWith(
        expect.objectContaining({ flightIds: ['flight-1'] }),
      ),
    );
    await within(dialog).findByText('Archive exported.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog', { name: 'Export flight' })).toBeNull();
    expect(search.value).toBe('DJI');
    expect(
      screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' }).getAttribute('data-selected'),
    ).toBe('true');
  });

  it('synchronizes date range, spatial/location filters, filename search, and one-click clear-all with ArchiveMap', async () => {
    const [baseClip] = SAMPLE_QUERY.flights[0].clips;
    const makeTrack = (lat: number, lon: number) => [[
      { lat, lon, tSec: 0 },
      { lat: lat + 0.005, lon: lon + 0.005, tSec: 3 },
    ]];
    const harbor = {
      flightId: 'harbor',
      clips: [{
        ...baseClip,
        path: 'E:\\Drone\\Harbor\\harbor-jan01.mp4',
        cameraCreationTime: '2026-01-01T10:00:00Z',
        bbox: { minLat: 46.6, maxLat: 46.605, minLon: 14.2, maxLon: 14.205 },
        track: makeTrack(46.6, 14.2),
      }],
    };
    const ridge = {
      flightId: 'ridge',
      clips: [{
        ...baseClip,
        path: 'E:\\Drone\\Alps\\ridge-jan05.mp4',
        cameraCreationTime: '2026-01-05T10:00:00Z',
        bbox: { minLat: 47.2, maxLat: 47.205, minLon: 11.4, maxLon: 11.405 },
        track: makeTrack(47.2, 11.4),
      }],
    };
    const valley = {
      flightId: 'valley',
      clips: [{
        ...baseClip,
        path: 'E:\\Drone\\Harbor\\valley-jan10.mp4',
        cameraCreationTime: '2026-01-10T10:00:00Z',
        bbox: { minLat: 46.61, maxLat: 46.615, minLon: 14.21, maxLon: 14.215 },
        track: makeTrack(46.61, 14.21),
      }],
    };

    workspaceLeafletMock.fakeMap.fitBounds.mockImplementationOnce(() => {
      workspaceLeafletMock.setViewState({ lat: 46.6, lng: 14.2 }, 13);
    });
    installArchiveBridge({
      initialRoots: ['E:\\Drone'],
      queryResult: { flights: [harbor, ridge, valley], totalCount: 3, offlineCount: 0 },
    });
    render(<Page />);

    await screen.findByRole('button', { name: 'Open harbor-jan01.mp4 in Review' });
    await waitFor(() => expect(workspaceLeafletMock.polylines).toHaveLength(3));

    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    const rail = screen.getByRole('region', { name: 'Archive filters' });

    const fromInput = within(rail).getByLabelText('From');
    const toInput = within(rail).getByLabelText('To');
    fireEvent.change(fromInput, { target: { value: '2026-01-04' } });
    fireEvent.change(toInput, { target: { value: '2026-01-12' } });

    expect(screen.queryByRole('button', { name: 'Open harbor-jan01.mp4 in Review' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Open ridge-jan05.mp4 in Review' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open valley-jan10.mp4 in Review' })).toBeTruthy();
    await waitFor(() => expect(workspaceLeafletMock.polylines).toHaveLength(2));

    // Panning without the map-view filter leaves the drawn tracks untouched.
    const trackLayersBeforePan = [...workspaceLeafletMock.polylines];
    const polylineCallsBeforePan = workspaceLeafletMock.L.polyline.mock.calls.length;
    workspaceLeafletMock.setBounds({ lat: 47.1, lng: 11.3 }, { lat: 47.3, lng: 11.5 });
    act(() => workspaceLeafletMock.triggerMap('moveend'));
    expect(workspaceLeafletMock.L.polyline).toHaveBeenCalledTimes(polylineCallsBeforePan);
    expect(workspaceLeafletMock.polylines).toEqual(trackLayersBeforePan);
    workspaceLeafletMock.setBounds({ lat: 46.5, lng: 14.1 }, { lat: 46.7, lng: 14.3 });
    act(() => workspaceLeafletMock.triggerMap('moveend'));

    // Inverted date range surfaces validation feedback.
    fireEvent.change(toInput, { target: { value: '2026-01-02' } });
    expect(within(rail).getByRole('alert').textContent).toBe('Must be on or after the start date.');
    await waitFor(() => expect(workspaceLeafletMock.polylines).toHaveLength(0));

    // Fix date range and combine with map-view spatial filter.
    fireEvent.change(toInput, { target: { value: '2026-01-12' } });
    fireEvent.click(within(rail).getByLabelText('Only in current map view'));
    expect(screen.queryByRole('button', { name: 'Open ridge-jan05.mp4 in Review' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Open valley-jan10.mp4 in Review' })).toBeTruthy();
    await waitFor(() => expect(workspaceLeafletMock.polylines).toHaveLength(1));

    // Updating map bounds re-evaluates the map-view filter in place.
    workspaceLeafletMock.setBounds({ lat: 47.1, lng: 11.3 }, { lat: 47.3, lng: 11.5 });
    act(() => workspaceLeafletMock.triggerMap('moveend'));
    expect(screen.getByRole('button', { name: 'Open ridge-jan05.mp4 in Review' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open valley-jan10.mp4 in Review' })).toBeNull();

    // Location query matches folder/path or coordinates and synchronizes filename search with ArchiveMap.
    fireEvent.click(within(rail).getByLabelText('Only in current map view'));
    fireEvent.change(within(rail).getByLabelText('Location or folder'), { target: { value: 'harbor' } });
    expect(screen.getByRole('button', { name: 'Open valley-jan10.mp4 in Review' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open ridge-jan05.mp4 in Review' })).toBeNull();

    fireEvent.change(screen.getByRole('combobox', { name: 'Search filenames or tags' }), { target: { value: 'nonexistent' } });
    await waitFor(() => expect(workspaceLeafletMock.polylines).toHaveLength(0));

    // One-click Clear all in the filter rail restores full library across sidepane and ArchiveMap.
    fireEvent.click(within(rail).getByRole('button', { name: 'Clear all' }));
    expect(screen.getByRole('button', { name: 'Open harbor-jan01.mp4 in Review' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open ridge-jan05.mp4 in Review' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open valley-jan10.mp4 in Review' })).toBeTruthy();
    await waitFor(() => expect(workspaceLeafletMock.polylines).toHaveLength(3));
    expect(screen.getByRole<HTMLInputElement>('combobox', { name: 'Search filenames or tags' }).value).toBe('');
  });

  it('supports in-place folder management from explorer, cold-start onboarding, and SettingsDialog', async () => {
    const { bridge, emitProgress } = installArchiveBridge({
      initialRoots: [],
      queryResult: { flights: [], totalCount: 0, offlineCount: 0 },
    });
    render(<Page />);
    await waitFor(() => expect(bridge.listArchiveRoots).toHaveBeenCalledTimes(1));

    // Cold-start onboarding offers Add folder… directly.
    const addedClip = {
      ...SAMPLE_QUERY.flights[0].clips[0],
      path: 'E:\\Drone\\Added\\DJI_0010.MP4',
      track: [[
        { lat: 46.6, lon: 14.2, tSec: 0 },
        { lat: 46.61, lon: 14.21, tSec: 3 },
      ]],
    };
    bridge.queryArchive.mockResolvedValue({
      flights: [{ flightId: 'added-flight', clips: [addedClip] }],
      totalCount: 1,
      offlineCount: 0,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Add folder…' }));
    await screen.findByRole('button', { name: 'Open DJI_0010.MP4 in Review' });
    await waitFor(() => expect(workspaceLeafletMock.polylines).toHaveLength(1));

    // In-place inline scan status and quick Rescan/Cancel controls work without opening the dialog.
    emitProgress({
      phase: 'scanning',
      scanned: 1,
      currentPath: 'E:\\Drone\\Added\\DJI_0010.MP4',
      status: 'running',
    });
    const inlineLabel = screen.getByText('Scanning…');
    expect(inlineLabel.parentElement?.textContent).toBe('Scanning… 1 file');
    fireEvent.mouseEnter(inlineLabel.closest('[tabindex="0"]')!);
    expect(screen.getByRole('tooltip').textContent).toBe('DJI_0010.MP4');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel scan' }));
    expect(bridge.cancelArchiveScan).toHaveBeenCalledTimes(1);
    emitProgress({ phase: 'done', scanned: 1, total: 1, status: 'done' });

    fireEvent.click(screen.getByRole('button', { name: 'Rescan' }));
    await waitFor(() => expect(bridge.scanArchive).toHaveBeenCalledTimes(2));

    // SettingsDialog shares the same watched-folder state and updates the explorer and map in place.
    fireEvent.click(screen.getByRole('menuitem', { name: 'View' }));
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'App settings…' }));
    const settingsDialog = screen.getByRole('dialog', { name: 'Settings' });
    expect(within(settingsDialog).getByText('E:\\Drone\\Added')).toBeTruthy();

    bridge.queryArchive.mockResolvedValue({ flights: [], totalCount: 0, offlineCount: 0 });
    fireEvent.click(within(settingsDialog).getByRole('button', { name: 'Remove Added' }));
    await waitFor(() => expect(bridge.removeArchiveRoot).toHaveBeenCalledWith('E:\\Drone\\Added'));

    fireEvent.keyDown(settingsDialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Folders · 0' })).toBeTruthy();
    await waitFor(() => expect(workspaceLeafletMock.polylines).toHaveLength(0));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Fit all' }).disabled).toBe(true);
  });

  it('evaluates coordinate location filters via findArchiveAtPoint indexed spatial samples', async () => {
    const [baseClip] = SAMPLE_QUERY.flights[0].clips;
    const truncatedOverviewClip = {
      ...baseClip,
      path: 'E:\\Drone\\Flights\\many-segments.mp4',
      // Overview truncated far away while indexed spatial samples match (46.602, 14.202).
      bbox: { minLat: 10, maxLat: 46.61, minLon: 10, maxLon: 14.21 },
      track: [[{ lat: 10, lon: 10, tSec: 0 }, { lat: 10.001, lon: 10.001, tSec: 1 }]],
    };
    const { bridge } = installArchiveBridge({
      initialRoots: ['E:\\Drone\\Flights'],
      queryResult: {
        flights: [{ flightId: 'flight-many', clips: [truncatedOverviewClip] }],
        totalCount: 1,
        offlineCount: 0,
      },
      pointHits: [
        {
          clip: truncatedOverviewClip,
          tSec: 300,
          distanceM: 42,
          matchType: 'track',
        },
      ],
    });
    render(<Page />);

    await screen.findByRole('button', { name: 'Open many-segments.mp4 in Review' });
    fireEvent.click(screen.getByRole('button', { name: 'Filters' }));
    fireEvent.change(within(screen.getByRole('region', { name: 'Archive filters' })).getByLabelText('Location or folder'), {
      target: { value: '46.602, 14.202' },
    });

    await waitFor(() =>
      expect(bridge.findArchiveAtPoint).toHaveBeenCalledWith(
        { lat: 46.602, lon: 14.202 },
        5000,
        false,
      ),
    );
    expect(await screen.findByRole('button', { name: 'Open many-segments.mp4 in Review' })).toBeTruthy();

    // When indexed samples report no hits, the flight is excluded.
    bridge.findArchiveAtPoint.mockResolvedValueOnce([]);
    fireEvent.change(within(screen.getByRole('region', { name: 'Archive filters' })).getByLabelText('Location or folder'), {
      target: { value: '48.0, 16.0' },
    });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Open many-segments.mp4 in Review' })).toBeNull(),
    );
  });

  it('compares shots in the bottom tray, ignores stale point responses, and opens Review paused with framing lane', async () => {
    const [baseClip] = SAMPLE_QUERY.flights[0].clips;
    const pierClip = {
      ...baseClip,
      path: `${SAMPLE_ROOT}\\pier.mp4`,
      track: [[
        { lat: 46.601, lon: 14.201, tSec: 0 },
        { lat: 46.605, lon: 14.205, tSec: 10 },
        { lat: 46.608, lon: 14.208, tSec: 20 },
      ]],
      video: { ...baseClip.video!, frames: 900, durationSec: 30 },
    };
    const shot1: ArchivePointShotMatch = {
      clip: pierClip,
      clipKey: 'k1',
      availability: 'online',
      posterId: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      startSec: 10,
      endSec: 16,
      durationSec: 6,
      motionType: 'smooth-glide',
      smoothness: 0.91,
      meanCenterDistancePct: 12,
      framingStability: 0.94,
      closestSampleTimeSec: 13,
    };
    const { bridge } = installArchiveBridge({
      initialRoots: [SAMPLE_ROOT],
      queryResult: {
        flights: [{ flightId: 'flight-pier', clips: [pierClip] }],
        totalCount: 1,
        offlineCount: 0,
      },
      pointFraming: [
        { tSec: 10, inFrame: true, x: 0.1, y: -0.1, centerDistancePct: 14 },
        { tSec: 13, inFrame: true, x: 0.05, y: 0.02, centerDistancePct: 5 },
        { tSec: 16, inFrame: true, x: -0.08, y: 0.04, centerDistancePct: 8 },
      ],
    });
    const pierSession = {
      ...SESSION,
      fileName: 'pier.mp4',
      filePath: pierClip.path,
      durationSec: 30,
      shots: [{
        type: 'smooth-glide' as const,
        startSec: 10,
        endSec: 16,
        durationSec: 6,
        smoothness: 0.91,
        exposureStable: true,
        meanSpeedMps: 4,
        meanYawRateDegPerSec: 1,
      }],
      video: { ...SESSION.video, src: '/pier-video', frames: 900 },
    };
    bridge.getSession.mockResolvedValueOnce(pierSession);

    let resolvePointA!: (shots: ArchivePointShotMatch[]) => void;
    let resolvePointB!: (shots: ArchivePointShotMatch[]) => void;
    bridge.findArchiveShotsAtPoint
      .mockImplementationOnce(() => new Promise((r) => { resolvePointA = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolvePointB = r; }));

    render(<Page />);
    await screen.findByRole('button', { name: 'Open pier.mp4 in Review' });
    await waitFor(() => expect(workspaceLeafletMock.L.map).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'What filmed here?' }));
    act(() => workspaceLeafletMock.triggerMap('click', { latlng: { lat: 46.601, lng: 14.201 } }));
    // Sidebar remains visible alongside the docked bottom tray; clicking on Recordings tab does not call findArchiveShotsAtPoint.
    expect(document.querySelector('.archive-sidebar')?.hasAttribute('hidden')).toBe(false);
    const tray = await screen.findByRole('region', { name: 'Recordings at selected point' });
    expect(tray.classList.contains('archive-point-tray')).toBe(true);
    expect(bridge.findArchiveShotsAtPoint).not.toHaveBeenCalled();

    // Switching to Shots triggers one unfiltered findArchiveShotsAtPoint call for point A.
    fireEvent.click(within(tray).getByRole('tab', { name: 'Shots' }));
    expect(bridge.findArchiveShotsAtPoint).toHaveBeenCalledTimes(1);
    expect(bridge.findArchiveShotsAtPoint).toHaveBeenLastCalledWith(
      { lat: 46.601, lon: 14.201 },
      { sortBy: 'duration', includeTrack: true },
    );

    // Change point while point A is still in-flight on Shots tab: stale results from point A must be ignored.
    act(() => workspaceLeafletMock.triggerMap('click', { latlng: { lat: 46.605, lng: 14.205 } }));
    expect(bridge.findArchiveShotsAtPoint).toHaveBeenCalledTimes(2);
    await act(async () => {
      resolvePointA([{ ...shot1, startSec: 1, endSec: 3, durationSec: 2 }]);
    });
    expect(screen.queryByRole('button', { name: /0:01–0:03/ })).toBeNull();

    await act(async () => {
      resolvePointB([shot1]);
    });

    const shotCard = within(tray).getByRole('button', { name: 'Open pier.mp4 (0:10–0:16) in Review' });

    // Hover/focus highlights track section without moving the viewport.
    const fitsBefore = workspaceLeafletMock.fakeMap.fitBounds.mock.calls.length;
    const setViewBefore = workspaceLeafletMock.fakeMap.setView.mock.calls.length;
    const polylinesBefore = workspaceLeafletMock.L.polyline.mock.calls.length;
    fireEvent.focus(shotCard);
    expect(workspaceLeafletMock.L.polyline.mock.calls.length).toBeGreaterThan(polylinesBefore);
    expect(workspaceLeafletMock.fakeMap.fitBounds).toHaveBeenCalledTimes(fitsBefore);
    expect(workspaceLeafletMock.fakeMap.setView).toHaveBeenCalledTimes(setViewBefore);

    // Opening the shot opens Review paused at 10s with highlighted range, zoomed timeline, and Distance from frame center lane.
    fireEvent.click(shotCard);
    await waitFor(() => expect(document.querySelector<HTMLVideoElement>('.pane-video video')).not.toBeNull());
    const video = document.querySelector<HTMLVideoElement>('.pane-video video')!;
    expect(video.paused).toBe(true);
    expect(bridge.openArchiveClip).toHaveBeenCalledWith({
      path: pierClip.path,
      settings: expect.objectContaining({ zoom: 0 }),
      seekSec: 10,
    });
    await waitFor(() =>
      expect(bridge.readArchivePointFraming).toHaveBeenCalledWith(
        pierClip.path,
        { lat: 46.605, lon: 14.205 },
      ),
    );
    expect(await screen.findByRole('group', { name: 'Distance from frame center' })).toBeTruthy();
    expect(document.querySelector('.timeline-range-highlight')?.getAttribute('data-highlighted')).toBe('true');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Fit to recording' }).disabled).toBe(false);
  });

  it('filters and sorts cached shots client-side without extra IPC calls and clears cached shots when clicking a new point on Recordings', async () => {
    const [baseClip] = SAMPLE_QUERY.flights[0].clips;
    const pierClip = {
      ...baseClip,
      path: `${SAMPLE_ROOT}\\pier.mp4`,
      track: [[
        { lat: 46.601, lon: 14.201, tSec: 0 },
        { lat: 46.608, lon: 14.208, tSec: 40 },
      ]],
    };
    const shotLong: ArchivePointShotMatch = {
      clip: pierClip,
      clipKey: 'k-b',
      availability: 'online',
      startSec: 20,
      endSec: 26,
      durationSec: 6,
      motionType: 'smooth-glide',
      smoothness: 0.72,
      meanCenterDistancePct: 28,
      framingStability: 0.85,
      closestSampleTimeSec: 23,
    };
    const shotShortClose: ArchivePointShotMatch = {
      clip: pierClip,
      clipKey: 'k-a',
      availability: 'online',
      startSec: 10,
      endSec: 13,
      durationSec: 3,
      motionType: 'orbit',
      smoothness: 0.94,
      meanCenterDistancePct: 6,
      framingStability: 0.96,
      closestSampleTimeSec: 11,
    };
    const shotMissingCamera: ArchivePointShotMatch = {
      clip: pierClip,
      clipKey: 'k-c',
      availability: 'online',
      startSec: 2,
      endSec: 8,
      durationSec: 6,
      motionType: 'smooth-glide',
      smoothness: 0.85,
      meanCenterDistancePct: null,
      framingStability: null,
      closestSampleTimeSec: null,
    };

    const { bridge } = installArchiveBridge({
      initialRoots: [SAMPLE_ROOT],
      queryResult: {
        flights: [{ flightId: 'flight-pier', clips: [pierClip] }],
        totalCount: 1,
        offlineCount: 0,
      },
      pointShots: [shotShortClose, shotLong, shotMissingCamera],
    });

    render(<Page />);
    await screen.findByRole('button', { name: 'Open pier.mp4 in Review' });
    await waitFor(() => expect(workspaceLeafletMock.L.map).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'What filmed here?' }));
    act(() => workspaceLeafletMock.triggerMap('click', { latlng: { lat: 46.601, lng: 14.201 } }));

    const tray = await screen.findByRole('region', { name: 'Recordings at selected point' });
    expect(bridge.findArchiveShotsAtPoint).not.toHaveBeenCalled();

    fireEvent.click(within(tray).getByRole('tab', { name: 'Shots' }));
    await within(tray).findByRole('tab', { name: 'Shots · 3' });
    expect(bridge.findArchiveShotsAtPoint).toHaveBeenCalledTimes(1);

    const cardTimes = () =>
      Array.from(tray.querySelectorAll('.archive-point-shot-card .archive-point-hit-time')).map(
        (el) => el.textContent,
      );

    // Default sort by duration desc, tie-breaker clipKey asc: k-b (0:20-0:26), k-c (0:02-0:08), k-a (0:10-0:13).
    expect(cardTimes()).toEqual(['0:20–0:26', '0:02–0:08', '0:10–0:13']);

    // Sort by closest-to-center: null sorts after non-null.
    fireEvent.change(within(tray).getByLabelText('Sort shots'), { target: { value: 'closest-to-center' } });
    expect(cardTimes()).toEqual(['0:10–0:13', '0:20–0:26', '0:02–0:08']);

    // Filter by smoothness >= 0.8 and motion = orbit.
    fireEvent.change(within(tray).getByLabelText('Smoothness'), { target: { value: '0.8' } });
    expect(cardTimes()).toEqual(['0:10–0:13', '0:02–0:08']);
    fireEvent.change(within(tray).getByLabelText('Motion'), { target: { value: 'orbit' } });
    expect(cardTimes()).toEqual(['0:10–0:13']);

    // Min duration 5 excludes the 3s orbit -> filtered empty state with Clear all.
    fireEvent.change(within(tray).getByLabelText('Min duration'), { target: { value: '5' } });
    expect(within(tray).getByText('No shots match your filters.')).toBeTruthy();
    fireEvent.click(within(tray).getByRole('button', { name: 'Clear all' }));
    expect(cardTimes()).toEqual(['0:10–0:13', '0:20–0:26', '0:02–0:08']);

    // Zero additional IPC calls across all filter and sort interactions.
    expect(bridge.findArchiveShotsAtPoint).toHaveBeenCalledTimes(1);

    // Switch back to Recordings, click a new point: clears previous cached shots without eagerly fetching.
    fireEvent.click(within(tray).getByRole('tab', { name: /Recordings/ }));
    bridge.findArchiveShotsAtPoint.mockResolvedValueOnce([shotLong]);
    act(() => workspaceLeafletMock.triggerMap('click', { latlng: { lat: 46.605, lng: 14.205 } }));
    await waitFor(() => expect(bridge.findArchiveAtPoint).toHaveBeenCalledTimes(2));
    expect(within(tray).getByRole('tab', { name: 'Shots' })).toBeTruthy();
    expect(bridge.findArchiveShotsAtPoint).toHaveBeenCalledTimes(1);

    // Switching to Shots for the new point fetches once (unfiltered).
    fireEvent.click(within(tray).getByRole('tab', { name: 'Shots' }));
    await within(tray).findByRole('tab', { name: 'Shots · 1' });
    expect(bridge.findArchiveShotsAtPoint).toHaveBeenCalledTimes(2);
    expect(bridge.findArchiveShotsAtPoint).toHaveBeenLastCalledWith(
      { lat: 46.605, lon: 14.205 },
      { sortBy: 'duration', includeTrack: true },
    );
  });

  it('shows a single active scan status during empty initial indexing, deduplicates across Settings, and surfaces cancellation (#808)', async () => {
    let finishScan!: (result: ArchiveScanResult) => void;
    const { bridge, emitProgress } = installArchiveBridge({
      initialRoots: [SAMPLE_ROOT],
      queryResult: { flights: [], totalCount: 0, offlineCount: 0 },
    });
    bridge.scanArchive.mockImplementationOnce(
      () => new Promise((resolve) => {
        finishScan = resolve;
      }),
    );

    render(<Page />);
    await screen.findByRole('button', { name: 'Folders · 1' });

    // Empty initial indexing shows only the single inline scan status (no duplicate empty-list busy hint).
    expect(screen.getAllByText('Scanning…')).toHaveLength(1);
    expect(screen.queryByText(/No drone recordings found/)).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Cancel scan' })).toHaveLength(1);

    emitProgress({
      phase: 'scanning',
      scanned: 231,
      currentPath: 'E:\\Drone\\Flights\\DJI_20260615_104218_0042_Harbor_Promenade_North_Breakwater.MP4',
      status: 'running',
    });
    expect(screen.getByText('Scanning…').parentElement?.textContent).toBe('Scanning… 231 files');

    // Opening App settings moves the active scan status exclusively into SettingsDialog's WatchedFoldersPanel.
    fireEvent.click(screen.getByRole('menuitem', { name: 'View' }));
    fireEvent.click(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'App settings…' }));
    const settingsDialog = screen.getByRole('dialog', { name: 'Settings' });
    expect(within(settingsDialog).getByRole('status').textContent).toBe('Scanning… 231 files');
    expect(screen.getAllByText('Scanning…')).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Cancel scan' })).toHaveLength(1);

    fireEvent.keyDown(settingsDialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull();
    expect(screen.getAllByText('Scanning…')).toHaveLength(1);

    // Canceling from the sidebar replaces the spinner row with dismissible cancellation text and empty state.
    fireEvent.click(screen.getByRole('button', { name: 'Cancel scan' }));
    expect(bridge.cancelArchiveScan).toHaveBeenCalledTimes(1);
    emitProgress({ phase: 'canceled', scanned: 231, status: 'canceled' });
    await act(async () => finishScan({ ok: false, code: 'ARCHIVE_SCAN_CANCELED', detail: 'canceled' }));

    expect(screen.queryByText('Scanning…')).toBeNull();
    expect(screen.getByText('Scan canceled.')).toBeTruthy();
    expect(screen.getByText(/No drone recordings found/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText('Scan canceled.')).toBeNull();
  });
});
