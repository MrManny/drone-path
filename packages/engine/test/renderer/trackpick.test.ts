import { describe, expect, it } from 'vitest';

import { indexTrack, pickTrackFrame } from '../../src/renderer/trackpick.js';
import type { ScreenPoint } from '../../src/renderer/trackpick.js';

const line = (n: number): ScreenPoint[] => Array.from({ length: n }, (_, i) => ({ x: i * 10, y: 0 }));

// Out along y = 0, back along y = 4: two passes within one hit radius.
const outAndBack: ScreenPoint[] = [...line(5), ...line(5).reverse().map((p) => ({ x: p.x, y: 4 }))];

describe.for([
  { name: 'scanning every segment', cell: null },
  { name: 'with a grid index', cell: 10 },
  { name: 'with a fine grid index', cell: 1 },
])('pickTrackFrame $name', ({ cell }) => {
  const pick = (points: ScreenPoint[], target: ScreenPoint, radius: number, playhead: number) =>
    pickTrackFrame(points, target, radius, playhead, cell === null ? undefined : indexTrack(points, cell));

  it.each([
    { target: { x: 0, y: 0 }, frame: 0 },
    { target: { x: 21, y: 3 }, frame: 2 },
    { target: { x: 39, y: -5 }, frame: 4 },
  ])('picks the nearest frame to $target', ({ target, frame }) => {
    expect(pick(line(5), target, 10, 0)).toBe(frame);
  });

  it('returns null when the pointer is outside the hit radius', () => {
    expect(pick(line(5), { x: 20, y: 11 }, 10, 0)).toBeNull();
  });

  it('returns null for an empty track', () => {
    expect(pick([], { x: 0, y: 0 }, 10, 0)).toBeNull();
  });

  it('picks the earliest frame when a hover sits on a paused stretch', () => {
    const hovering = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }];
    expect(pick(hovering, { x: 10, y: 0 }, 5, 4)).toBe(1);
  });

  it.each([
    { playhead: 0, frame: 2 },
    { playhead: 4, frame: 2 },
    { playhead: 6, frame: 7 },
    { playhead: 9, frame: 7 },
  ])('resolves a self-crossing to the pass nearest the playhead at $playhead', ({ playhead, frame }) => {
    expect(pick(outAndBack, { x: 20, y: 2 }, 10, playhead)).toBe(frame);
  });

  it('resolves an equidistant crossing to the earlier pass', () => {
    const loop = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 0, y: 0 }];
    expect(pick(loop, { x: 0, y: 0 }, 10, 1)).toBe(0);
  });

  it.each([
    { target: { x: 30, y: 2 }, frame: 0 },
    { target: { x: 70, y: -2 }, frame: 1 },
  ])('picks the nearer end of a long segment across a GPS gap at $target', ({ target, frame }) => {
    const gap = [{ x: 0, y: 0 }, { x: 100, y: 0 }];
    expect(pick(gap, target, 10, 0)).toBe(frame);
  });

  it.each([
    { playhead: 0, frame: 1 },
    { playhead: 5, frame: 5 },
  ])('splits a tight loop that never leaves the hit radius, playhead $playhead', ({ playhead, frame }) => {
    const loop = [
      { x: -10, y: 0 },
      { x: 0, y: 0 },
      { x: 6, y: 6 },
      { x: 0, y: 9 },
      { x: -6, y: 6 },
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ];
    expect(pick(loop, { x: 0, y: 0 }, 12, playhead)).toBe(frame);
  });

  it('keeps one pass along a straight trail that wobbles by a pixel', () => {
    const wobble = Array.from({ length: 80 }, (_, i) => ({ x: i * 0.1, y: i % 2 ? 1 : 0 }));
    expect(pick(wobble, { x: 0, y: 0 }, 12, 79)).toBe(0);
  });

  it('prefers the clearly nearer pass over one closer in time', () => {
    const passes = [{ x: 0, y: 0 }, { x: 50, y: 50 }, { x: 0, y: 8 }];
    expect(pick(passes, { x: 0, y: 0 }, 10, 2)).toBe(0);
  });
});
