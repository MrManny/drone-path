export interface ScreenPoint {
  x: number;
  y: number;
}

/** Passes this close to the nearest one count as the same hit, so a crossing
    resolves by time rather than by a sub-pixel distance difference. */
const CROSSING_SLACK_PX = 3;

interface Pass {
  frame: number;
  dist: number;
}

function passesWithin(points: readonly ScreenPoint[], target: ScreenPoint, radius: number): Pass[] {
  const passes: Pass[] = [];
  let current: Pass | null = null;
  for (let i = 0; i < points.length; i++) {
    const dist = Math.hypot(points[i].x - target.x, points[i].y - target.y);
    if (dist > radius) {
      current = null;
    } else if (current === null) {
      current = { frame: i, dist };
      passes.push(current);
    } else if (dist < current.dist) {
      current.frame = i;
      current.dist = dist;
    }
  }
  return passes;
}

/**
 * The frame a pointer at `target` picks on a track drawn through `points` (one
 * per frame), or null when no point lies within `radius`. Each run of frames
 * within the radius is one pass of the flight; a pass picks its nearest frame,
 * the earliest on ties. Where the path crosses itself, the passes about as near
 * as the nearest one resolve to the one closest in time to `playhead`, the
 * earlier on ties.
 */
export function pickTrackFrame(
  points: readonly ScreenPoint[],
  target: ScreenPoint,
  radius: number,
  playhead: number,
): number | null {
  const passes = passesWithin(points, target, radius);
  if (passes.length === 0) return null;
  const nearest = Math.min(...passes.map((pass) => pass.dist));
  let best: Pass | null = null;
  for (const pass of passes) {
    if (pass.dist > nearest + CROSSING_SLACK_PX) continue;
    if (best === null || Math.abs(pass.frame - playhead) < Math.abs(best.frame - playhead)) best = pass;
  }
  return best === null ? null : best.frame;
}
