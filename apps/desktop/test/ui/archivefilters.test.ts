import { describe, expect, it } from 'vitest';

import type { ArchiveFlightDto } from '../../shared/ipc.js';
import {
  countActiveFilters,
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

    expect(countActiveFilters(DEFAULT_ARCHIVE_FILTERS)).toBe(0);
    expect(
      countActiveFilters({
        minDurationSec: 5,
        maxDurationSec: 20,
        gps: 'yes',
        fromDate: '2026-01-01',
        toDate: '',
        inMapView: true,
        location: 'Harbor',
      }),
    ).toBe(5);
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

    expect(filterFlightsBySearch([multi, other], '')).toHaveLength(2);
    const narrowed = filterFlightsBySearch([multi, other], '0002');
    expect(narrowed).toHaveLength(1);
    expect(narrowed[0].clips.map((c) => c.path)).toEqual(['E:\\Drone\\DJI_0002.MP4']);
  });
});
