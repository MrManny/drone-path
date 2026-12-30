// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type * as Leaflet from 'leaflet';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Scene } from 'drone-path-engine/renderer/scene';
import type {
  ArchiveFlightDto,
  ArchiveNearHit,
  ArchivePickFolderResult,
  ArchivePointFramingSample,
  ArchivePointShotMatch,
  ArchivePruneOfflineResult,
  ArchiveQueryFilters,
  ArchiveQueryResult,
  ArchiveScanProgress,
  ArchiveScanResult,
  IpcAck,
  PickOutputResult,
  PickResult,
} from '../../shared/ipc.js';
import Page from '../../ui/app/page.js';
import { installBridge, installRafStub, installResizeObserverStub } from './harness.js';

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

const workspaceLeafletMock = await vi.hoisted(async () => {
  const { createLeafletFake } = await import('./harness.js');
  return createLeafletFake();
});

vi.mock('leaflet', async (importOriginal) => {
  const { leafletModuleMock } = await import('./harness.js');
  return leafletModuleMock(workspaceLeafletMock, (await importOriginal<{ default: typeof Leaflet }>()).default);
});

const ONLINE_ROOT = 'E:\\Drone\\Local';
const OFFLINE_ROOT = 'F:\\Drone\\External';

const MULTI_CLIP_FLIGHT: ArchiveFlightDto = {
  flightId: 'flight-harbor',
  clips: [
    {
      path: `${ONLINE_ROOT}\\DJI_0010.MP4`,
      mediaType: 'video',
      size: 1024,
      mtimeMs: 1000,
      status: 'ok',
      availability: 'online',
      video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 900, width: 1920, height: 1080, durationSec: 30 },
      cameraCreationTime: '2026-03-10T10:00:00Z',
      telemetry: { source: 'srt', method: 'srt-cues', fixCount: 30, noLock: 0, trackDistanceM: 450 },
      bbox: { minLat: 46.6, maxLat: 46.61, minLon: 14.2, maxLon: 14.21 },
      track: [[{ lat: 46.6, lon: 14.2, tSec: 0 }, { lat: 46.61, lon: 14.21, tSec: 30 }]],
      tags: ['Harbor', 'Sunrise'],
      error: null,
      splitFromKey: null,
    },
    {
      path: `${ONLINE_ROOT}\\DJI_0011.MP4`,
      mediaType: 'video',
      size: 2048,
      mtimeMs: 2000,
      status: 'ok',
      availability: 'online',
      video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 600, width: 1920, height: 1080, durationSec: 20 },
      cameraCreationTime: '2026-03-10T10:02:00Z',
      telemetry: { source: 'srt', method: 'srt-cues', fixCount: 20, noLock: 0, trackDistanceM: 300 },
      bbox: { minLat: 46.61, maxLat: 46.62, minLon: 14.21, maxLon: 14.22 },
      track: [[{ lat: 46.61, lon: 14.21, tSec: 0 }, { lat: 46.62, lon: 14.22, tSec: 20 }]],
      tags: ['Harbor'],
      error: null,
      splitFromKey: null,
    },
  ],
};

const OFFLINE_FLIGHT: ArchiveFlightDto = {
  flightId: 'flight-alps',
  clips: [
    {
      path: `${OFFLINE_ROOT}\\Alps_Ridge.MP4`,
      mediaType: 'video',
      size: 4096,
      mtimeMs: 3000,
      status: 'ok',
      availability: 'offline',
      video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 3600, width: 3840, height: 2160, durationSec: 120 },
      cameraCreationTime: '2026-02-01T08:00:00Z',
      telemetry: { source: 'srt', method: 'srt-cues', fixCount: 120, noLock: 0, trackDistanceM: 1200 },
      bbox: { minLat: 47.2, maxLat: 47.22, minLon: 11.4, maxLon: 11.42 },
      track: [[{ lat: 47.2, lon: 11.4, tSec: 0 }, { lat: 47.22, lon: 11.42, tSec: 120 }]],
      tags: ['Alps'],
      error: null,
      splitFromKey: null,
    },
  ],
};

