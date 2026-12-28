// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  SHOT_FALLBACK_CHAR_WIDTH_PX,
  SHOT_ICON_MIN_WIDTH_PX,
  SHOT_LABEL_FONT,
  measureShotLabelWidth,
  resetShotLabelCache,
  shotDisplayMode,
  shotFullMinWidthPx,
  shotSegmentLayout,
} from '../../ui/lib/shotmotion.js';

afterEach(() => {
  resetShotLabelCache();
  vi.restoreAllMocks();
});

describe('measureShotLabelWidth', () => {
  it('returns 0 for an empty label', () => {
    expect(measureShotLabelWidth('')).toBe(0);
  });

  it('uses a cached 2D canvas context with the shot label font when available', () => {
    const fonts: string[] = [];
    const measureText = vi.fn((text: string) => {
      fonts.push(ctx.font);
      return { width: text.length * 6.5 } as TextMetrics;
    });
    const ctx = { font: '', measureText } as unknown as CanvasRenderingContext2D;
    const originalGetContext = HTMLCanvasElement.prototype.getContext;
    const getContext = vi.fn(() => ctx);
    HTMLCanvasElement.prototype.getContext = getContext as unknown as typeof originalGetContext;
    try {
      expect(measureShotLabelWidth('Orbit')).toBe(32.5);
      expect(measureShotLabelWidth('Orbit')).toBe(32.5);
      expect(measureShotLabelWidth('Gimbal reveal')).toBe(84.5);
      expect(getContext).toHaveBeenCalledTimes(1);
      expect(measureText).toHaveBeenCalledTimes(2);
      expect(fonts).toEqual([SHOT_LABEL_FONT, SHOT_LABEL_FONT]);
    } finally {
      HTMLCanvasElement.prototype.getContext = originalGetContext;
    }
  });

  it('falls back to 7px per character when 2D canvas measurement is unavailable', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(measureShotLabelWidth('Orbit')).toBe(5 * SHOT_FALLBACK_CHAR_WIDTH_PX);
    expect(measureShotLabelWidth('Gimbal-Enthüllung', () => null)).toBe(17 * SHOT_FALLBACK_CHAR_WIDTH_PX);
    expect(measureShotLabelWidth('Hover', () => 0)).toBe(5 * SHOT_FALLBACK_CHAR_WIDTH_PX);
  });
});

describe('shotFullMinWidthPx and shotDisplayMode', () => {
  it('adds padding, border, icon, and gap overhead (31px) to the measured label width', () => {
    expect(shotFullMinWidthPx('Orbit', () => 34)).toBe(65);
    expect(shotFullMinWidthPx('Gimbal-Enthüllung', () => 110)).toBe(141);
  });

  it.for([
    { shotWidthPx: 65, expected: 'full' },
    { shotWidthPx: 120, expected: 'full' },
    { shotWidthPx: 64.9, expected: 'icon' },
    { shotWidthPx: SHOT_ICON_MIN_WIDTH_PX, expected: 'icon' },
    { shotWidthPx: 15.9, expected: 'compact' },
    { shotWidthPx: 4, expected: 'compact' },
    { shotWidthPx: 0, expected: 'compact' },
  ] as const)('selects $expected mode when shotWidthPx is $shotWidthPx', ({ shotWidthPx, expected }) => {
    expect(shotDisplayMode(shotWidthPx, 'Orbit', () => 34)).toBe(expected);
  });
});

describe('shotSegmentLayout', () => {
  it('defaults to full mode when the lane width is unmeasured (<= 0)', () => {
    expect(shotSegmentLayout(5, 0, 'Orbit')).toEqual({
      mode: 'full',
      shotWidthPx: null,
      fullMinWidthPx: null,
    });
    expect(shotSegmentLayout(5, -10, 'Orbit')).toEqual({
      mode: 'full',
      shotWidthPx: null,
      fullMinWidthPx: null,
    });
  });

  it('transitions from compact to icon to full as widthPct grows (e.g. zooming in)', () => {
    const laneWidth = 600;
    const label = 'Gimbal-Enthüllung';
    const measure = () => 110;

    // 2% of 600px = 12px -> compact
    expect(shotSegmentLayout(2, laneWidth, label, measure).mode).toBe('compact');
    // 4% of 600px = 24px -> icon
    expect(shotSegmentLayout(4, laneWidth, label, measure).mode).toBe('icon');
    // 25% of 600px = 150px >= 141px -> full
    expect(shotSegmentLayout(25, laneWidth, label, measure).mode).toBe('full');
  });

  it.for([
    { widthPct: 0.4, laneWidth: 1000, expectedBorder: undefined },
    { widthPct: 0.3, laneWidth: 1000, expectedBorder: undefined },
    { widthPct: 0.25, laneWidth: 1000, expectedBorder: 1 },
    { widthPct: 0.15, laneWidth: 1000, expectedBorder: 1 },
    { widthPct: 0.1, laneWidth: 1000, expectedBorder: 0 },
  ])('adjusts hairline border width for $widthPct% of $laneWidth px', ({ widthPct, laneWidth, expectedBorder }) => {
    const layout = shotSegmentLayout(widthPct, laneWidth, 'Hover');
    expect(layout.mode).toBe('compact');
    expect(layout.borderInlineEndWidthPx).toBe(expectedBorder);
  });
});
