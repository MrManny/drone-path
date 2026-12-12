import { describe, expect, it } from 'vitest';

import {
  DEFAULT_SPLIT_BOUNDS,
  clampSplitWidth,
  fitSplitWidth,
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

describe('fitSplitWidth (#764)', () => {
  it.each([
    { height: 576, ratio: 16 / 9, rail: 528 },
    { height: 790, ratio: 16 / 9, rail: 372 },
    { height: 600, ratio: 9 / 16, rail: 1192 },
    { height: 563, ratio: 16 / 9, rail: 551 },
  ])('fits footage at height $height and aspect ratio $ratio', ({ height, ratio, rail }) => {
    expect(fitSplitWidth(1600, height, ratio)).toBe(rail);
  });

  it.each([
    { stage: 0, height: 576, ratio: 16 / 9 },
    { stage: 1600, height: 0, ratio: 16 / 9 },
    { stage: 1600, height: 576, ratio: Number.NaN },
  ])('waits for usable dimensions ($stage, $height, $ratio)', ({ stage, height, ratio }) => {
    expect(fitSplitWidth(stage, height, ratio)).toBeNull();
  });
});