const SAMPLE_QUERY: ArchiveQueryResult = {
  totalCount: 3,
  offlineCount: 1,
  offlineRoots: [OFFLINE_ROOT],
  flights: [MULTI_CLIP_FLIGHT, OFFLINE_FLIGHT],
};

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

  const bridge = installBridge({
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
    scanArchive: vi.fn(async (_roots?: string[]): Promise<ArchiveScanResult> => options.scanResult ?? { ok: true, scanned: 3 }),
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
  });
  return {
    bridge,
    emitProgress(progress: ArchiveScanProgress) {
      act(() => {
        progressListener?.(progress);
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
  delete window.dronepath;
});

describe('3-mode Desktop shell & Atlas workspace (#876)', () => {
  it('opens in Atlas mode by default with first-run empty state when zero folders are indexed', async () => {
    installArchiveBridge({ initialRoots: [] });
    render(<Page />);

    expect(screen.getByRole('tab', { name: 'Atlas', selected: true })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Player', selected: false })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'Share & Connect', selected: false })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Folders/ })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Start your flight archive' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add folder…' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open file…' })).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Archive flight map' })).toBeTruthy();
  });

  it('switches cleanly between Atlas, Player empty state, and Share & Connect modes', async () => {
    installArchiveBridge({ initialRoots: [ONLINE_ROOT, OFFLINE_ROOT] });
    render(<Page />);

    await screen.findByRole('button', { name: 'Show recordings for DJI_0010.MP4' });

    fireEvent.click(screen.getByRole('tab', { name: 'Player' }));
    expect(screen.getByRole('tab', { name: 'Player', selected: true })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'No flight open yet' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Browse Atlas' }));
    expect(screen.getByRole('tab', { name: 'Atlas', selected: true })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Share & Connect' }));
    expect(screen.getByRole('tab', { name: 'Share & Connect', selected: true })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Combined Flight Tracks' })).toBeTruthy();
  });

  it('returns focus to the flight after opening it and returning from Player', async () => {
    const [clip] = MULTI_CLIP_FLIGHT.clips;
    installArchiveBridge({
      initialRoots: [ONLINE_ROOT],
      queryResult: { totalCount: 1, offlineCount: 0, offlineRoots: [], flights: [{ flightId: 'flight-single', clips: [clip] }] },
    });
    render(<Page />);

    const flightBtn = await screen.findByRole('button', { name: 'Open DJI_0010.MP4 in Review' });
    flightBtn.focus();
    fireEvent.click(flightBtn);
    await waitFor(() => expect(screen.getByRole('tab', { name: 'Player', selected: true })).toBeTruthy());

    fireEvent.click(screen.getByRole('tab', { name: 'Atlas' }));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        within(screen.getByRole('region', { name: 'Archive' })).getByRole('button', {
          name: 'Open DJI_0010.MP4 in Review',
        }),
      ),
    );
  });

  it('resizes the Atlas flights panel via keyboard, pointer drag, and double-click reset (#1084)', async () => {
    installArchiveBridge({ initialRoots: [ONLINE_ROOT] });
    render(<Page />);

    await screen.findByRole('button', { name: 'Show recordings for DJI_0010.MP4' });
    const separator = screen.getByRole('separator', { name: 'Resize flights panel' });
    expect(separator.getAttribute('aria-valuenow')).toBe('370');
    expect(separator.getAttribute('aria-valuemin')).toBe('310');
    expect(separator.getAttribute('aria-valuemax')).toBe('560');

    fireEvent.keyDown(separator, { key: 'ArrowRight' });
    expect(separator.getAttribute('aria-valuenow')).toBe('386');

    fireEvent.keyDown(separator, { key: 'ArrowLeft', shiftKey: true });
    expect(separator.getAttribute('aria-valuenow')).toBe('338');

    fireEvent.keyDown(separator, { key: 'End' });
    expect(separator.getAttribute('aria-valuenow')).toBe('560');

    fireEvent.keyDown(separator, { key: 'Home' });
    expect(separator.getAttribute('aria-valuenow')).toBe('310');

    fireEvent.pointerDown(separator, { button: 0, clientX: 310, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 430 });
    fireEvent.pointerUp(window);
    expect(separator.getAttribute('aria-valuenow')).toBe('430');

    fireEvent.doubleClick(separator);
    expect(separator.getAttribute('aria-valuenow')).toBe('370');
  });

  it('keeps the persistent Folders popover accessible across modes with add, rescan, remove, and cleanup', async () => {
    const { bridge } = installArchiveBridge({ initialRoots: [ONLINE_ROOT, OFFLINE_ROOT] });
    render(<Page />);

    await screen.findByRole('button', { name: 'Show recordings for DJI_0010.MP4' });

    // Switch to Share & Connect mode and open the persistent Folders popover there
    fireEvent.click(screen.getByRole('tab', { name: 'Share & Connect' }));
    const trigger = screen.getByRole('button', { name: /Folders \(2\)/ });
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: 'Watched Folders' });
    expect(within(dialog).getByText(/Online · 2 clips/)).toBeTruthy();
    expect(within(dialog).getByText(/Offline drive · 1 clip/)).toBeTruthy();

    // Wait for initial background scan to finish before triggering rescan and cleanup
    await waitFor(() => expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Rescan All' }).disabled).toBe(false));

    // Per-folder rescan
    fireEvent.click(within(dialog).getByRole('button', { name: /Rescan.*Local/ }));
    expect(bridge.scanArchive).toHaveBeenCalledWith([ONLINE_ROOT]);
    await waitFor(() => expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Clean up missing' }).disabled).toBe(false));

    // Clean up missing confirmation flow
    fireEvent.click(within(dialog).getByRole('button', { name: 'Clean up missing' }));
    expect(within(dialog).getByRole('heading', { name: 'Remove offline entries?' })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove 1 entry' }));
    await waitFor(() => expect(bridge.pruneArchiveOffline).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(within(dialog).queryByRole('heading', { name: 'Remove offline entries?' })).toBeNull(),
    );

    // Escape closes popover and returns focus to trigger
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Watched Folders' })).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('closes the Folders popover and hides the trigger when the last watched folder is removed', async () => {
    const { bridge } = installArchiveBridge({ initialRoots: [ONLINE_ROOT] });
    bridge.queryArchive.mockImplementation(async () => {
      const currentRoots = await bridge.listArchiveRoots();
      return currentRoots.length === 0
        ? { totalCount: 0, offlineCount: 0, offlineRoots: [], flights: [] }
        : SAMPLE_QUERY;
    });
    render(<Page />);

    await screen.findByRole('button', { name: 'Show recordings for DJI_0010.MP4' });

    fireEvent.click(screen.getByRole('button', { name: /Folders \(1\)/ }));
    const dialog = screen.getByRole('dialog', { name: 'Watched Folders' });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove Local' }));

    await waitFor(() => expect(screen.queryByRole('button', { name: /Folders/ })).toBeNull());
    expect(screen.queryByRole('dialog', { name: 'Watched Folders' })).toBeNull();

    // Adding a folder afterwards leaves the popover closed
    fireEvent.click(screen.getByRole('button', { name: 'Add folder…' }));
    await waitFor(() => expect(screen.getByRole('button', { name: /Folders \(1\)/ })).toBeTruthy());
    expect(screen.queryByRole('dialog', { name: 'Watched Folders' })).toBeNull();
  });

  it('shows non-blocking indexing strip with OK, No GPS, and expandable Warnings drawer', async () => {
    let resolveScan!: (result: ArchiveScanResult) => void;
    const { bridge, emitProgress } = installArchiveBridge({ initialRoots: [ONLINE_ROOT] });
    bridge.scanArchive.mockImplementation(
      () =>
        new Promise<ArchiveScanResult>((resolve) => {
          resolveScan = resolve;
        }),
    );

    render(<Page />);
    await waitFor(() => expect(bridge.scanArchive).toHaveBeenCalled());

    emitProgress({
      phase: 'scanning',
      scanned: 15,
      total: 40,
      rootPath: ONLINE_ROOT,
      okCount: 12,
      noGpsCount: 2,
      errorCount: 1,
      errors: [{ path: `${ONLINE_ROOT}\\CORRUPT_0099.MP4`, message: 'Unreadable container' }],
      status: 'running',
    });

    const strip = screen.getByRole('region', { name: 'Indexing status' });
    expect(within(strip).getByText('12 OK')).toBeTruthy();
    expect(within(strip).getByText('2 No GPS')).toBeTruthy();

    const warningBtn = within(strip).getByRole('button', { name: 'Toggle indexing warnings' });
    expect(warningBtn.textContent).toContain('1 Warning');
    fireEvent.click(warningBtn);
    expect(screen.getByText('CORRUPT_0099.MP4')).toBeTruthy();
    expect(screen.getByText('Unreadable container')).toBeTruthy();

    // Cancel scan works from the strip
    fireEvent.click(within(strip).getByRole('button', { name: 'Cancel' }));
    expect(bridge.cancelArchiveScan).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveScan({ ok: true, scanned: 15 });
    });
  });

  it('renders compact 2-line flight rows, expands multi-clip flights, and opens clips into Player', async () => {
    const { bridge } = installArchiveBridge({ initialRoots: [ONLINE_ROOT, OFFLINE_ROOT] });
    render(<Page />);

    await screen.findByRole('button', { name: 'Show recordings for DJI_0010.MP4' });

    // Only the offline flight shows the Offline badge (availability pills live in the Filters popover)
    expect(screen.getAllByText('Offline')).toHaveLength(1);

    // Expand multi-clip flight
    const toggle = screen.getByRole('button', { name: 'Show recordings for DJI_0010.MP4' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    // Nested clips and reveal action appear
    const clipBtn = screen.getByRole('button', { name: 'Open DJI_0011.MP4 in Review' });
    fireEvent.click(screen.getByRole('button', { name: 'Reveal DJI_0011.MP4 in folder' }));
    expect(bridge.revealArchiveClip).toHaveBeenCalledWith(`${ONLINE_ROOT}\\DJI_0011.MP4`);

    // Opening a clip transitions to Player mode
    fireEvent.click(clipBtn);
    await waitFor(() =>
      expect(bridge.openArchiveClip).toHaveBeenCalledWith(
        expect.objectContaining({ path: `${ONLINE_ROOT}\\DJI_0011.MP4` }),
      ),
    );
    expect(await screen.findByRole('tab', { name: 'Player', selected: true })).toBeTruthy();
  });

  it('supports Map-First Atlas sidebar: tab-free list, auto-sync map view, popover filters with chips, and sort', async () => {
    installArchiveBridge({ initialRoots: [ONLINE_ROOT, OFFLINE_ROOT] });
    render(<Page />);

    await screen.findByRole('button', { name: 'Show recordings for DJI_0010.MP4' });

    // No sidebar tabs (Flights / Landmark Shots) and no sidebar Export button
    expect(screen.queryByRole('tab', { name: /Flights/ })).toBeNull();
    expect(screen.queryByRole('tab', { name: /Landmark Shots/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Export archive/ })).toBeNull();

    // Auto-synced to map view by default; one click switches between Show all and Map only
    expect(screen.getByText('2 in view')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    expect(screen.getByText('2 flights')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Map only' }));
    expect(screen.getByText('2 in view')).toBeTruthy();

    // Zero filter chips at rest; Filters button shows no count
    const filtersBtn = screen.getByRole('button', { name: 'Filters' });
    expect(screen.queryByRole('button', { name: /^Remove filter:/ })).toBeNull();

    // Open Filters popover: Availability (Online/Offline) and Media type (Videos/Photos) live inside it
    fireEvent.click(filtersBtn);
    const popover = screen.getByRole('dialog', { name: 'Filter flights' });
    const availabilityGroup = within(popover).getByRole('group', { name: 'Filter by availability' });
    const mediaTypeGroup = within(popover).getByRole('group', { name: 'Filter by media type' });

    fireEvent.click(within(availabilityGroup).getByRole('button', { name: 'Offline' }));
    expect(screen.queryByRole('button', { name: 'Show recordings for DJI_0010.MP4' })).toBeNull();
    expect(screen.getByText('1 in view')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeTruthy();

    fireEvent.click(within(mediaTypeGroup).getByRole('button', { name: 'Videos' }));
    expect(screen.getByRole('button', { name: 'Filters (2)' })).toBeTruthy();

    // Close popover and remove individual filter chips from the sidebar
    fireEvent.click(within(popover).getByRole('button', { name: 'Done' }));
    const offlineChip = screen.getByRole('button', { name: 'Remove filter: Offline' });
    const videosChip = screen.getByRole('button', { name: 'Remove filter: Videos' });
    expect(offlineChip).toBeTruthy();
    expect(videosChip).toBeTruthy();

    fireEvent.click(offlineChip);
    expect(screen.getByRole('button', { name: 'Show recordings for DJI_0010.MP4' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Filters (1)' })).toBeTruthy();

    // Clear all removes remaining chips and switches map sync off so the full library is shown
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(screen.getByRole('button', { name: 'Filters' })).toBeTruthy();
    expect(screen.getByText('2 flights')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Map only' })).toBeTruthy();

    // Sort by Longest puts 120s Alps flight before 50s Harbor flight
    const sortSelect = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Sort flights' });
    fireEvent.change(sortSelect, { target: { value: 'longest' } });
    const rows = document.querySelectorAll('.archive-flight-title');
    expect(rows[0].getAttribute('title')).toBe('Alps_Ridge.MP4');
    expect(rows[1].getAttribute('title')).toBe('DJI_0010.MP4');
  });
});
