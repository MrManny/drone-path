import { describe, expect, it } from 'vitest';

import type { ArchiveFlightDto } from '../../shared/ipc.js';
import {
  buildPrivacyPreview,
  buildShareExportRequest,
  clampPrivacyRadiusM,
  countFlightTags,
  DEFAULT_PRIVACY_RADIUS_M,
  endpointsAreCoincident,
  extractFlightEndpoints,
  filterFlightsByTag,
  formatFromOutputPath,
  MAX_PRIVACY_RADIUS_M,
  RECOMMENDED_PRIVACY_RADIUS_M,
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

// ~1.1 km north-south track so 150 m redaction leaves a clear middle section.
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

  it('extracts takeoff and landing endpoints per flight and builds kept vs omitted geometry', () => {
    const endpoints = extractFlightEndpoints([AUSTRIA_FLIGHT]);
    expect(endpoints).toEqual([
      { flightId: 'flight-austria', kind: 'takeoff', point: { lat: 46.75, lon: 14.45 } },
      { flightId: 'flight-austria', kind: 'landing', point: { lat: 46.76, lon: 14.45 } },
    ]);

    const redactedPreview = buildPrivacyPreview([AUSTRIA_FLIGHT], 150);
    expect(redactedPreview.endpoints).toHaveLength(2);
    expect(redactedPreview.keptSegments.length).toBeGreaterThan(0);
    expect(redactedPreview.omittedSegments.length).toBeGreaterThan(0);
    expect(redactedPreview.totalPoints).toBe(6);
    expect(redactedPreview.keptPointCount).toBeGreaterThan(0);
    expect(redactedPreview.keptPointCount).toBeLessThan(redactedPreview.totalPoints);
    expect(redactedPreview.bounds).not.toBeNull();

    const unredactedPreview = buildPrivacyPreview([AUSTRIA_FLIGHT], 0);
    expect(unredactedPreview.endpoints).toEqual([]);
    expect(unredactedPreview.omittedSegments).toEqual([]);
    expect(unredactedPreview.keptSegments).toHaveLength(1);
    expect(unredactedPreview.keptSegments[0]).toHaveLength(6);
    expect(unredactedPreview.totalPoints).toBe(6);
    expect(unredactedPreview.keptPointCount).toBe(6);
  });

  it('reports zero kept points when redaction removes every trackpoint of a short flight', () => {
    const shortFlight = makeFlight('flight-short', [
      { lat: 46.75, lon: 14.45, tSec: 0 },
      { lat: 46.7503, lon: 14.45, tSec: 5 },
      { lat: 46.7505, lon: 14.45, tSec: 10 },
    ]);
    const redacted = buildPrivacyPreview([shortFlight], 150);
    expect(redacted.totalPoints).toBe(3);
    expect(redacted.keptPointCount).toBe(0);
    expect(redacted.keptSegments).toEqual([]);
    expect(redacted.keptPoints).toEqual([]);

    const unredacted = buildPrivacyPreview([shortFlight], 0);
    expect(unredacted.totalPoints).toBe(3);
    expect(unredacted.keptPointCount).toBe(3);
  });

  it('uses full-flight endpoints when previewing a clip-filtered flight', () => {
    const middleClipOnly = makeFlight('flight-austria', [
      { lat: 46.753, lon: 14.45, tSec: 15 },
      { lat: 46.755, lon: 14.45, tSec: 25 },
      { lat: 46.757, lon: 14.45, tSec: 32 },
    ]);
    const preview = buildPrivacyPreview([middleClipOnly], 150, [AUSTRIA_FLIGHT]);
    expect(preview.endpoints).toEqual([
      { flightId: 'flight-austria', kind: 'takeoff', point: { lat: 46.75, lon: 14.45 } },
      { flightId: 'flight-austria', kind: 'landing', point: { lat: 46.76, lon: 14.45 } },
    ]);
    // Middle clip is >300 m from both real endpoints, so nothing is omitted.
    expect(preview.omittedSegments).toEqual([]);
    expect(preview.keptSegments).toHaveLength(1);
  });

  it('preserves isolated surviving GPS fixes in keptPoints', () => {
    const singleFixFlight = makeFlight('flight-single', [{ lat: 46.755, lon: 14.45, tSec: 0 }]);
    const unredacted = buildPrivacyPreview([singleFixFlight], 0);
    expect(unredacted.keptPoints).toEqual([{ lat: 46.755, lon: 14.45 }]);

    // Isolated middle fix survives redaction when endpoints are >150 m away.
    const isolatedSurviving = makeFlight('flight-isolated', [
      { lat: 46.75, lon: 14.45, tSec: 0 },
      { lat: 46.755, lon: 14.45, tSec: 20 },
      { lat: 46.76, lon: 14.45, tSec: 40 },
    ]);
    const redacted = buildPrivacyPreview([isolatedSurviving], 150);
    expect(redacted.keptPoints).toEqual([{ lat: 46.755, lon: 14.45 }]);
  });

  it('applies privacy redaction accurately across the antimeridian', () => {
    const antimeridianFlight = makeFlight('flight-antimeridian', [
      { lat: 0, lon: 179.9995, tSec: 0 },
      { lat: 0, lon: -179.9995, tSec: 5 },
      { lat: 0, lon: -179.995, tSec: 20 },
      { lat: 0, lon: -179.99, tSec: 40 },
    ]);
    const preview = buildPrivacyPreview([antimeridianFlight], 150);
    // Point at -179.9995 is ~111 m across the antimeridian from takeoff (179.9995), so it must be omitted.
    const allKeptLons = [
      ...preview.keptSegments.flat().map((p) => p.lon),
      ...preview.keptPoints.map((p) => p.lon),
    ];
    expect(allKeptLons).not.toContain(-179.9995);
    expect(allKeptLons).toContain(-179.995);
  });

  it('detects coincident takeoff and landing points', () => {
    expect(endpointsAreCoincident({ lat: 46.75, lon: 14.45 }, { lat: 46.75005, lon: 14.45 })).toBe(true);
    expect(endpointsAreCoincident({ lat: 46.75, lon: 14.45 }, { lat: 46.76, lon: 14.45 })).toBe(false);
  });

  it('clamps privacy radius and builds export requests disabling gaze when redacted', () => {
    expect(DEFAULT_PRIVACY_RADIUS_M).toBe(0);
    expect(RECOMMENDED_PRIVACY_RADIUS_M).toBe(50);
    expect(MAX_PRIVACY_RADIUS_M).toBe(250);
    expect(clampPrivacyRadiusM(-20)).toBe(0);
    expect(clampPrivacyRadiusM(999)).toBe(250);
    expect(clampPrivacyRadiusM(250)).toBe(250);
    expect(clampPrivacyRadiusM(50)).toBe(50);
    expect(clampPrivacyRadiusM(Number.NaN)).toBe(0);
    expect(formatFromOutputPath('/out/trip.kmz', 'gpx')).toBe('kmz');
    expect(formatFromOutputPath('/out/trip.unknown', 'geojson')).toBe('geojson');

    const resolvedScope = { flights: [AUSTRIA_FLIGHT], flightIds: ['flight-austria'] };
    expect(
      buildShareExportRequest({
        outPath: '/out/austria.gpx',
        format: 'gpx',
        resolvedScope,
        redactRadiusM: 150,
      }),
    ).toEqual({
      outPath: '/out/austria.gpx',
      format: 'gpx',
      flightIds: ['flight-austria'],
      redactLaunchM: 150,
    });

    expect(
      buildShareExportRequest({
        outPath: '/out/map.html',
        format: 'html',
        resolvedScope,
        redactRadiusM: 150,
        offline: true,
        includeGaze: true,
      }),
    ).toEqual({
      outPath: '/out/map.html',
      format: 'html',
      flightIds: ['flight-austria'],
      redactLaunchM: 150,
      includeGaze: false,
      offline: true,
    });

    expect(
      buildShareExportRequest({
        outPath: '/out/map.html',
        format: 'html',
        resolvedScope,
        redactRadiusM: 0,
        offline: false,
        includeGaze: true,
      }),
    ).toEqual({
      outPath: '/out/map.html',
      format: 'html',
      flightIds: ['flight-austria'],
      includeGaze: true,
      offline: false,
    });
  });

  it('counts unsplit recorded points so antimeridian split vertices cannot mask zero kept trackpoints', () => {
    const datelineFlight = makeFlight('flight-dateline', [
      { lat: 0, lon: 179.999, tSec: 0 },
      { lat: 0, lon: -179.999, tSec: 5 },
    ]);

    const redacted = buildPrivacyPreview([datelineFlight], 50);
    expect(redacted.totalPoints).toBe(2);
    expect(redacted.keptPointCount).toBe(0);

    const unredacted = buildPrivacyPreview([datelineFlight], 0);
    expect(unredacted.totalPoints).toBe(2);
    expect(unredacted.keptPointCount).toBe(2);
  });
});
