import { describe, expect, it } from 'vitest';

import {
  PIP_DEFAULT_MARGIN,
  PIP_DEFAULT_MAX_SIZE,
  PIP_DEFAULT_MIN_SIZE,
  PIP_MIN_HEIGHT,
  PIP_MIN_WIDTH,
  clampPipRect,
  defaultPipRect,
  movePipRect,
  resizePipRect,
  resolvePipRect,
} from '../../ui/lib/piplayout.js';
import type { PipResizeHandle } from '../../ui/lib/piplayout.js';

const LARGE = { width: 1400, height: 700 };

describe('defaultPipRect (#659)', () => {
  it('places a square card in the bottom-right corner scaled to 36% of height up to max', () => {
    expect(defaultPipRect(LARGE)).toEqual({
      x: 1400 - 242 - PIP_DEFAULT_MARGIN,
      y: 700 - 242 - PIP_DEFAULT_MARGIN,
      width: PIP_DEFAULT_MAX_SIZE,
      height: PIP_DEFAULT_MAX_SIZE,
    });

    expect(defaultPipRect({ width: 1200, height: 600 })).toEqual({
      x: 1200 - PIP_DEFAULT_MIN_SIZE - PIP_DEFAULT_MARGIN,
      y: 600 - PIP_DEFAULT_MIN_SIZE - PIP_DEFAULT_MARGIN,
      width: PIP_DEFAULT_MIN_SIZE,
      height: PIP_DEFAULT_MIN_SIZE,
    });
  });

  it('clamps default size to the minimum floor and fits inside small containers', () => {
    expect(defaultPipRect({ width: 990, height: 320 })).toEqual({
      x: 990 - PIP_DEFAULT_MIN_SIZE - PIP_DEFAULT_MARGIN,
      y: 320 - PIP_DEFAULT_MIN_SIZE - PIP_DEFAULT_MARGIN,
      width: PIP_DEFAULT_MIN_SIZE,
      height: PIP_DEFAULT_MIN_SIZE,
    });

    expect(defaultPipRect({ width: 976, height: 220 })).toEqual({
      x: 976 - PIP_DEFAULT_MIN_SIZE - PIP_DEFAULT_MARGIN,
      y: 12,
      width: PIP_DEFAULT_MIN_SIZE,
      height: 196,
    });

    expect(defaultPipRect({ width: 150, height: 140 })).toEqual({
      x: 0,
      y: 0,
      width: 150,
      height: 140,
    });
  });
});

describe('clampPipRect and resolvePipRect (#659)', () => {
  it('enforces minimum size and keeps the card within container bounds', () => {
    expect(clampPipRect({ x: -20, y: -10, width: 100, height: 90 }, LARGE)).toEqual({
      x: 0,
      y: 0,
      width: PIP_MIN_WIDTH,
      height: PIP_MIN_HEIGHT,
    });

    expect(clampPipRect({ x: 1300, y: 600, width: 300, height: 250 }, LARGE)).toEqual({
      x: 1100,
      y: 450,
      width: 300,
      height: 250,
    });
  });

  it('keeps the minimap inside the container when the video pane shrinks', () => {
    const custom = { x: 1100, y: 420, width: 260, height: 260 };
    expect(resolvePipRect(custom, { width: 900, height: 500 })).toEqual({
      x: 640,
      y: 240,
      width: 260,
      height: 260,
    });

    expect(resolvePipRect({ x: 20, y: 20, width: 600, height: 500 }, { width: 420, height: 300 })).toEqual({
      x: 0,
      y: 0,
      width: 420,
      height: 300,
    });

    expect(resolvePipRect(null, LARGE)).toEqual(defaultPipRect(LARGE));
  });
});

describe('movePipRect (#659)', () => {
  const start = { x: 400, y: 200, width: 240, height: 220 };

  it('moves by delta and preserves dimensions', () => {
    expect(movePipRect(start, -120, 80, LARGE)).toEqual({
      x: 280,
      y: 280,
      width: 240,
      height: 220,
    });
  });

  it('clamps to all four container edges without changing size', () => {
    expect(movePipRect(start, -1000, -1000, LARGE)).toEqual({
      x: 0,
      y: 0,
      width: 240,
      height: 220,
    });

    expect(movePipRect(start, 2000, 2000, LARGE)).toEqual({
      x: 1400 - 240,
      y: 700 - 220,
      width: 240,
      height: 220,
    });
  });
});

describe('resizePipRect (#659)', () => {
  const start = { x: 400, y: 200, width: 260, height: 240 };

  it.for<{
    handle: PipResizeHandle;
    dx: number;
    dy: number;
    want: { x: number; y: number; width: number; height: number };
  }>([
    { handle: 'w', dx: -60, dy: 50, want: { x: 340, y: 200, width: 320, height: 240 } },
    { handle: 'e', dx: 80, dy: -50, want: { x: 400, y: 200, width: 340, height: 240 } },
    { handle: 'n', dx: 50, dy: -40, want: { x: 400, y: 160, width: 260, height: 280 } },
    { handle: 's', dx: -50, dy: 70, want: { x: 400, y: 200, width: 260, height: 310 } },
    { handle: 'nw', dx: -40, dy: -30, want: { x: 360, y: 170, width: 300, height: 270 } },
    { handle: 'ne', dx: 50, dy: -30, want: { x: 400, y: 170, width: 310, height: 270 } },
    { handle: 'sw', dx: -40, dy: 60, want: { x: 360, y: 200, width: 300, height: 300 } },
    { handle: 'se', dx: 50, dy: 60, want: { x: 400, y: 200, width: 310, height: 300 } },
  ])('resizes via $handle handle along its allowed axes', ({ handle, dx, dy, want }) => {
    expect(resizePipRect(start, handle, dx, dy, LARGE)).toEqual(want);
  });

  it('anchors the opposite edges when clamping to minimum width and height', () => {
    // Anchors right (660) and bottom (440) when shrinking from nw past minimum.
    expect(resizePipRect(start, 'nw', 300, 300, LARGE)).toEqual({
      x: 660 - PIP_MIN_WIDTH,
      y: 440 - PIP_MIN_HEIGHT,
      width: PIP_MIN_WIDTH,
      height: PIP_MIN_HEIGHT,
    });

    // Anchors left (400) and top (200) when shrinking from se past minimum.
    expect(resizePipRect(start, 'se', -300, -300, LARGE)).toEqual({
      x: 400,
      y: 200,
      width: PIP_MIN_WIDTH,
      height: PIP_MIN_HEIGHT,
    });
  });

  it('clamps expansion to the container edges while keeping opposite edges anchored', () => {
    expect(resizePipRect(start, 'nw', -1000, -1000, LARGE)).toEqual({
      x: 0,
      y: 0,
      width: 660,
      height: 440,
    });

    expect(resizePipRect(start, 'se', 2000, 2000, LARGE)).toEqual({
      x: 400,
      y: 200,
      width: 1000,
      height: 500,
    });
  });
});
