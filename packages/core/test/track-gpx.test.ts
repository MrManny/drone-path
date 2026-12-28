import { describe, expect, it } from 'vitest';

import { serializeGpx, serializeGpxTracks } from '../src/track-gpx.js';
import type { TrackSegment, TrackWaypoint } from '../src/track.js';
import { buildTrack } from '../src/track.js';
import { TRACK_GPX_GOLDEN, TRACK_ROWS } from '../../../test/fixtures/core.js';

describe('serializeGpx', () => {
  it('matches the golden bytes for the two-segment fixture', () => {
    expect(serializeGpx(buildTrack(TRACK_ROWS))).toBe(TRACK_GPX_GOLDEN);
  });

  it('writes a <time> only for a vertex that carries trustworthy UTC', () => {
    const segment: TrackSegment = [
      {
        lat: 46.61307,
        lon: 14.262388,
        altM: 313.227,
        timeMs: Date.UTC(2026, 9, 17, 14, 30, 40, 123),
      },
      { lat: 46.613071, lon: 14.262389, altM: 313.427, timeMs: null },
    ];
    const gpx = serializeGpx([segment]);
    expect(gpx).toContain('<time>2026-10-17T14:30:40.123Z</time>');
    expect(gpx.match(/<time>/g)).toHaveLength(1);
  });

  it('writes one <trkseg> per segment', () => {
    const gpx = serializeGpx(buildTrack(TRACK_ROWS));
    expect(gpx.match(/<trkseg>/g)).toHaveLength(2);
    expect(gpx.match(/<\/trkseg>/g)).toHaveLength(2);
  });

  it('writes an empty track as a track without segments', () => {
    expect(serializeGpx([])).toBe(
      [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<gpx version="1.1" creator="drone-path" xmlns="http://www.topografix.com/GPX/1/1">',
        '  <trk>',
        '  </trk>',
        '</gpx>',
        '',
      ].join('\n'),
    );
  });
});

it('writes XML Schema decimal coordinates and elevations without exponent notation', () => {
  const gpx = serializeGpx([[
    { lat: 1e-7, lon: -2.5e-8, altM: 3e-7, timeMs: null },
    { lat: -1e-7, lon: 180, altM: 1.25e21, timeMs: null },
  ]]);
  expect(gpx).toContain('<trkpt lat="0.0000001" lon="-0.000000025">');
  expect(gpx).toContain('<ele>0.0000003</ele>');
  expect(gpx).toContain('<trkpt lat="-0.0000001" lon="179.99999999999997">');
  expect(gpx).toContain('<ele>1250000000000000000000</ele>');
});

it('writes <wpt> elements before <trk> elements with metadata and XML escaping', () => {
  const track: TrackSegment[] = [[
    { lat: 46.61307, lon: 14.262388, altM: null, timeMs: null },
    { lat: 46.61308, lon: 14.262399, altM: null, timeMs: null },
  ]];
  const waypoints: TrackWaypoint[] = [
    {
      lat: 46.6135,
      lon: 180,
      altM: 350.5,
      altRelM: 60,
      time: '2026-06-15T12:30:00Z',
      name: 'A & B <1>.JPG',
      gimbalYawDeg: 45,
      gimbalPitchDeg: -90,
    },
    { lat: 46.614, lon: 14.264, altM: null },
  ];
  const gpx = serializeGpxTracks([track], waypoints);
  expect(gpx.indexOf('<wpt ')).toBeLessThan(gpx.indexOf('<trk>'));
  expect(gpx).toContain('<wpt lat="46.6135" lon="179.99999999999997">');
  expect(gpx).toContain('<ele>350.5</ele>');
  expect(gpx).toContain('<time>2026-06-15T12:30:00Z</time>');
  expect(gpx).toContain('<name>A &amp; B &lt;1&gt;.JPG</name>');
  expect(gpx).toContain('<desc>altRel=60m, gimbalYaw=45, gimbalPitch=-90</desc>');
  expect(gpx).toContain('  <wpt lat="46.614" lon="14.264"/>');
});
