export type ShotDisplayMode = 'full' | 'icon' | 'compact';

export type MeasureTextWidth = (text: string, font: string) => number | null;

export const SHOT_LABEL_FONT = '500 12px "Segoe UI Variable", "Segoe UI", sans-serif';
export const SHOT_HORIZONTAL_PADDING_PX = 12;
export const SHOT_BORDER_PX = 2;
export const SHOT_ICON_SIZE_PX = 12;
export const SHOT_ICON_GAP_PX = 5;
export const SHOT_ICON_MIN_WIDTH_PX = 16;
export const SHOT_THIN_BORDER_MAX_WIDTH_PX = 3;
export const SHOT_FALLBACK_CHAR_WIDTH_PX = 7;

const SHOT_FULL_OVERHEAD_PX =
  SHOT_HORIZONTAL_PADDING_PX + SHOT_BORDER_PX + SHOT_ICON_SIZE_PX + SHOT_ICON_GAP_PX;

let cachedContext: CanvasRenderingContext2D | null | undefined;
const labelWidthCache = new Map<string, number>();

export function resetShotLabelCache(): void {
  cachedContext = undefined;
  labelWidthCache.clear();
}

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (cachedContext !== undefined) return cachedContext;
  if (typeof document === 'undefined') {
    cachedContext = null;
    return null;
  }
  try {
    cachedContext = document.createElement('canvas').getContext('2d');
  } catch {
    cachedContext = null;
  }
  return cachedContext;
}

/** Measures shot label width via a cached 2D canvas context, falling back to a fixed per-character estimate. */
export function measureShotLabelWidth(label: string, measureText?: MeasureTextWidth): number {
  if (label.length === 0) return 0;
  if (measureText) {
    const measured = measureText(label, SHOT_LABEL_FONT);
    if (measured !== null && Number.isFinite(measured) && measured > 0) {
      return measured;
    }
    return label.length * SHOT_FALLBACK_CHAR_WIDTH_PX;
  }
  const cached = labelWidthCache.get(label);
  if (cached !== undefined) return cached;
  const ctx = getMeasureContext();
  if (ctx) {
    ctx.font = SHOT_LABEL_FONT;
    const width = ctx.measureText(label).width;
    if (Number.isFinite(width) && width > 0) {
      labelWidthCache.set(label, width);
      return width;
    }
  }
  const fallback = label.length * SHOT_FALLBACK_CHAR_WIDTH_PX;
  labelWidthCache.set(label, fallback);
  return fallback;
}

/** Minimum pixel width required to show both the motion icon and full label without clipping. */
export function shotFullMinWidthPx(label: string, measureText?: MeasureTextWidth): number {
  return SHOT_FULL_OVERHEAD_PX + measureShotLabelWidth(label, measureText);
}

/** Chooses `'full'`, `'icon'`, or `'compact'` display mode for a shot segment of `shotWidthPx` pixels. */
export function shotDisplayMode(
  shotWidthPx: number,
  label: string,
  measureText?: MeasureTextWidth,
): ShotDisplayMode {
  if (!Number.isFinite(shotWidthPx) || shotWidthPx < 0) return 'full';
  if (shotWidthPx >= shotFullMinWidthPx(label, measureText)) return 'full';
  if (shotWidthPx >= SHOT_ICON_MIN_WIDTH_PX) return 'icon';
  return 'compact';
}

export interface ShotSegmentLayout {
  mode: ShotDisplayMode;
  shotWidthPx: number | null;
  fullMinWidthPx: number | null;
  borderInlineEndWidthPx?: number;
}

/** Computes adaptive shot segment display mode and hairline border width for a lane pixel width. */
export function shotSegmentLayout(
  widthPct: number,
  laneWidthPx: number,
  label: string,
  measureText?: MeasureTextWidth,
): ShotSegmentLayout {
  // Default to 'full' when the lane has not been measured yet (e.g. jsdom with zero-sized layout).
  if (!Number.isFinite(laneWidthPx) || laneWidthPx <= 0) {
    return {
      mode: 'full',
      shotWidthPx: null,
      fullMinWidthPx: null,
    };
  }
  const fullMinWidthPx = shotFullMinWidthPx(label, measureText);
  const shotWidthPx = Number.isFinite(widthPct) && widthPct > 0 ? (widthPct / 100) * laneWidthPx : 0;
  const mode = shotDisplayMode(shotWidthPx, label, measureText);
  const borderInlineEndWidthPx =
    shotWidthPx > 0 && shotWidthPx < SHOT_THIN_BORDER_MAX_WIDTH_PX
      ? (shotWidthPx < 1.5 ? 0 : 1)
      : undefined;
  return {
    mode,
    shotWidthPx,
    fullMinWidthPx,
    borderInlineEndWidthPx,
  };
}
