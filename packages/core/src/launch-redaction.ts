import { haversineM } from './geo.js';
import type { Bbox, LatLon } from './geo.js';
import { bboxIntersects, nearestOnTrack, radiusBbox } from './spatial.js';
import type { TimedPoint } from './spatial.js';

interface Zone {
  center: LatLon;
  bbox: Bbox;
}

// Absorbs floating-point disagreement between haversine and the vector
// distance used by nearestOnTrack so culling never drops a zone that matches.
const CULL_SLACK_M = 10;

function projectedEdgeIntersects(start: LatLon, end: LatLon, zone: Bbox): boolean {
  const bounds = {
    minLat: Math.min(start.lat, end.lat), maxLat: Math.max(start.lat, end.lat),
    minLon: Math.min(start.lon, end.lon), maxLon: Math.max(start.lon, end.lon),
  };
  return bboxIntersects(zone, bounds) || (bounds.maxLon - bounds.minLon >= 180 &&
    bboxIntersects(zone, { ...bounds, minLon: bounds.maxLon, maxLon: bounds.minLon }));
}

// Keeps only the zones that can match a fix or edge of the segment. A zone is
// dropped when its bbox misses every projected edge bound and the triangle
// inequality puts its center beyond the radius from every fix and arc.
function nearbyZones(zones: readonly Zone[], segment: readonly LatLon[], radiusM: number): Zone[] {
  if (zones.length === 0 || segment.length === 0) return [];
  const anchor = segment[0];
  let reachM = 0;
  let minLat = anchor.lat, maxLat = anchor.lat, minLon = anchor.lon, maxLon = anchor.lon;
  let wrapsLongitude = false;
  let previousReachM = 0;
  for (let i = 1; i < segment.length; i++) {
    const point = segment[i];
    const pointReachM = haversineM(anchor, point);
    // Every fix of a minor arc lies within the arc length of its start.
    reachM = Math.max(reachM, pointReachM, previousReachM + haversineM(segment[i - 1], point));
    previousReachM = pointReachM;
    minLat = Math.min(minLat, point.lat);
    maxLat = Math.max(maxLat, point.lat);
    minLon = Math.min(minLon, point.lon);
    maxLon = Math.max(maxLon, point.lon);
    if (Math.abs(point.lon - segment[i - 1].lon) >= 180) wrapsLongitude = true;
  }
  const bounds = wrapsLongitude ? { minLat, maxLat, minLon: -180, maxLon: 180 } : { minLat, maxLat, minLon, maxLon };
  const cullM = reachM + radiusM + CULL_SLACK_M;
  return zones.filter(({ center, bbox }) => bboxIntersects(bbox, bounds) || haversineM(anchor, center) <= cullM);
}

/** Kept runs of one segment plus which of its fixes and edges survived redaction. */
export interface RedactionMask<T extends LatLon> {
  runs: T[][];
  /** `keptPoints[i]` is true when `segment[i]` survives. */
  keptPoints: boolean[];
  /** `cutEdges[i]` is true when the edge from `segment[i]` to `segment[i + 1]` does not survive intact. */
  cutEdges: boolean[];
}

function zoneRedactor(endpoints: readonly LatLon[], radiusM: number) {
  const zones: Zone[] = radiusM > 0 ? endpoints.map((center) => ({ center, bbox: radiusBbox(center, radiusM) })) : [];
  const edgeStart: TimedPoint = { lat: 0, lon: 0, tSec: 0 };
  const edgeEnd: TimedPoint = { lat: 0, lon: 0, tSec: 1 };
  const edge = [[edgeStart, edgeEnd]];
  function edgeWithinRadius(center: LatLon, start: LatLon, end: LatLon): boolean {
    // No fix of the arc is farther from its start than the arc length.
    if (haversineM(center, start) > radiusM + haversineM(start, end) + CULL_SLACK_M) return false;
    edgeStart.lat = start.lat;
    edgeStart.lon = start.lon;
    edgeEnd.lat = end.lat;
    edgeEnd.lon = end.lon;
    return (nearestOnTrack(center, edge)?.distanceM ?? Infinity) <= radiusM;
  }
  return function redactSegment<T extends LatLon>(
    segment: readonly T[],
    kept: T[][],
    mask?: Pick<RedactionMask<T>, 'keptPoints' | 'cutEdges'>,
  ): void {
    const candidates = nearbyZones(zones, segment, radiusM);
    let run: T[] = [];
    const endRun = () => {
      if (run.length > 0) kept.push(run);
      run = [];
    };
    for (let i = 0; i < segment.length; i++) {
      const point = segment[i];
      if (candidates.some(({ center }) => haversineM(center, point) <= radiusM)) {
        endRun();
        if (mask) {
          mask.keptPoints.push(false);
          if (i > 0) mask.cutEdges.push(true);
        }
        continue;
      }
      const previous = run.at(-1);
      // Treat the rectangular edge bounds as a conservative guard for readers
      // that draw straight lines in their projection instead of great circles.
      const edgeCut = previous !== undefined && candidates.some(({ center, bbox }) =>
        projectedEdgeIntersects(previous, point, bbox) || edgeWithinRadius(center, previous, point)
      );
      if (edgeCut) endRun();
      if (mask) {
        mask.keptPoints.push(true);
        if (i > 0) mask.cutEdges.push(previous === undefined || edgeCut);
      }
      run.push(point);
    }
    endRun();
  };
}

export function launchRedactor(endpoints: readonly LatLon[], radiusM: number) {
  const redactSegment = zoneRedactor(endpoints, radiusM);
  return function redact<T extends LatLon>(segments: readonly (readonly T[])[]): T[][] {
    const kept: T[][] = [];
    for (const segment of segments) redactSegment(segment, kept);
    return kept;
  };
}

/** Redacts one segment like `launchRedactor`, also reporting which fixes and edges were cut. */
export function launchRedactionMask(endpoints: readonly LatLon[], radiusM: number) {
  const redactSegment = zoneRedactor(endpoints, radiusM);
  return function redactWithMask<T extends LatLon>(segment: readonly T[]): RedactionMask<T> {
    const mask: RedactionMask<T> = { runs: [], keptPoints: [], cutEdges: [] };
    redactSegment(segment, mask.runs, mask);
    return mask;
  };
}
