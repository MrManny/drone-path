// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type * as Leaflet from 'leaflet';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ArchiveFlightDto, IpcAck, PickOutputResult } from '../../shared/ipc.js';
import { ShareConnectView } from '../../ui/components/ShareConnectView.js';
import { LanguageProvider } from '../../ui/lib/i18n.js';
import { installResizeObserverStub } from './harness.js';

const shareLeafletMock = await vi.hoisted(async () => {
  const { createLeafletFake } = await import('./harness.js');
  return createLeafletFake();
});

vi.mock('leaflet', async (importOriginal) => {
  const { leafletModuleMock } = await import('./harness.js');
  return leafletModuleMock(shareLeafletMock, (await importOriginal<{ default: typeof Leaflet }>()).default);
});

const AUSTRIA_FLIGHT: ArchiveFlightDto = {
  flightId: 'flight-austria',
  startMs: Date.UTC(2026, 5, 1, 10, 0, 0),
  clips: [
    {
      path: '/footage/Austria_Castle.MP4',
      mediaType: 'video',
      size: 2048,
      mtimeMs: 1000,
      status: 'ok',
      availability: 'online',
      video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 900, width: 1920, height: 1080, durationSec: 30 },
      cameraCreationTime: '2026-06-01T10:00:00Z',
      telemetry: { source: 'dvtm', method: 'dvtm', fixCount: 6, noLock: 0, trackDistanceM: 1100 },
      bbox: { minLat: 46.75, maxLat: 46.76, minLon: 14.45, maxLon: 14.45 },
      track: [
        [
          { lat: 46.75, lon: 14.45, tSec: 0 },
          { lat: 46.752, lon: 14.45, tSec: 10 },
          { lat: 46.755, lon: 14.45, tSec: 20 },
          { lat: 46.758, lon: 14.45, tSec: 30 },
          { lat: 46.76, lon: 14.45, tSec: 40 },
        ],
      ],
      tags: ['Austria 2026'],
      error: null,
      splitFromKey: null,
    },
  ],
};

const OTHER_FLIGHT: ArchiveFlightDto = {
  flightId: 'flight-other',
  startMs: Date.UTC(2026, 4, 15, 8, 0, 0),
  clips: [
    {
      path: '/footage/Other_Coast.MP4',
      mediaType: 'video',
      size: 1024,
      mtimeMs: 2000,
      status: 'ok',
      availability: 'online',
      video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 600, width: 1920, height: 1080, durationSec: 20 },
      cameraCreationTime: '2026-05-15T08:00:00Z',
      telemetry: { source: 'srt', method: 'srt-cues', fixCount: 4, noLock: 0, trackDistanceM: 800 },
      bbox: { minLat: 43.1, maxLat: 43.11, minLon: 16.4, maxLon: 16.4 },
      track: [
        [
          { lat: 43.1, lon: 16.4, tSec: 0 },
          { lat: 43.105, lon: 16.4, tSec: 10 },
          { lat: 43.11, lon: 16.4, tSec: 20 },
        ],
      ],
      tags: ['Other'],
      error: null,
      splitFromKey: null,
    },
  ],
};

const DATE_FORMAT = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

function installBridge() {
  const bridge = {
    pickArchiveExportOutput: vi.fn(
      async (format: string): Promise<PickOutputResult> => ({
        ok: true,
        path: `/exports/combined.${format}`,
      }),
    ),
    exportArchive: vi.fn(async (): Promise<IpcAck> => ({ ok: true })),
    revealExportOutput: vi.fn(async (): Promise<IpcAck> => ({ ok: true })),
  };
  Object.defineProperty(window, 'dronepath', { value: bridge, configurable: true, writable: true });
  return bridge;
}

