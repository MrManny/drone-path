export interface ScreenPoint {
  x: number;
  y: number;
}

/** Distance differences below this are treated as noise: a pass must move this much
    away and back to end, and passes this close to the nearest one count as the same
    hit, so a crossing resolves by time rather than by a sub-pixel difference. */
const PASS_SLACK_PX = 3;

interface Sample {
  frame: number;
  dist: number;
}

interface Pass {
  frame: number;
  dist: number;
}

/** The nearest spot on the segment from frame `i` to `i + 1`, attributed to the nearer frame. */
function segmentSample(points: readonly ScreenPoint[], i: number, target: ScreenPoint): Sample {
  const a = points[i];
  const b = points[i + 1];
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len2 = vx * vx + vy * vy;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((target.x - a.x) * vx + (target.y - a.y) * vy) / len2));
  return { frame: t <= 0.5 ? i : i + 1, dist: Math.hypot(a.x + t * vx - target.x, a.y + t * vy - target.y) };
}

/** The track as seen from `target`: each frame, then the segment drawn to the next one. */
function* samples(points: readonly ScreenPoint[], target: ScreenPoint): Generator<Sample> {
  for (let i = 0; i < points.length; i++) {
    yield { frame: i, dist: Math.hypot(points[i].x - target.x, points[i].y - target.y) };
    if (i + 1 < points.length) yield segmentSample(points, i, target);
  }
}

/** Splits the track into passes near `target`: a pass ends when the track leaves the
    radius, or clearly moves away and clearly comes back without leaving it (a tight
    loop). Sub-pixel wobble along a straight trail never splits a pass. */
function passesWithin(points: readonly ScreenPoint[], target: ScreenPoint, radius: number): Pass[] {
  const passes: Pass[] = [];
  let current: Pass | null = null;
  // The farthest the track has strayed since the current pass's nearest sample.
  let peak = 0;
  for (const { frame, dist } of samples(points, target)) {
    if (dist > radius) {
      current = null;
    } else if (current === null || (peak > current.dist + PASS_SLACK_PX && dist < peak - PASS_SLACK_PX)) {
      current = { frame, dist };
      passes.push(current);
      peak = dist;
    } else if (dist < current.dist) {
      current.frame = frame;
      current.dist = dist;
      peak = dist;
    } else {
      peak = Math.max(peak, dist);
    }
  }
  return passes;
}

/**
 * The frame a pointer at `target` picks on a track drawn through `points` (one
 * per frame, joined by straight segments), or null when the track does not come
 * within `radius`. Each pass of the flight near the pointer picks its nearest
 * frame, the earliest on ties. Where the path crosses itself, the passes about as
 * near as the nearest one resolve to the one closest in time to `playhead`, the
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
    if (pass.dist > nearest + PASS_SLACK_PX) continue;
    if (best === null || Math.abs(pass.frame - playhead) < Math.abs(best.frame - playhead)) best = pass;
  }
  return best === null ? null : best.frame;
}
