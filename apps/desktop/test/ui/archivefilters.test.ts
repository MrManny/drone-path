import { describe, expect, it } from 'vitest';

import type { ArchiveFlightDto } from '../../shared/ipc.js';
import {
  activeFilterChips,
  CLEARED_ARCHIVE_FILTERS,
  clearFilterChip,
  countActiveFilters,
  countPopoverFilters,
  DEFAULT_ARCHIVE_FILTERS,
  filterFlightsBySearch,
  flightMatchesFilters,
  isDateRangeValid,
  parseLocationPoint,
} from '../../ui/lib/archivefilters.js';

function makeFlight(
  flightId: string,
  clipPath: string,
  options: {
    cameraCreationTime?: string | null;
    durationSec?: number;
    fixCount?: number;
    lat?: number;
    lon?: number;
    startMs?: number | null;
  } = {},
): ArchiveFlightDto {
  const hasGps = (options.fixCount ?? 3) > 0;
  const lat = options.lat ?? 46.6;
  const lon = options.lon ?? 14.2;
  return {
    flightId,
    ...(options.startMs !== undefined ? { startMs: options.startMs } : {}),
    clips: [
      {
        path: clipPath,
        mediaType: 'video',
        size: 1024,
        mtimeMs: 1000,
        status: hasGps ? 'ok' : 'no-gps',
        availability: 'online',
        video: {
          fps: { num: 30, den: 1, value: 30, str: '30' },
          frames: 300,
          width: 1920,
          height: 1080,
          durationSec: options.durationSec ?? 10,
        },
        cameraCreationTime: options.cameraCreationTime === undefined ? '2026-01-05T10:00:00Z' : options.cameraCreationTime,
        telemetry: hasGps
          ? { source: 'srt', method: 'srt-cues', fixCount: options.fixCount ?? 3, noLock: 0, trackDistanceM: 120 }
          : null,
        bbox: hasGps ? { minLat: lat, maxLat: lat + 0.005, minLon: lon, maxLon: lon + 0.005 } : null,
        track: hasGps
          ? [[{ lat, lon, tSec: 0 }, { lat: lat + 0.005, lon: lon + 0.005, tSec: 10 }]]
          : [],
        error: null,
        splitFromKey: null,
      },
    ],
  };
}

