import { describe, expect, it } from 'vitest';

import type { ArchiveFlightDto } from '../../shared/ipc.js';
import {
  buildShareExportRequest,
  buildSharePreview,
  countFlightTags,
  filterFlightsByTag,
  formatFromOutputPath,
  resolveShareScope,
} from '../../ui/lib/sharetracks.js';

function makeFlight(
  flightId: string,
  points: readonly { lat: number; lon: number; tSec: number }[],
  tags: string[] = [],
): ArchiveFlightDto {
  return {
    flightId,
    startMs: 1_770_000_000_000,
    clips: [
      {
        path: `/footage/${flightId}.MP4`,
        mediaType: 'video',
        size: 1024,
        mtimeMs: 1000,
        status: 'ok',
        availability: 'online',
        video: {
          fps: { num: 30, den: 1, value: 30, str: '30' },
          frames: 900,
          width: 1920,
          height: 1080,
          durationSec: 30,
        },
        cameraCreationTime: '2026-06-01T10:00:00Z',
        telemetry: { source: 'dvtm', method: 'dvtm', fixCount: points.length, noLock: 0, trackDistanceM: 1000 },
        bbox: points.length
          ? {
              minLat: Math.min(...points.map((p) => p.lat)),
              maxLat: Math.max(...points.map((p) => p.lat)),
              minLon: Math.min(...points.map((p) => p.lon)),
              maxLon: Math.max(...points.map((p) => p.lon)),
            }
          : null,
        track: points.length ? [[...points]] : [],
        tags,
        error: null,
        splitFromKey: null,
      },
    ],
  };
}

const AUSTRIA_FLIGHT = makeFlight(
  'flight-austria',
  [
    { lat: 46.75, lon: 14.45, tSec: 0 },
    { lat: 46.751, lon: 14.45, tSec: 5 },
    { lat: 46.753, lon: 14.45, tSec: 15 },
    { lat: 46.755, lon: 14.45, tSec: 25 },
    { lat: 46.758, lon: 14.45, tSec: 35 },
    { lat: 46.76, lon: 14.45, tSec: 45 },
  ],
  ['Austria 2026', 'Castle'],
);

const OTHER_FLIGHT = makeFlight(
  'flight-other',
  [
    { lat: 47.2, lon: 11.4, tSec: 0 },
    { lat: 47.205, lon: 11.4, tSec: 20 },
    { lat: 47.21, lon: 11.4, tSec: 40 },
  ],
  ['Other'],
);

describe('sharetracks pure helpers', () => {
  it('counts distinct flights per tag and sorts by flight count then name', () => {
    const secondAustria = makeFlight('flight-austria-2', [{ lat: 46.8, lon: 14.5, tSec: 0 }], ['austria 2026']);
    expect(countFlightTags([AUSTRIA_FLIGHT, OTHER_FLIGHT, secondAustria])).toEqual([
      { tag: 'Austria 2026', flightCount: 2 },
      { tag: 'Castle', flightCount: 1 },
      { tag: 'Other', flightCount: 1 },
    ]);
  });

  it('filters flights by tag case-insensitively', () => {
    expect(filterFlightsByTag([AUSTRIA_FLIGHT, OTHER_FLIGHT], 'austria 2026')).toEqual([AUSTRIA_FLIGHT]);
    expect(filterFlightsByTag([AUSTRIA_FLIGHT, OTHER_FLIGHT], null)).toEqual([]);
  });

  it('resolves all, atlas, tag, and selected scopes cleanly', () => {
    const allFlights = [AUSTRIA_FLIGHT, OTHER_FLIGHT];
    expect(
      resolveShareScope({
        scope: 'all',
        allFlights,
        atlasFlights: [OTHER_FLIGHT],
        atlasExportFlightIds: ['flight-other'],
        selectedTag: 'Austria 2026',
        selectedFlightIds: new Set(['flight-austria']),
      }),
    ).toEqual({ flights: allFlights });

    expect(
      resolveShareScope({
        scope: 'atlas',
        allFlights,
        atlasFlights: [OTHER_FLIGHT],
        atlasExportFlightIds: ['flight-other'],
        selectedTag: 'Austria 2026',
        selectedFlightIds: new Set(['flight-austria']),
      }),
    ).toEqual({ flights: [OTHER_FLIGHT], flightIds: ['flight-other'] });

    expect(
      resolveShareScope({
        scope: 'tag',
        allFlights,
        atlasFlights: allFlights,
        selectedTag: 'Austria 2026',
        selectedFlightIds: new Set(),
      }),
    ).toEqual({ flights: [AUSTRIA_FLIGHT], flightIds: ['flight-austria'] });

    expect(
      resolveShareScope({
        scope: 'selected',
        allFlights,
        atlasFlights: allFlights,
        selectedTag: null,
        selectedFlightIds: new Set(['flight-other']),
      }),
    ).toEqual({ flights: [OTHER_FLIGHT], flightIds: ['flight-other'] });
  });

  it('builds track segments, single-point fixes, and bounds for preview', () => {
    const preview = buildSharePreview([AUSTRIA_FLIGHT]);
    expect(preview.segments).toHaveLength(1);
    expect(preview.segments[0]).toHaveLength(6);
    expect(preview.points).toEqual([]);
    expect(preview.bounds).not.toBeNull();

    const singleFixFlight = makeFlight('flight-single', [{ lat: 46.755, lon: 14.45, tSec: 0 }]);
    const singlePreview = buildSharePreview([singleFixFlight]);
    expect(singlePreview.segments).toEqual([]);
    expect(singlePreview.points).toEqual([{ lat: 46.755, lon: 14.45 }]);
  });

  it('splits antimeridian-crossing tracks into separate preview segments', () => {
    const antimeridianFlight = makeFlight('flight-antimeridian', [
      { lat: 0, lon: 179.999, tSec: 0 },
      { lat: 0, lon: -179.999, tSec: 5 },
    ]);
    const preview = buildSharePreview([antimeridianFlight]);
    expect(preview.segments).toHaveLength(2);
  });

  it('builds export requests for track and HTML formats', () => {
    expect(formatFromOutputPath('/out/trip.kmz', 'gpx')).toBe('kmz');
    expect(formatFromOutputPath('/out/trip.unknown', 'geojson')).toBe('geojson');

    const resolvedScope = { flights: [AUSTRIA_FLIGHT], flightIds: ['flight-austria'] };
    expect(
      buildShareExportRequest({
        outPath: '/out/austria.gpx',
        format: 'gpx',
        resolvedScope,
      }),
    ).toEqual({
      outPath: '/out/austria.gpx',
      format: 'gpx',
      flightIds: ['flight-austria'],
    });

    expect(
      buildShareExportRequest({
        outPath: '/out/map.html',
        format: 'html',
        resolvedScope,
        offline: true,
        includeGaze: true,
      }),
    ).toEqual({
      outPath: '/out/map.html',
      format: 'html',
      flightIds: ['flight-austria'],
      includeGaze: true,
      offline: true,
    });
  });
});
