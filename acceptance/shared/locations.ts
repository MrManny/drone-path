import type { LatLon } from 'drone-path-core/geo';
import type { TrackRecord } from 'drone-path-core/track';

export interface RouteWaypoint extends LatLon {
  tSec: number;
  altAbs?: number;
}

export const NAMED_LOCATIONS: Readonly<Record<string, LatLon>> = {
  'Lakeside Pier': { lat: 46.6195, lon: 14.2635 },
  'Open Water': { lat: 46.55, lon: 14.15 },
};

export const NAMED_ROUTES: Readonly<Record<string, readonly RouteWaypoint[]>> = {
  'Harbor Promenade': [
    { lat: 46.61966, lon: 14.2615, tSec: 0, altAbs: 455 },
    { lat: 46.61966, lon: 14.2635, tSec: 1, altAbs: 455 },
    { lat: 46.61966, lon: 14.2655, tSec: 2, altAbs: 455 },
  ],
  'South Jetty': [
    { lat: 46.61874, lon: 14.262, tSec: 0, altAbs: 452 },
    { lat: 46.61874, lon: 14.2635, tSec: 1, altAbs: 452 },
    { lat: 46.61874, lon: 14.265, tSec: 2, altAbs: 452 },
  ],
  // Two diagonals that cross at 46.61966, 14.2635 at 0.5 s and again at 1.75 s.
  'Harbor Crossing': [
    { lat: 46.61906, lon: 14.2615, tSec: 0, altAbs: 455 },
    { lat: 46.62026, lon: 14.2655, tSec: 1, altAbs: 455 },
    { lat: 46.61906, lon: 14.2655, tSec: 1.25, altAbs: 455 },
    { lat: 46.62026, lon: 14.2615, tSec: 2.25, altAbs: 455 },
  ],
  // Starts where Harbor Promenade ends, so the two can chain into one flight.
  'Harbor Return': [
    { lat: 46.61966, lon: 14.2655, tSec: 0, altAbs: 455 },
    { lat: 46.61966, lon: 14.2635, tSec: 1, altAbs: 455 },
    { lat: 46.61966, lon: 14.2615, tSec: 2, altAbs: 455 },
  ],
  'Alpine Ridge': [
    { lat: 46.685, lon: 14.35, tSec: 0, altAbs: 620 },
    { lat: 46.686, lon: 14.352, tSec: 2, altAbs: 625 },
  ],
  'Mountain Overlook': [
    { lat: 46.6285, lon: 14.276, tSec: 0, altAbs: 510 },
    { lat: 46.629, lon: 14.2775, tSec: 1, altAbs: 512 },
    { lat: 46.6295, lon: 14.279, tSec: 2, altAbs: 515 },
  ],
};

export function resolveLocation(name: string): LatLon {
  const location = NAMED_LOCATIONS[name];
  if (!location) {
    throw new Error(`unknown acceptance location '${name}'`);
  }
  return location;
}

export function resolveRoute(name: string): readonly RouteWaypoint[] {
  const route = NAMED_ROUTES[name];
  if (!route) {
    throw new Error(`unknown acceptance route '${name}'`);
  }
  return route;
}

export function routeToTrackRecords(route: readonly RouteWaypoint[]): TrackRecord[] {
  return route.map((point) => ({
    lat: point.lat,
    lng: point.lon,
    tSec: point.tSec,
    ...(point.altAbs !== undefined ? { altAbs: point.altAbs } : {}),
  }));
}
