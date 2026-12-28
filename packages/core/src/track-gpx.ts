// Pure GPX 1.1 serializer: one <trkseg> per track segment, altitude as <ele>,
// and a <time> only where the vertex carries trustworthy UTC. No metadata
// wall-clock or version strings, so identical input yields identical bytes.

import { isoUtc } from './track.js';
import type { TrackSegment, TrackVertex, TrackWaypoint } from './track.js';

function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function decimal(value: number): string {
  const text = String(value);
  const scientific = /^(-?)(\d)(?:\.(\d+))?e([+-]?\d+)$/u.exec(text);
  if (!scientific) return text;
  const [, sign, digit, fraction = '', exponent] = scientific;
  const digits = digit + fraction;
  const position = 1 + Number(exponent);
  if (position <= 0) return sign + '0.' + '0'.repeat(-position) + digits;
  if (position >= digits.length) return sign + digits + '0'.repeat(position - digits.length);
  return sign + digits.slice(0, position) + '.' + digits.slice(position);
}

// GPX 1.1's longitude domain excludes the east edge of the antimeridian.
const GPX_EAST_EDGE = 179.99999999999997;

function trkptLines(vertex: TrackVertex): string[] {
  const lat = decimal(vertex.lat);
  const lon = decimal(vertex.lon === 180 ? GPX_EAST_EDGE : vertex.lon);
  const children: string[] = [];
  if (vertex.altM !== null) children.push(`<ele>${decimal(vertex.altM)}</ele>`);
  if (vertex.timeMs !== null) children.push(`<time>${isoUtc(vertex.timeMs)}</time>`);
  const open = `<trkpt lat="${lat}" lon="${lon}">`;
  if (children.length === 0) return [`      <trkpt lat="${lat}" lon="${lon}"/>`];
  return [
    `      ${open}`,
    ...children.map((child) => `        ${child}`),
    '      </trkpt>',
  ];
}

function wptLines(waypoint: TrackWaypoint): string[] {
  const lat = decimal(waypoint.lat);
  const lon = decimal(waypoint.lon === 180 ? GPX_EAST_EDGE : waypoint.lon);
  const children: string[] = [];
  if (waypoint.altM !== null) children.push(`<ele>${decimal(waypoint.altM)}</ele>`);
  const time = waypoint.timeMs !== null && waypoint.timeMs !== undefined
    ? isoUtc(waypoint.timeMs)
    : waypoint.time ?? null;
  if (time) children.push(`<time>${escapeXml(time)}</time>`);
  if (waypoint.name) children.push(`<name>${escapeXml(waypoint.name)}</name>`);
  const details: string[] = [];
  if (waypoint.altRelM !== null && waypoint.altRelM !== undefined) {
    details.push(`altRel=${decimal(waypoint.altRelM)}m`);
  }
  if (waypoint.gimbalYawDeg !== null && waypoint.gimbalYawDeg !== undefined) {
    details.push(`gimbalYaw=${decimal(waypoint.gimbalYawDeg)}`);
  }
  if (waypoint.gimbalPitchDeg !== null && waypoint.gimbalPitchDeg !== undefined) {
    details.push(`gimbalPitch=${decimal(waypoint.gimbalPitchDeg)}`);
  }
  if (details.length > 0) children.push(`<desc>${escapeXml(details.join(', '))}</desc>`);
  if (children.length === 0) return [`  <wpt lat="${lat}" lon="${lon}"/>`];
  return [
    `  <wpt lat="${lat}" lon="${lon}">`,
    ...children.map((child) => `    ${child}`),
    '  </wpt>',
  ];
}

export function serializeGpx(segments: readonly TrackSegment[]): string {
  return serializeGpxTracks([segments]);
}

export function serializeGpxTracks(
  tracks: readonly (readonly TrackSegment[])[],
  waypoints: readonly TrackWaypoint[] = [],
): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="drone-path" xmlns="http://www.topografix.com/GPX/1/1">',
  ];
  for (const waypoint of waypoints) {
    lines.push(...wptLines(waypoint));
  }
  for (const segments of tracks) {
    lines.push('  <trk>');
    for (const segment of segments) {
      lines.push('    <trkseg>');
      for (const vertex of segment) lines.push(...trkptLines(vertex));
      lines.push('    </trkseg>');
    }
    lines.push('  </trk>');
  }
  lines.push('</gpx>', '');
  return lines.join('\n');
}
