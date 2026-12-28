import { describe, expect, it } from 'vitest';

import type { ArchiveFlightClipDto, ArchiveFlightDto, ArchiveTrackPoint } from '../../shared/ipc.js';
import {
  createArrayStabilizer,
  reuseUnchangedClipTracks,
  reuseUnchangedTracks,
} from '../../ui/lib/archivestable.js';

function track(...lats: number[]): ArchiveTrackPoint[][] {
  return [lats.map((lat, i) => ({ lat, lon: 14.2, tSec: i }))];
}

function flight(flightId: string, clips: Record<string, ArchiveTrackPoint[][]>, name?: string): ArchiveFlightDto {
  return {
    flightId,
    name,
    clips: Object.entries(clips).map(([path, clipTrack]) => ({ path, track: clipTrack }) as ArchiveFlightClipDto),
  };
}

describe('createArrayStabilizer', () => {
  it('returns the previous array while the items are identical', () => {
    const a = { id: 'a' };
    const b = { id: 'b' };
    const stabilize = createArrayStabilizer<{ id: string }>();
    const first = stabilize([a, b]);
    expect(stabilize([a, b])).toBe(first);
  });

  it.for([
    ['a different item', (a: object, _b: object) => [a, { id: 'c' }]],
    ['a different order', (a: object, b: object) => [b, a]],
    ['a different length', (a: object, _b: object) => [a]],
  ] as const)('returns the new array for %s', ([, make]) => {
    const a = { id: 'a' };
    const b = { id: 'b' };
    const stabilize = createArrayStabilizer<object>();
    stabilize([a, b]);
    const next = make(a, b);
    expect(stabilize(next)).toBe(next);
  });
});

describe('reuseUnchangedTracks', () => {
  it('returns the previous map when every fetched track is point-for-point identical', () => {
    const previous = new Map([['a', track(46.6, 46.61)], ['b', track(46.7)]]);
    const next = new Map([['a', track(46.6, 46.61)], ['b', track(46.7)]]);
    expect(reuseUnchangedTracks(previous, next)).toBe(previous);
  });

  it('keeps unchanged track references and takes changed or new tracks', () => {
    const previous = new Map([['a', track(46.6, 46.61)], ['b', track(46.7)]]);
    const changed = track(46.7, 46.71);
    const added = track(46.8);
    const merged = reuseUnchangedTracks(
      previous,
      new Map([['a', track(46.6, 46.61)], ['b', changed], ['c', added]]),
    );
    expect(merged).not.toBe(previous);
    expect(merged.get('a')).toBe(previous.get('a'));
    expect(merged.get('b')).toBe(changed);
    expect(merged.get('c')).toBe(added);
  });

  it('drops clips that left the detail viewport', () => {
    const previous = new Map([['a', track(46.6)], ['b', track(46.7)]]);
    const merged = reuseUnchangedTracks(previous, new Map([['a', track(46.6)]]));
    expect([...merged.keys()]).toEqual(['a']);
    expect(merged.get('a')).toBe(previous.get('a'));
  });
});

describe('reuseUnchangedClipTracks', () => {
  it('keeps previous track references for clips with identical overview tracks', () => {
    const previous = [flight('f1', { a: track(46.6, 46.61), b: track(46.7) })];
    const next = [flight('f1', { a: track(46.6, 46.61), b: track(46.7, 46.71) }, 'Renamed')];
    const merged = reuseUnchangedClipTracks(previous, next);
    expect(merged[0].name).toBe('Renamed');
    expect(merged[0].clips[0].track).toBe(previous[0].clips[0].track);
    expect(merged[0].clips[1].track).toBe(next[0].clips[1].track);
    expect(merged).toEqual(next);
  });

  it('reuses tracks for clips that moved to another flight', () => {
    const previous = [flight('f1', { a: track(46.6) }), flight('f2', { b: track(46.7) })];
    const merged = reuseUnchangedClipTracks(previous, [flight('f1', { a: track(46.6), b: track(46.7) })]);
    expect(merged[0].clips[1].track).toBe(previous[1].clips[0].track);
  });

  it('returns untouched flight objects when no clip track matches', () => {
    const next = [flight('f1', { a: track(46.6) })];
    const merged = reuseUnchangedClipTracks([flight('f1', { a: track(46.9) })], next);
    expect(merged[0]).toBe(next[0]);
  });
});
