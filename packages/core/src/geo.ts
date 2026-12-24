export interface LatLon {
  lat: number;
  lon: number;
}

export interface Bbox {
  minLat: number;
  maxLat: number;
  minLon: number;
  maxLon: number;
}

export interface MercatorPixel {
  x: number;
  y: number;
}

export const EARTH_RADIUS_M = 6371008.8;
export const DEG_TO_RAD = Math.PI / 180;
export const RAD_TO_DEG = 180 / Math.PI;
export const METERS_PER_DEGREE = DEG_TO_RAD * EARTH_RADIUS_M;
export const MAX_MERCATOR_LAT = 85.05112878;

export function clampMercatorLatitude(lat: number): number {
  return Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
}

export function clampLatitude(lat: number): number {
  return Math.max(-90, Math.min(90, lat));
}

export function wrapLongitude(lon: number): number {
  if (lon < -180) return lon + 360;
  if (lon > 180) return lon - 360;
  return lon;
}

// Maps any finite longitude into [-180, 180); +180 becomes -180.
export function normalizeLongitude(lon: number): number {
  return ((lon + 180) % 360 + 360) % 360 - 180;
}

export function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

// Signed turn from `fromDeg` to `toDeg` in [-180, 180), taking the shorter way around.
export function shortestAngleDiffDeg(fromDeg: number, toDeg: number): number {
  return ((((toDeg - fromDeg + 540) % 360) + 360) % 360) - 180;
}

// Wraps map coordinates (e.g. Leaflet) that may lie any number of turns away into [-180, 180]:
// in-range values keep ±180, eastward half turns become +180, and non-finite input becomes 0.
export function wrapLongitudeAnyTurn(lon: number): number {
  if (!Number.isFinite(lon)) return 0;
  if (lon >= -180 && lon <= 180) return lon;
  const wrapped = normalizeLongitude(lon);
  return wrapped === -180 && lon > 0 ? 180 : wrapped;
}

// Shifts lon by whole turns to the copy nearest reference, so paths stay continuous across the antimeridian.
export function unwrapLongitude(lon: number, reference: number): number {
  return lon + 360 * Math.round((reference - lon) / 360);
}

// Flat-earth offset by meters north/east; null near the poles or when the offset leaves a sane range.
export function offsetLatLon(origin: LatLon, northM: number, eastM: number): LatLon | null {
  const cosLat = Math.cos(origin.lat * DEG_TO_RAD);
  if (cosLat <= 1e-9) return null;
  const lat = origin.lat + northM / METERS_PER_DEGREE;
  const deltaLon = eastM / (METERS_PER_DEGREE * cosLat);
  if (!Number.isFinite(lat) || !Number.isFinite(deltaLon) || Math.abs(lat) >= 90 || Math.abs(deltaLon) >= 90) {
    return null;
  }
  return { lat, lon: normalizeLongitude(origin.lon + deltaLon) };
}

export function isValidLatLon(point: LatLon): boolean {
  return (
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lon) &&
    Math.abs(point.lat) < 90 &&
    Math.abs(point.lon) <= 180
  );
}

// (0, 0) is DJI's "no GPS lock" placeholder before the first fix, not a real fix.
export function isGpsFix(lat: number, lon: number): boolean {
  return (
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat > -90 &&
    lat < 90 &&
    lon > -180 &&
    lon < 180 &&
    !(lat === 0 && lon === 0)
  );
}

export function gpsFixOrNull(lat: number | null, lon: number | null): LatLon | null {
  return lat !== null && lon !== null && isGpsFix(lat, lon) ? { lat, lon } : null;
}

export function haversineM(a: LatLon, b: LatLon): number {
  const deltaLatRad = (b.lat - a.lat) * DEG_TO_RAD;
  const deltaLonRad = (b.lon - a.lon) * DEG_TO_RAD;
  const latARad = a.lat * DEG_TO_RAD;
  const latBRad = b.lat * DEG_TO_RAD;
  const haversine =
    Math.sin(deltaLatRad / 2) ** 2 +
    Math.cos(latARad) * Math.cos(latBRad) * Math.sin(deltaLonRad / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

export function bearingDeg(a: LatLon, b: LatLon): number {
  const latARad = a.lat * DEG_TO_RAD;
  const latBRad = b.lat * DEG_TO_RAD;
  const deltaLonRad = (b.lon - a.lon) * DEG_TO_RAD;
  const y = Math.sin(deltaLonRad) * Math.cos(latBRad);
  const x =
    Math.cos(latARad) * Math.sin(latBRad) -
    Math.sin(latARad) * Math.cos(latBRad) * Math.cos(deltaLonRad);
  return (Math.atan2(y, x) * RAD_TO_DEG + 360) % 360;
}

export function circularMeanDeg(degList: number[]): number {
  let sumCos = 0;
  let sumSin = 0;
  for (const deg of degList) {
    sumCos += Math.cos(deg * DEG_TO_RAD);
    sumSin += Math.sin(deg * DEG_TO_RAD);
  }
  if (sumCos === 0 && sumSin === 0) return degList[0] ?? 0;
  return (Math.atan2(sumSin, sumCos) * RAD_TO_DEG + 360) % 360;
}

// Web Mercator (EPSG:3857) global pixels, 256 px tiles, NW origin (Leaflet convention).
export function project(lon: number, lat: number, zoom: number): MercatorPixel {
  const scale = 256 * 2 ** zoom;
  const x = ((lon + 180) / 360) * scale;
  const sinLat = Math.sin(
    clampMercatorLatitude(lat) * DEG_TO_RAD,
  );
  const y =
    (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

export function unproject(x: number, y: number, zoom: number): LatLon {
  const scale = 256 * 2 ** zoom;
  const lon = (x / scale) * 360 - 180;
  const mercatorN = Math.PI - 2 * Math.PI * (y / scale);
  const lat = RAD_TO_DEG * Math.atan(Math.sinh(mercatorN));
  return { lat, lon };
}
