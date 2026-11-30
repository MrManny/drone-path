export interface SplitBounds {
  min: number;
  max: number;
}

export const DEFAULT_SPLIT_BOUNDS: SplitBounds = { min: 280, max: 372 };
export const SPLIT_STEP_PX = 16;
export const SPLIT_LARGE_STEP_PX = 48;

const STAGE_PADDING_PX = 32;
const SPLITTER_WIDTH_PX = 16;
const MIN_VIDEO_WIDTH_PX = 360;
const MIN_RAIL_FLOOR_PX = 280;
const DEFAULT_RAIL_CEIL_PX = 372;
const DEFAULT_RAIL_RATIO = 0.28;

/** Computes the allowed map pane width range for the current stage width. */
export function splitBoundsForStage(stageWidth: number): SplitBounds {
  const inner = Math.max(0, stageWidth - STAGE_PADDING_PX);
  if (inner <= 0) return DEFAULT_SPLIT_BOUNDS;
  const rawMin = Math.round(
    Math.max(MIN_RAIL_FLOOR_PX, Math.min(DEFAULT_RAIL_CEIL_PX, inner * DEFAULT_RAIL_RATIO)),
  );
  const available = Math.max(0, inner - SPLITTER_WIDTH_PX);
  const min = Math.min(rawMin, available);
  const max = Math.max(min, inner - SPLITTER_WIDTH_PX - MIN_VIDEO_WIDTH_PX);
  return { min, max };
}

export function clampSplitWidth(width: number, bounds: SplitBounds): number {
  return Math.round(Math.max(bounds.min, Math.min(bounds.max, width)));
}

export function resolveSplitWidth(customWidth: number | null, bounds: SplitBounds): number {
  return customWidth === null ? bounds.min : clampSplitWidth(customWidth, bounds);
}
