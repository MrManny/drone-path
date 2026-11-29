import { DEG_TO_RAD, EARTH_RADIUS_M, wrapLongitude } from 'drone-path-core/geo';
import type { Bbox } from 'drone-path-core/geo';

const METERS_PER_DEGREE = DEG_TO_RAD * EARTH_RADIUS_M;
const PADDING_M = 500;
const MAX_SIDE_M = 12_000;
const MAX_AREA_M2 = 36_000_000;
const MAX_LATITUDE = 85.0511287;
const PRECISION = 100_000;

export function isBuildingBounds(bounds: Bbox): boolean {
  if (!bounds || ![bounds.minLat, bounds.maxLat, bounds.minLon, bounds.maxLon].every(Number.isFinite)) return false;
  const { minLat, maxLat, minLon, maxLon } = bounds;
  if (minLat < -MAX_LATITUDE || maxLat > MAX_LATITUDE || minLat >= maxLat) return false;
  // Keep east unwrapped until the Overpass query splits at the dateline.
  if (minLon < -180 || minLon >= 180 || maxLon <= minLon || maxLon > minLon + 180) return false;
  const closestToEquator = Math.max(minLat, Math.min(0, maxLat));
  const width = (maxLon - minLon) * METERS_PER_DEGREE * Math.cos(closestToEquator * DEG_TO_RAD);
  const height = (maxLat - minLat) * METERS_PER_DEGREE;
  return Math.max(width, height) <= MAX_SIDE_M && width * height <= MAX_AREA_M2;
}

export function flightBuildingBounds(latitudes: readonly number[], longitudes: readonly number[]): Bbox | null {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  let previous: number | undefined;
  for (let i = 0; i < latitudes.length; i++) {
    const lat = latitudes[i];
    const lon = longitudes[i];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const unwrapped = previous === undefined ? lon : lon + 360 * Math.round((previous - lon) / 360);
    previous = unwrapped;
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
    minLon = Math.min(minLon, unwrapped);
    maxLon = Math.max(maxLon, unwrapped);
  }
  if (previous === undefined) return null;

  const latPadding = PADDING_M / METERS_PER_DEGREE;
  const nearestEquator = Math.max(minLat, Math.min(0, maxLat));
  const lonPadding = latPadding / Math.cos(nearestEquator * DEG_TO_RAD);
  const lower = (n: number) => Math.ceil(n * PRECISION) / PRECISION;
  const upper = (n: number) => Math.floor(n * PRECISION) / PRECISION;
  const west = lower(minLon - lonPadding);
  const normalizedWest = wrapLongitude(west === 180 ? -180 : west);
  const bounds = {
    minLat: Math.max(-MAX_LATITUDE, lower(minLat - latPadding)),
    maxLat: Math.min(MAX_LATITUDE, upper(maxLat + latPadding)),
    minLon: normalizedWest,
    maxLon: upper(maxLon + lonPadding) + normalizedWest - west,
  };
  return isBuildingBounds(bounds) ? bounds : null;
}
