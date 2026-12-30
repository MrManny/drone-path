export interface SplitBounds {
  min: number;
  max: number;
}

export const DEFAULT_SPLIT_BOUNDS: SplitBounds = { min: 280, max: 372 };
export const ATLAS_RAIL_MIN_PX = 310;
export const ATLAS_RAIL_DEFAULT_PX = 370;
export const ATLAS_RAIL_MAX_PX = 560;
export const DEFAULT_ATLAS_SPLIT_BOUNDS: SplitBounds = {
  min: ATLAS_RAIL_MIN_PX,
  max: ATLAS_RAIL_MAX_PX,
};
export const SPLIT_STEP_PX = 16;
export const SPLIT_LARGE_STEP_PX = 48;

const STAGE_PADDING_PX = 32;
const SPLITTER_WIDTH_PX = 16;
const MIN_VIDEO_WIDTH_PX = 360;
const ATLAS_MIN_MAP_WIDTH_PX = 440;
const MIN_RAIL_FLOOR_PX = 280;
const DEFAULT_RAIL_CEIL_PX = 372;
const DEFAULT_RAIL_RATIO = 0.28;

function splitPaneWidth(stageWidth: number): number {
  return Math.max(0, stageWidth - STAGE_PADDING_PX - SPLITTER_WIDTH_PX);
}

/** Computes the allowed map pane width range for the current stage width. */
export function splitBoundsForStage(stageWidth: number): SplitBounds {
  const inner = Math.max(0, stageWidth - STAGE_PADDING_PX);
  if (inner <= 0) return DEFAULT_SPLIT_BOUNDS;
  const rawMin = Math.round(
    Math.max(MIN_RAIL_FLOOR_PX, Math.min(DEFAULT_RAIL_CEIL_PX, inner * DEFAULT_RAIL_RATIO)),
  );
  const available = splitPaneWidth(stageWidth);
  const min = Math.min(rawMin, available);
  const max = Math.max(min, available - MIN_VIDEO_WIDTH_PX);
  return { min, max };
}

export function clampSplitWidth(width: number, bounds: SplitBounds): number {
  return Math.round(Math.max(bounds.min, Math.min(bounds.max, width)));
}

export function resolveSplitWidth(customWidth: number | null, bounds: SplitBounds): number {
  return customWidth === null ? bounds.min : clampSplitWidth(customWidth, bounds);
}

/** Computes the allowed Atlas flights rail width range for the current stage width. */
export function atlasSplitBoundsForStage(stageWidth: number): SplitBounds {
  if (stageWidth <= 0) return DEFAULT_ATLAS_SPLIT_BOUNDS;
  const available = Math.max(0, stageWidth - SPLITTER_WIDTH_PX);
  const min = Math.min(ATLAS_RAIL_MIN_PX, available);
  const maxByMap = Math.max(min, available - ATLAS_MIN_MAP_WIDTH_PX);
  const max = Math.max(min, Math.min(ATLAS_RAIL_MAX_PX, maxByMap));
  return { min, max };
}

export function resolveAtlasSplitWidth(customWidth: number | null, bounds: SplitBounds): number {
  return clampSplitWidth(customWidth ?? ATLAS_RAIL_DEFAULT_PX, bounds);
}

/** Gives the map the width left over after fitting the footage to the pane height. */
export function fitSplitWidth(
  stageWidth: number,
  videoPaneHeight: number,
  videoAspectRatio: number,
): number | null {
  const available = splitPaneWidth(stageWidth);
  const fittedVideoWidth = videoPaneHeight * videoAspectRatio;
  if (available <= 0 || !Number.isFinite(fittedVideoWidth) || fittedVideoWidth <= 0) return null;
  // Give any fractional pixel to the video so it can fill the pane height.
  return clampSplitWidth(Math.floor(available - fittedVideoWidth), splitBoundsForStage(stageWidth));
}