describe('archivefilters', () => {
  it('parses coordinate queries and rejects out-of-range or non-coordinate inputs', () => {
    expect(parseLocationPoint(' 46.605, 14.205 ')).toEqual({ lat: 46.605, lon: 14.205 });
    expect(parseLocationPoint('-33.86 151.20')).toEqual({ lat: -33.86, lon: 151.2 });
    expect(parseLocationPoint('91, 0')).toBeNull();
    expect(parseLocationPoint('0, 181')).toBeNull();
    expect(parseLocationPoint('Harbor')).toBeNull();
  });

  it('validates date ranges and counts active filters across all dimensions', () => {
    expect(isDateRangeValid('', '')).toBe(true);
    expect(isDateRangeValid('2026-01-05', '2026-01-05')).toBe(true);
    expect(isDateRangeValid('2026-01-05', '2026-01-10')).toBe(true);
    expect(isDateRangeValid('2026-01-10', '2026-01-05')).toBe(false);

    // Auto-sync map view is enabled by default; popover filters start at 0.
    expect(DEFAULT_ARCHIVE_FILTERS.inMapView).toBe(true);
    expect(countPopoverFilters(DEFAULT_ARCHIVE_FILTERS)).toBe(0);
    expect(countActiveFilters(DEFAULT_ARCHIVE_FILTERS)).toBe(1);
    expect(countActiveFilters(CLEARED_ARCHIVE_FILTERS)).toBe(0);
    expect(
      countActiveFilters({
        ...DEFAULT_ARCHIVE_FILTERS,
        minDurationSec: 5,
        maxDurationSec: 20,
        gps: 'yes',
        fromDate: '2026-01-01',
        toDate: '',
        inMapView: true,
        location: 'Harbor',
        availability: 'offline',
        mediaType: 'video',
        folderRoot: 'E:\\Drone\\Harbor',
        shotType: 'orbit',
      }),
    ).toBe(9);

    const narrowed = {
      ...DEFAULT_ARCHIVE_FILTERS,
      availability: 'offline' as const,
      mediaType: 'photo' as const,
      gps: 'yes' as const,
    };
    expect(activeFilterChips(DEFAULT_ARCHIVE_FILTERS)).toEqual([]);
    expect(activeFilterChips(narrowed).map((c) => c.kind)).toEqual(['availability', 'mediaType', 'gps']);
    expect(clearFilterChip(narrowed, 'availability')).toEqual({ ...narrowed, availability: 'all' });
    expect(clearFilterChip(narrowed, 'mediaType')).toEqual({ ...narrowed, mediaType: 'all' });
  });

  it('filters by availability, folder root, and shot type clip paths', () => {
    const online = makeFlight('online', 'E:\\Drone\\Harbor\\DJI_0001.MP4');
    const offline = makeFlight('offline', 'E:\\Drone\\External\\DJI_0002.MP4');
    offline.clips[0].availability = 'offline';

    expect(flightMatchesFilters(online, { ...DEFAULT_ARCHIVE_FILTERS, availability: 'online' })).toBe(true);
    expect(flightMatchesFilters(offline, { ...DEFAULT_ARCHIVE_FILTERS, availability: 'online' })).toBe(false);
    expect(flightMatchesFilters(offline, { ...DEFAULT_ARCHIVE_FILTERS, availability: 'offline' })).toBe(true);
    expect(flightMatchesFilters(online, { ...DEFAULT_ARCHIVE_FILTERS, availability: 'offline' })).toBe(false);

    expect(flightMatchesFilters(online, { ...DEFAULT_ARCHIVE_FILTERS, folderRoot: 'E:\\Drone\\Harbor' })).toBe(true);
    expect(flightMatchesFilters(offline, { ...DEFAULT_ARCHIVE_FILTERS, folderRoot: 'E:\\Drone\\Harbor' })).toBe(false);

    const orbitClips = new Set(['E:\\Drone\\Harbor\\DJI_0001.MP4']);
    expect(flightMatchesFilters(online, { ...DEFAULT_ARCHIVE_FILTERS, shotType: 'orbit' }, null, null, orbitClips)).toBe(true);
    expect(flightMatchesFilters(offline, { ...DEFAULT_ARCHIVE_FILTERS, shotType: 'orbit' }, null, null, orbitClips)).toBe(false);
  });

  it('matches date ranges, map view bounds, and folder/coordinate location queries', () => {
    const harbor = makeFlight('harbor', 'E:\\Drone\\Harbor\\DJI_0001.MP4', {
      cameraCreationTime: '2026-01-01T10:00:00Z',
      lat: 46.6,
      lon: 14.2,
    });
    const alps = makeFlight('alps', 'E:\\Drone\\Alps\\DJI_0002.MP4', {
      cameraCreationTime: '2026-01-10T10:00:00Z',
      lat: 47.2,
      lon: 11.4,
    });
    const undated = makeFlight('undated', 'E:\\Drone\\Undated\\DJI_0003.MP4', {
      cameraCreationTime: null,
      fixCount: 0,
    });

    expect(flightMatchesFilters(harbor, { ...DEFAULT_ARCHIVE_FILTERS, fromDate: '2026-01-01', toDate: '2026-01-01' })).toBe(true);
    expect(flightMatchesFilters(alps, { ...DEFAULT_ARCHIVE_FILTERS, fromDate: '2026-01-01', toDate: '2026-01-05' })).toBe(false);
    expect(flightMatchesFilters(undated, { ...DEFAULT_ARCHIVE_FILTERS, fromDate: '2026-01-01' })).toBe(false);
    const unparsedStart = makeFlight('unparsed', 'E:\\Drone\\Harbor\\DJI_0004.MP4', {
      cameraCreationTime: '2026-01-01T10:00:00Z',
      startMs: null,
    });
    expect(flightMatchesFilters(unparsedStart, { ...DEFAULT_ARCHIVE_FILTERS, fromDate: '2026-01-01', toDate: '2026-01-01' })).toBe(true);

    const harborMapBounds = { minLat: 46.5, maxLat: 46.7, minLon: 14.1, maxLon: 14.3 };
    expect(flightMatchesFilters(harbor, { ...DEFAULT_ARCHIVE_FILTERS, inMapView: true }, harborMapBounds)).toBe(true);
    expect(flightMatchesFilters(alps, { ...DEFAULT_ARCHIVE_FILTERS, inMapView: true }, harborMapBounds)).toBe(false);
    expect(flightMatchesFilters(undated, { ...DEFAULT_ARCHIVE_FILTERS, inMapView: true }, harborMapBounds)).toBe(false);

    expect(flightMatchesFilters(alps, { ...DEFAULT_ARCHIVE_FILTERS, location: 'alps' })).toBe(true);
    expect(flightMatchesFilters(harbor, { ...DEFAULT_ARCHIVE_FILTERS, location: 'alps' })).toBe(false);
    expect(flightMatchesFilters(harbor, { ...DEFAULT_ARCHIVE_FILTERS, location: '46.602, 14.202' })).toBe(true);
    expect(flightMatchesFilters(alps, { ...DEFAULT_ARCHIVE_FILTERS, location: '46.602, 14.202' })).toBe(false);
  });

  it('filters flights and clips by filename search', () => {
    const multi: ArchiveFlightDto = {
      flightId: 'multi',
      clips: [
        makeFlight('a', 'E:\\Drone\\DJI_0001.MP4').clips[0],
        makeFlight('b', 'E:\\Drone\\DJI_0002.MP4').clips[0],
      ],
    };
    const other = makeFlight('other', 'E:\\Drone\\DJI_0003.MP4');

    const all = [multi, other];
    expect(filterFlightsBySearch(all, '  ')).toBe(all);
    const narrowed = filterFlightsBySearch([multi, other], '0002');
    expect(narrowed).toHaveLength(1);
    expect(narrowed[0].clips.map((c) => c.path)).toEqual(['E:\\Drone\\DJI_0002.MP4']);
  });

  it('matches filename or tag in text search but only a complete tag in the chip filter', () => {
    const castle = makeFlight('castle', 'E:\\Drone\\DJI_0001.MP4');
    const garden = makeFlight('garden', 'E:\\Drone\\DJI_0002.MP4');
    const filename = makeFlight('filename', 'E:\\Drone\\Castle.MP4');
    castle.clips[0].tags = ['Castle', 'Ä'];
    garden.clips[0].tags = ['Castle gardens'];
    const flights = [castle, garden, filename];

    expect(filterFlightsBySearch(flights, '  CASTLE ')).toEqual(flights);
    expect(filterFlightsBySearch(flights, '', ['CASTLE'])).toEqual([castle]);
    expect(filterFlightsBySearch(flights, 'a\u0308')).toEqual([castle]);
    expect(filterFlightsBySearch(flights, '', ['ä'])).toEqual([castle]);
  });

  it('requires every tag on the same recording and still applies filename search', () => {
    const both = makeFlight('both', 'DJI_0001.MP4');
    both.clips[0].tags = ['Castle', 'Ä'];
    const castle = makeFlight('castle', 'DJI_0002.MP4');
    castle.clips[0].tags = ['Castle'];
    const other = makeFlight('other', 'DJI_0003.MP4');
    other.clips[0].tags = ['Ä'];
    const split = { flightId: 'split', clips: [...castle.clips, ...other.clips] };
    const filters = ['CASTLE', 'a\u0308'];
    expect(filterFlightsBySearch([both, split], '', filters)).toEqual([both]);
    expect(filterFlightsBySearch([both, split], '0001', filters)).toEqual([both]);
    expect(filterFlightsBySearch([both, split], '0002', filters)).toEqual([]);
  });

  it('excludes U-shaped tracks that wrap the viewport without entering it', () => {
    const uFlight: ArchiveFlightDto = {
      flightId: 'u-shape',
      clips: [
        {
          ...makeFlight('u', 'E:\\Drone\\u.mp4').clips[0],
          bbox: { minLat: 46.0, maxLat: 47.0, minLon: 14.0, maxLon: 15.0 },
          track: [
            [
              { lat: 46.1, lon: 14.1, tSec: 0 },
              { lat: 46.1, lon: 14.9, tSec: 1 },
              { lat: 46.9, lon: 14.9, tSec: 2 },
              { lat: 46.9, lon: 14.1, tSec: 3 },
            ],
          ],
        },
      ],
    };
    const crossingFlight: ArchiveFlightDto = {
      flightId: 'crossing',
      clips: [
        {
          ...makeFlight('c', 'E:\\Drone\\cross.mp4').clips[0],
          bbox: { minLat: 46.0, maxLat: 47.0, minLon: 14.0, maxLon: 15.0 },
          track: [
            [
              { lat: 46.0, lon: 14.0, tSec: 0 },
              { lat: 47.0, lon: 15.0, tSec: 1 },
            ],
          ],
        },
      ],
    };
    const centerViewport = { minLat: 46.3, maxLat: 46.7, minLon: 14.3, maxLon: 14.7 };
    expect(
      flightMatchesFilters(uFlight, { ...DEFAULT_ARCHIVE_FILTERS, inMapView: true }, centerViewport),
    ).toBe(false);
    expect(
      flightMatchesFilters(crossingFlight, { ...DEFAULT_ARCHIVE_FILTERS, inMapView: true }, centerViewport),
    ).toBe(true);
  });

  it('handles antimeridian-crossing tracks accurately across Greenwich and 179.5 deg views', () => {
    const antimeridianFlight: ArchiveFlightDto = {
      flightId: 'dateline',
      clips: [
        {
          ...makeFlight('dateline', 'E:\\Drone\\dateline.mp4').clips[0],
          // Raw un-wrapped bbox spanning [-179.8, 179.8] as stored before circular resolution.
          bbox: { minLat: 10.0, maxLat: 10.2, minLon: -179.8, maxLon: 179.8 },
          track: [
            [
              { lat: 10.1, lon: 179.8, tSec: 0 },
              { lat: 10.1, lon: -179.8, tSec: 1 },
            ],
          ],
        },
      ],
    };

    const greenwichView = { minLat: 9.5, maxLat: 10.5, minLon: -1.0, maxLon: 1.0 };
    const near1795View = { minLat: 9.5, maxLat: 10.5, minLon: 179.4, maxLon: 179.6 };
    const crossingView = { minLat: 9.5, maxLat: 10.5, minLon: 179.5, maxLon: -179.5 };
    const eastEdgeView = { minLat: 9.5, maxLat: 10.5, minLon: 179.7, maxLon: 180.0 };

    expect(
      flightMatchesFilters(antimeridianFlight, { ...DEFAULT_ARCHIVE_FILTERS, inMapView: true }, greenwichView),
    ).toBe(false);
    expect(
      flightMatchesFilters(antimeridianFlight, { ...DEFAULT_ARCHIVE_FILTERS, inMapView: true }, near1795View),
    ).toBe(false);
    expect(
      flightMatchesFilters(antimeridianFlight, { ...DEFAULT_ARCHIVE_FILTERS, inMapView: true }, crossingView),
    ).toBe(true);
    expect(
      flightMatchesFilters(antimeridianFlight, { ...DEFAULT_ARCHIVE_FILTERS, inMapView: true }, eastEdgeView),
    ).toBe(true);
  });

  it('uses authoritative indexed clip matches when provided for coordinate location filters', () => {
    const distantOverview = makeFlight('distant-overview', 'E:\\Drone\\many_segments.mp4', {
      lat: 10.0,
      lon: 10.0,
    });
    const matchedIds = new Set(['E:\\Drone\\many_segments.mp4']);
    expect(
      flightMatchesFilters(
        distantOverview,
        { ...DEFAULT_ARCHIVE_FILTERS, location: '46.602, 14.202' },
        null,
        matchedIds,
      ),
    ).toBe(true);
    expect(
      flightMatchesFilters(
        distantOverview,
        { ...DEFAULT_ARCHIVE_FILTERS, location: '46.602, 14.202' },
        null,
        new Set(),
      ),
    ).toBe(false);
  });
});
