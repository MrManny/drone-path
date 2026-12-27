import { describe, expect, it } from 'vitest';

import type { ArchiveFlightClipDto, ArchiveFlightDto } from '../../shared/ipc.js';
import { clipOfPath, flightOfClip, ownClipPath } from '../../ui/lib/archiveclips.js';

function clip(path: string): ArchiveFlightClipDto {
  return { path } as ArchiveFlightClipDto;
}

const HARBOR: ArchiveFlightDto = { flightId: 'harbor', clips: [clip('a.MP4'), clip('b.MP4')] };
const RIDGE: ArchiveFlightDto = { flightId: 'ridge', clips: [clip('c.MP4')] };
const FLIGHTS = [HARBOR, RIDGE];

describe('ownClipPath', () => {
  it.each([
    { name: 'a clip of the flight', path: 'b.MP4', expected: 'b.MP4' },
    { name: 'a clip of another flight', path: 'c.MP4', expected: null },
    { name: 'no path', path: null, expected: null },
  ])('returns $expected for $name', ({ path, expected }) => {
    expect(ownClipPath(HARBOR, path)).toBe(expected);
  });
});

describe('flightOfClip', () => {
  it('finds the flight that contains the clip', () => {
    expect(flightOfClip(FLIGHTS, 'c.MP4')).toBe(RIDGE);
  });

  it.each([
    { name: 'an unknown path', path: 'missing.MP4' },
    { name: 'no path', path: null },
  ])('returns undefined for $name', ({ path }) => {
    expect(flightOfClip(FLIGHTS, path)).toBeUndefined();
  });
});

describe('clipOfPath', () => {
  it('finds the clip across flights', () => {
    expect(clipOfPath(FLIGHTS, 'b.MP4')).toBe(HARBOR.clips[1]);
  });

  it.each([
    { name: 'an unknown path', path: 'missing.MP4' },
    { name: 'no path', path: null },
  ])('returns undefined for $name', ({ path }) => {
    expect(clipOfPath(FLIGHTS, path)).toBeUndefined();
  });
});
