import path from 'node:path';

import { expect, it } from 'vitest';

import { groupFlights } from '../src/flight-grouping.js';
import type { FlightClip } from '../src/flight-grouping.js';

function clip(sequence: number, overrides: Partial<FlightClip> = {}): FlightClip {
  return {
    key: path.join('library', `DJI_${String(sequence).padStart(4, '0')}.MP4`),
    size: 400_000_000,
    startMs: 60_000 * (sequence - 1),
    durationSec: 50,
    firstFix: { lat: 46, lon: 14, tSec: 0 },
    lastFix: { lat: 46.0002, lon: 14, tSec: 49.95 },
    ...overrides,
  };
}

it.each([
  ['DJI_0001.MP4', 'DJI_0002.MP4'],
  ['dji_fly_20260808_124720_0007_1786187878090_video.mp4', 'dji_fly_20260808_124810_0008_1786187928090_video.mp4'],
  ['DJI_9999.MP4', 'DJI_0000.MP4'],
])('links a continuous split for %s and %s', (first, second) => {
  const a = clip(1, { key: path.join('library', first), size: 4_200_000_000 });
  const b = clip(2, { key: path.join('library', second), startMs: 50_900, firstFix: { ...a.lastFix!, tSec: 0 } });
  const result = groupFlights([a, b]);
  const prior = result.find(({ key }) => key === a.key);
  expect(result.find(({ key }) => key === b.key)).toEqual({
    key: b.key, flightId: prior?.flightId, order: 1, splitFromKey: a.key,
  });
  expect(groupFlights([b, a])).toEqual(result);
});

it('groups nearby clips from the same session without labeling them as splits', () => {
  const result = groupFlights([clip(3), clip(1), clip(2, {
    startMs: 75_000, durationSec: 40, lastFix: { ...clip(2).lastFix!, tSec: 39.95 },
  })]);
  expect(result).toMatchObject([
    { order: 0, splitFromKey: null }, { order: 1, splitFromKey: null }, { order: 2, splitFromKey: null },
  ]);
  expect(new Set(result.map(({ flightId }) => flightId)).size).toBe(1);
});

it.each([
  ['an ordinary file size', 500_000_000, 50_100, 0],
  ['a gap between the recordings', 4_000_000_000, 54_000, 0],
  ['a delayed GPS fix', 4_000_000_000, 50_100, 3],
] as const)('does not classify a cut as a split with %s', (_case, size, startMs, firstFixTime) => {
  const previous = clip(1, { size });
  const next = clip(2, { startMs, firstFix: { ...previous.lastFix!, tSec: firstFixTime } });
  const [a, b] = groupFlights([previous, next]);
  expect(b).toMatchObject({ flightId: a.flightId, order: 1, splitFromKey: null });
});

it.each<[string, Partial<FlightClip>, Partial<FlightClip>]>([
  ['separate battery sessions', {}, { startMs: 200_000 }],
  ['return to launch', { lastFix: { lat: 46, lon: 14, tSec: 49.95 } }, {}],
  ['a missing or unzoned timestamp', { startMs: null }, {}],
  ['an invalid timestamp', {}, { startMs: NaN }],
  ['missing boundary GPS fixes', {}, { firstFix: undefined }],
  ['a distant next location', {}, { firstFix: { lat: 47, lon: 14, tSec: 0 } }],
  ['different source folders', {}, { key: path.join('other', 'DJI_0002.MP4') }],
  ['a filename sequence break', {}, { key: path.join('library', 'DJI_0003.MP4') }],
])('keeps clips separate for %s', (_case, previous, next) => {
  expect(new Set(groupFlights([clip(1, previous), clip(2, next)]).map(({ flightId }) => flightId)).size).toBe(2);
});

it('does not assign a continuation when another clip competes for the time range', () => {
  const result = groupFlights([clip(1), clip(2), clip(3, { startMs: 61_000, firstFix: undefined })]);
  expect(new Set(result.map(({ flightId }) => flightId)).size).toBe(3);
});

it('groups photos captured during or between video clips into the same flight in chronological order', () => {
  const v1 = clip(1, { startMs: 0, durationSec: 50 });
  const v2 = clip(2, { startMs: 60_000, durationSec: 50 });
  const midPhoto: FlightClip = {
    key: path.join('library', 'DJI_0003.JPG'),
    size: 8_000_000,
    mediaType: 'photo',
    startMs: 55_000,
    durationSec: null,
    firstFix: { lat: 46.0002, lon: 14, tSec: 0 },
    lastFix: { lat: 46.0002, lon: 14, tSec: 0 },
  };
  const dngPhoto: FlightClip = {
    key: path.join('library', 'DJI_0004.DNG'),
    size: 24_000_000,
    mediaType: 'photo',
    startMs: 120_000,
    durationSec: null,
    firstFix: { lat: 46.0003, lon: 14, tSec: 0 },
    lastFix: { lat: 46.0003, lon: 14, tSec: 0 },
  };

  const result = groupFlights([v2, dngPhoto, v1, midPhoto]);
  const byKey = new Map(result.map((m) => [m.key, m]));
  expect(new Set(result.map((m) => m.flightId)).size).toBe(1);
  expect(byKey.get(v1.key)?.order).toBe(0);
  expect(byKey.get(midPhoto.key)?.order).toBe(1);
  expect(byKey.get(v2.key)?.order).toBe(2);
  expect(byKey.get(dngPhoto.key)?.order).toBe(3);
});

it.each<[string, Partial<FlightClip>]>([
  ['a gap exceeding 45 seconds', { startMs: 100_000 }],
  ['a distant GPS location', { firstFix: { lat: 46.01, lon: 14, tSec: 0 } }],
  ['a missing timestamp', { startMs: null }],
  ['a missing GPS fix', { firstFix: undefined, lastFix: undefined }],
  ['a different directory', { key: path.join('other', 'DJI_0002.JPG') }],
])('keeps photos standalone for %s', (_case, overrides) => {
  const video = clip(1, { startMs: 0, durationSec: 50 });
  const photo: FlightClip = {
    key: path.join('library', 'DJI_0002.JPG'),
    size: 5_000_000,
    mediaType: 'photo',
    startMs: 25_000,
    durationSec: null,
    firstFix: { lat: 46.0001, lon: 14, tSec: 0 },
    lastFix: { lat: 46.0001, lon: 14, tSec: 0 },
    ...overrides,
  };
  const result = groupFlights([video, photo]);
  expect(new Set(result.map((m) => m.flightId)).size).toBe(2);
});
