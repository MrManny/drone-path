import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SPLIT_BOUNDS,
  clampSplitWidth,
  resolveSplitWidth,
  splitBoundsForStage,
} from '../../ui/lib/splitwidth.js';

describe('splitBoundsForStage (#476)', () => {
  it('matches the default rail clamp for min and keeps at least 360px for video', () => {
    expect(splitBoundsForStage(1600)).toEqual({ min: 372, max: 1192 });
    expect(splitBoundsForStage(1024)).toEqual({ min: 280, max: 616 });
  });

  it('keeps min <= max even on very narrow stages', () => {
    const narrow = splitBoundsForStage(600);
    expect(narrow.min).toBeLessThanOrEqual(narrow.max);
    expect(narrow).toEqual({ min: 280, max: 280 });

    const tiny = splitBoundsForStage(200);
    expect(tiny.min).toBeLessThanOrEqual(tiny.max);
    expect(tiny).toEqual({ min: 152, max: 152 });
  });

  it('falls back to default bounds before measurement', () => {
    expect(splitBoundsForStage(0)).toEqual(DEFAULT_SPLIT_BOUNDS);
  });

  it('clamps and resolves custom widths against bounds', () => {
    const bounds = { min: 280, max: 616 };
    expect(clampSplitWidth(200, bounds)).toBe(280);
    expect(clampSplitWidth(450.4, bounds)).toBe(450);
    expect(clampSplitWidth(900, bounds)).toBe(616);
    expect(resolveSplitWidth(null, bounds)).toBe(280);
    expect(resolveSplitWidth(500, bounds)).toBe(500);
  });
});
