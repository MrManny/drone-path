// Pure GeoJSON serializer (RFC 7946): one MultiLineString line per track
// segment, [lon, lat] or [lon, lat, altM] positions, and the QGIS
// coordinateProperties.times convention only where every vertex carries
// trustworthy UTC. Assembled with fixed formatting and key order, so identical
// input yields identical bytes.

import { isoUtc } from './track.js';
import type { TrackSegment, TrackVertex, TrackWaypoint } from './track.js';

function position(vertex: Pick<TrackVertex, 'lat' | 'lon' | 'altM'>): string {
  return vertex.altM !== null
    ? `[${vertex.lon}, ${vertex.lat}, ${vertex.altM}]`
    : `[${vertex.lon}, ${vertex.lat}]`;
}

function oneLineList(items: readonly string[]): string {
  return items.length > 0 ? `[${items.join(', ')}]` : '[]';
}

function itemLines(indents: string, itemsBySegment: readonly string[][]): string[] {
  const lines: string[] = [];
  itemsBySegment.forEach((items, index) => {
    const last = index === itemsBySegment.length - 1;
    lines.push(`${indents}${oneLineList(items)}${last ? '' : ','}`);
  });
  return lines;
}

function waypointTimestamp(waypoint: TrackWaypoint): string | null {
  if (waypoint.timeMs !== null && waypoint.timeMs !== undefined) return isoUtc(waypoint.timeMs);
  if (waypoint.time) return waypoint.time;
  return null;
}

function serializeGeoJsonWaypoint(waypoint: TrackWaypoint): string {
  const properties: Record<string, string | number> = { mediaType: 'photo' };
  if (waypoint.name) properties.name = waypoint.name;
  const timestamp = waypointTimestamp(waypoint);
  if (timestamp) properties.timestamp = timestamp;
  if (waypoint.altM !== null) properties.altitudeM = waypoint.altM;
  if (waypoint.altRelM !== null && waypoint.altRelM !== undefined) {
    properties.relativeAltitudeM = waypoint.altRelM;
  }
  if (waypoint.gimbalYawDeg !== null && waypoint.gimbalYawDeg !== undefined) {
    properties.gimbalYawDeg = waypoint.gimbalYawDeg;
  }
  if (waypoint.gimbalPitchDeg !== null && waypoint.gimbalPitchDeg !== undefined) {
    properties.gimbalPitchDeg = waypoint.gimbalPitchDeg;
  }
  const lines = [
    '{',
    '  "type": "Feature",',
    '  "geometry": {',
    '    "type": "Point",',
    `    "coordinates": ${position(waypoint)}`,
    '  },',
    `  "properties": ${JSON.stringify(properties)}`,
    '}',
  ];
  return lines.join('\n');
}

export function serializeGeoJsonTracks(
  tracks: readonly (readonly TrackSegment[])[],
  waypoints: readonly TrackWaypoint[] = [],
): string {
  const features = [
    ...tracks.map((segments) =>
      serializeGeoJson(segments.map((segment) => segment.length === 1 ? [segment[0], segment[0]] : segment)).trimEnd(),
    ),
    ...waypoints.map(serializeGeoJsonWaypoint),
  ];
  return `{"type":"FeatureCollection","features":[${features.join(',\n')}]}\n`;
}

export function serializeGeoJson(segments: readonly TrackSegment[]): string {
  const allTimed =
    segments.length > 0 &&
    segments.every((segment) => segment.every((vertex) => vertex.timeMs !== null));
  const lines: string[] = [
    '{',
    '  "type": "Feature",',
    '  "geometry": {',
    '    "type": "MultiLineString",',
    '    "coordinates": [',
  ];
  lines.push(...itemLines('      ', segments.map((s) => s.map(position))));
  lines.push('    ]', '  },');
  if (allTimed) {
    lines.push('  "properties": {', '    "coordinateProperties": {', '      "times": [');
    lines.push(
      ...itemLines(
        '        ',
        segments.map((segment) =>
          segment.map((vertex) => JSON.stringify(isoUtc(vertex.timeMs as number))),
        ),
      ),
    );
    lines.push('      ]', '    }', '  }', '}', '');
  } else {
    lines.push('  "properties": {}', '}', '');
  }
  return lines.join('\n');
}