describe('ShareConnectView', () => {
  beforeEach(() => {
    installResizeObserverStub();
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('defaults to 0 m privacy redaction, keeps camera view cones enabled, and exports scoped GPX tracks', async () => {
    const bridge = installBridge();
    render(
      <LanguageProvider locale="en">
        <ShareConnectView
          allFlights={[AUSTRIA_FLIGHT, OTHER_FLIGHT]}
          atlasFlights={[OTHER_FLIGHT]}
          atlasExportFlightIds={['flight-other']}
          selectedClipPath={null}
          scanning={false}
          hasFolders={true}
          mapStyle="satellite"
          dateFormat={DATE_FORMAT}
          onAddFolder={vi.fn()}
        />
      </LanguageProvider>,
    );

    expect(screen.getByText('Privacy Preview · All flights (2)')).toBeTruthy();
    expect(screen.getByText('No redaction (full tracks)')).toBeTruthy();
    expect(
      screen.getByText('Your local library stays untouched — redaction applies only to exported files.'),
    ).toBeTruthy();

    const slider = screen.getByRole<HTMLInputElement>('slider', { name: 'Hide Takeoff & Landing Zones' });
    expect(slider.min).toBe('0');
    expect(slider.max).toBe('250');
    expect(slider.value).toBe('0');
    expect(screen.getByRole('button', { name: '50 m (Recommended)' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '250 m' })).toBeTruthy();

    const conesCheckbox = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Camera view cones' });
    expect(conesCheckbox.disabled).toBe(false);
    expect(conesCheckbox.checked).toBe(true);

    // Choose Tag: Austria 2026
    fireEvent.click(screen.getByRole('button', { name: 'By tag…' }));
    fireEvent.click(screen.getByRole('option', { name: /Austria 2026/i }));
    expect(screen.getByText('Privacy Preview · Tag: Austria 2026 (1)')).toBeTruthy();

    // Export GPX
    fireEvent.click(screen.getByRole('button', { name: 'Export Combined Track (.gpx)' }));
    await waitFor(() => {
      expect(bridge.exportArchive).toHaveBeenCalledWith({
        outPath: '/exports/combined.gpx',
        format: 'gpx',
        flightIds: ['flight-austria'],
      });
    });
    expect(screen.getByText('/exports/combined.gpx')).toBeTruthy();
  });

  it('applies 50 m recommended and 250 m max redaction ticks, toggles camera view cones, and exports standalone HTML map', async () => {
    const bridge = installBridge();
    render(
      <LanguageProvider locale="en">
        <ShareConnectView
          allFlights={[AUSTRIA_FLIGHT, OTHER_FLIGHT]}
          atlasFlights={[AUSTRIA_FLIGHT, OTHER_FLIGHT]}
          selectedClipPath={null}
          scanning={false}
          hasFolders={true}
          mapStyle="satellite"
          dateFormat={DATE_FORMAT}
          onAddFolder={vi.fn()}
        />
      </LanguageProvider>,
    );

    const conesCheckbox = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Camera view cones' });
    fireEvent.click(screen.getByRole('button', { name: '50 m (Recommended)' }));
    expect(screen.getByText('Hiding 50 m around takeoff & landing')).toBeTruthy();
    expect(screen.getByText('50 m radius')).toBeTruthy();
    expect(conesCheckbox.disabled).toBe(true);
    expect(conesCheckbox.checked).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Export Combined Track (.gpx)' }));
    await waitFor(() => {
      expect(bridge.exportArchive).toHaveBeenCalledWith({
        outPath: '/exports/combined.gpx',
        format: 'gpx',
        redactLaunchM: 50,
      });
    });

    fireEvent.click(screen.getByRole('button', { name: '250 m' }));
    expect(screen.getByText('Hiding 250 m around takeoff & landing')).toBeTruthy();
    expect(screen.getByText('250 m radius')).toBeTruthy();

    const slider = screen.getByRole('slider', { name: 'Hide Takeoff & Landing Zones' });
    fireEvent.change(slider, { target: { value: '0' } });

    expect(screen.getByText('No redaction (full tracks)')).toBeTruthy();
    expect(conesCheckbox.disabled).toBe(false);
    expect(conesCheckbox.checked).toBe(true);

    const offlineCheckbox = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Offline-only' });
    fireEvent.click(offlineCheckbox);
    expect(offlineCheckbox.checked).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Export HTML Map' }));
    await waitFor(() => {
      expect(bridge.exportArchive).toHaveBeenCalledWith({
        outPath: '/exports/combined.html',
        format: 'html',
        includeGaze: true,
        offline: true,
      });
    });
  });

  it('supports switching formats, selecting specific flights, and switching sub-tabs', async () => {
    const bridge = installBridge();
    render(
      <LanguageProvider locale="en">
        <ShareConnectView
          allFlights={[AUSTRIA_FLIGHT, OTHER_FLIGHT]}
          atlasFlights={[AUSTRIA_FLIGHT, OTHER_FLIGHT]}
          selectedClipPath={null}
          scanning={false}
          hasFolders={true}
          mapStyle="satellite"
          dateFormat={DATE_FORMAT}
          onAddFolder={vi.fn()}
        />
      </LanguageProvider>,
    );

    fireEvent.click(screen.getByRole('radio', { name: /GeoJSON/i }));
    expect(screen.getByRole('button', { name: 'Export Combined Track (.geojson)' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Selected flights/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Other_Coast\.MP4/i }));
    expect(screen.getByText('Privacy Preview · Selected flights (1)')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Export Combined Track (.geojson)' }));
    await waitFor(() => {
      expect(bridge.exportArchive).toHaveBeenCalledWith({
        outPath: '/exports/combined.geojson',
        format: 'geojson',
        flightIds: ['flight-other'],
      });
    });

    fireEvent.click(screen.getByRole('tab', { name: 'Connect AI Assistants' }));
    expect(screen.getByRole('heading', { name: 'Allowed Folders' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Connect Your Assistant' })).toBeTruthy();
  });

  it('shows custom flight names in the Selected flights picker', () => {
    installBridge();
    render(
      <LanguageProvider locale="en">
        <ShareConnectView
          allFlights={[{ ...AUSTRIA_FLIGHT, name: 'Hochosterwitz Castle' }, OTHER_FLIGHT]}
          atlasFlights={[{ ...AUSTRIA_FLIGHT, name: 'Hochosterwitz Castle' }, OTHER_FLIGHT]}
          selectedClipPath={null}
          scanning={false}
          hasFolders={true}
          mapStyle="satellite"
          dateFormat={DATE_FORMAT}
          onAddFolder={vi.fn()}
        />
      </LanguageProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Selected flights/i }));
    expect(screen.getByRole('checkbox', { name: /Hochosterwitz Castle/i })).toBeTruthy();
  });

  it('prompts before replacing an existing file and shows empty state when library has no folders', async () => {
    const bridge = installBridge();
    bridge.pickArchiveExportOutput.mockResolvedValueOnce({
      ok: true,
      path: '/exports/existing.gpx',
      exists: true,
    });

    const { rerender } = render(
      <LanguageProvider locale="en">
        <ShareConnectView
          allFlights={[AUSTRIA_FLIGHT]}
          atlasFlights={[AUSTRIA_FLIGHT]}
          selectedClipPath={null}
          scanning={false}
          hasFolders={true}
          mapStyle="satellite"
          dateFormat={DATE_FORMAT}
          onAddFolder={vi.fn()}
        />
      </LanguageProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Export Combined Track (.gpx)' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Replace file' })).toBeTruthy();
    });
    expect(bridge.exportArchive).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Replace file' }));
    await waitFor(() => {
      expect(bridge.exportArchive).toHaveBeenCalledTimes(1);
    });

    rerender(
      <LanguageProvider locale="en">
        <ShareConnectView
          allFlights={[]}
          atlasFlights={[]}
          selectedClipPath={null}
          scanning={false}
          hasFolders={false}
          mapStyle="satellite"
          dateFormat={DATE_FORMAT}
          onAddFolder={vi.fn()}
        />
      </LanguageProvider>,
    );
    expect(
      screen.getByText('Add a footage folder to preview and export combined flight tracks.'),
    ).toBeTruthy();
  });

  it('warns inline when privacy redaction removes every trackpoint and clears when lowered', () => {
    installBridge();
    const shortFlight: ArchiveFlightDto = {
      ...AUSTRIA_FLIGHT,
      flightId: 'flight-short',
      name: 'Short Hover',
      clips: [
        {
          ...AUSTRIA_FLIGHT.clips[0],
          path: '/flights/short/DJI_0001.MP4',
          track: [
            [
              { lat: 46.75, lon: 14.45, tSec: 0 },
              { lat: 46.7503, lon: 14.45, tSec: 5 },
              { lat: 46.7505, lon: 14.45, tSec: 10 },
            ],
          ],
        },
      ],
    };

    render(
      <LanguageProvider locale="en">
        <ShareConnectView
          allFlights={[shortFlight]}
          atlasFlights={[shortFlight]}
          selectedClipPath={null}
          scanning={false}
          hasFolders={true}
          mapStyle="satellite"
          dateFormat={DATE_FORMAT}
          onAddFolder={vi.fn()}
        />
      </LanguageProvider>,
    );

    expect(
      screen.queryByText(/privacy radius removes every trackpoint in this scope/i),
    ).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: '50 m (Recommended)' }));
    expect(
      screen.getByText(/50 m privacy radius removes every trackpoint in this scope/i),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Off (0 m)' }));
    expect(
      screen.queryByText(/privacy radius removes every trackpoint in this scope/i),
    ).toBeNull();
  });
});
