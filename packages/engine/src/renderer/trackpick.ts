export interface ScreenPoint {
  x: number;
  y: number;
}

/** Distance differences below this are treated as noise: a pass must move this much
    away and back to end, and passes this close to the nearest one count as the same
    hit, so a crossing resolves by time rather than by a sub-pixel difference. */
const PASS_SLACK_PX = 3;

/** Segments whose bounding box covers more grid cells than this (e.g. a jump across a
    GPS gap) are checked on every pick rather than bucketed cell by cell. */
const MAX_SEGMENT_CELLS = 16;

/** Keeps cell keys unique for any on-screen coordinate; a collision only adds candidates. */
const CELL_KEY_STRIDE = 0x4000000;

interface Pass {
  frame: number;
  dist: number;
}

/** A uniform grid over the segments of a track's screen points, built by `indexTrack`. */
export interface TrackIndex {
  cell: number;
  /** Segment indices (from frame `i` to `i + 1`) by the grid cells their bounding box touches. */
  buckets: Map<number, number[]>;
  /** Segments too large to bucket, candidates for every pick. */
  long: number[];
}

const cellKey = (cx: number, cy: number): number => cx * CELL_KEY_STRIDE + cy;

/** Buckets each segment of `points` into a grid of `cell`-pixel cells for `pickTrackFrame`. */
export function indexTrack(points: readonly ScreenPoint[], cell: number): TrackIndex {
  const buckets = new Map<number, number[]>();
  const long: number[] = [];
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const x0 = Math.floor(Math.min(a.x, b.x) / cell);
    const x1 = Math.floor(Math.max(a.x, b.x) / cell);
    const y0 = Math.floor(Math.min(a.y, b.y) / cell);
    const y1 = Math.floor(Math.max(a.y, b.y) / cell);
    // Negated so non-finite coordinates also land in `long`.
    if (!((x1 - x0 + 1) * (y1 - y0 + 1) <= MAX_SEGMENT_CELLS)) {
      long.push(i);
      continue;
    }
    for (let cx = x0; cx <= x1; cx++) {
      for (let cy = y0; cy <= y1; cy++) {
        const key = cellKey(cx, cy);
        const bucket = buckets.get(key);
        if (bucket) bucket.push(i);
        else buckets.set(key, [i]);
      }
    }
  }
  return { cell, buckets, long };
}

/** The ascending, distinct segments that may come within `radius` of `target`, or null
    when visiting the grid would cost more than scanning every segment. */
function candidateSegments(index: TrackIndex, target: ScreenPoint, radius: number): number[] | null {
  const { cell, buckets, long } = index;
  const x0 = Math.floor((target.x - radius) / cell);
  const x1 = Math.floor((target.x + radius) / cell);
  const y0 = Math.floor((target.y - radius) / cell);
  const y1 = Math.floor((target.y + radius) / cell);
  if (!((x1 - x0 + 1) * (y1 - y0 + 1) <= buckets.size)) return null;
  const found = long.slice();
  for (let cx = x0; cx <= x1; cx++) {
    for (let cy = y0; cy <= y1; cy++) {
      const bucket = buckets.get(cellKey(cx, cy));
      if (bucket) for (const i of bucket) found.push(i);
    }
  }
  found.sort((p, q) => p - q);
  let n = 0;
  for (const i of found) if (n === 0 || found[n - 1] !== i) found[n++] = i;
  found.length = n;
  return found;
}

/** Splits the track into passes near `target`: a pass ends when the track leaves the
    radius, or clearly moves away and clearly comes back without leaving it (a tight
    loop). Sub-pixel wobble along a straight trail never splits a pass. The track is
    seen as each frame, then the segment drawn to the next one; only `segments` (all
    when null) and their end frames are visited, as any skipped segment, and with it
    its end frames, lies beyond the radius. */
function passesWithin(
  points: readonly ScreenPoint[],
  target: ScreenPoint,
  radius: number,
  segments: readonly number[] | null,
): Pass[] {
  const passes: Pass[] = [];
  let current: Pass | null = null;
  // The farthest the track has strayed since the current pass's nearest sample.
  let peak = 0;
  const visit = (frame: number, dist: number): void => {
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
  };
  const visitFrame = (i: number): void => visit(i, Math.hypot(points[i].x - target.x, points[i].y - target.y));
  // The nearest spot on the segment from frame `i` to `i + 1`, attributed to the nearer frame.
  const visitSegment = (i: number): void => {
    const a = points[i];
    const b = points[i + 1];
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const len2 = vx * vx + vy * vy;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((target.x - a.x) * vx + (target.y - a.y) * vy) / len2));
    visit(t <= 0.5 ? i : i + 1, Math.hypot(a.x + t * vx - target.x, a.y + t * vy - target.y));
  };

  if (points.length === 1) visitFrame(0);
  const count = segments === null ? points.length - 1 : segments.length;
  let prev = -2;
  for (let k = 0; k < count; k++) {
    const i = segments === null ? k : segments[k];
    if (i !== prev + 1) {
      current = null;
      visitFrame(i);
    }
    visitSegment(i);
    visitFrame(i + 1);
    prev = i;
  }
  return passes;
}

/**
 * The frame a pointer at `target` picks on a track drawn through `points` (one
 * per frame, joined by straight segments), or null when the track does not come
 * within `radius`. Each pass of the flight near the pointer picks its nearest
 * frame, the earliest on ties. Where the path crosses itself, the passes about as
 * near as the nearest one resolve to the one closest in time to `playhead`, the
 * earlier on ties. An `index` built from the same `points` limits the work to the
 * segments near `target` without changing the result.
 */
export function pickTrackFrame(
  points: readonly ScreenPoint[],
  target: ScreenPoint,
  radius: number,
  playhead: number,
  index?: TrackIndex,
): number | null {
  const segments = index ? candidateSegments(index, target, radius) : null;
  const passes = passesWithin(points, target, radius, segments);
  if (passes.length === 0) return null;
  const nearest = Math.min(...passes.map((pass) => pass.dist));
  let best: Pass | null = null;
  for (const pass of passes) {
    if (pass.dist > nearest + PASS_SLACK_PX) continue;
    if (best === null || Math.abs(pass.frame - playhead) < Math.abs(best.frame - playhead)) best = pass;
  }
  return best === null ? null : best.frame;
}
