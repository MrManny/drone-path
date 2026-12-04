import type { LatLngTuple } from 'leaflet';

export interface TrailLayer {
  setLatLngs(points: LatLngTuple[]): void;
  /** Drops the last `drop` points, appends `points`, and redraws once. */
  spliceTail(drop: number, points: LatLngTuple[]): void;
}

export interface TrailController {
  setFrame(i: number): void;
}

export interface TrailTrack {
  lat: readonly number[];
  lon: readonly number[];
  frame: readonly number[];
}

export interface FrameTrack {
  lat: readonly number[];
  lon: readonly number[];
}

export function lastIndexAtOrBefore(trailFrame: readonly number[], i: number): number {
  let lo = 0;
  let hi = trailFrame.length - 1;
  let k = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (trailFrame[mid] <= i) {
      k = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return k;
}

export function createTrailController(
  trail: TrailTrack,
  frames: FrameTrack,
  layers: readonly TrailLayer[],
): TrailController {
  let lastFrame: number | null = null;
  // Last kept trail index on screen; null until the first full draw.
  let drawnEnd: number | null = null;
  let drawnTip = false;
  let drawn = false;

  const keptPoints = (from: number, to: number): Array<[number, number]> => {
    const points: Array<[number, number]> = [];
    for (let j = from; j <= to; j++) points.push([trail.lat[j], trail.lon[j]]);
    return points;
  };

  const drawFull = (end: number, tip: [number, number] | null): void => {
    const points = keptPoints(0, end);
    if (tip !== null) points.push(tip);
    if (points.length === 0 && !drawn) return;
    drawnEnd = end;
    drawnTip = tip !== null;
    drawn = points.length > 0;
    for (const layer of layers) layer.setLatLngs(points);
  };

  // While the kept prefix only grows, swapping the old tip for the new points
  // yields the same polyline as a full rebuild at O(new points) cost.
  const drawTail = (prevEnd: number, end: number, tip: [number, number] | null): void => {
    const drop = drawnTip ? 1 : 0;
    const points = keptPoints(prevEnd + 1, end);
    if (tip !== null) points.push(tip);
    drawnEnd = end;
    drawnTip = tip !== null;
    drawn = end >= 0 || drawnTip;
    if (drop === 0 && points.length === 0) return;
    for (const layer of layers) layer.spliceTail(drop, points);
  };

  return {
    setFrame(i: number): void {
      if (i === lastFrame) return;
      lastFrame = i;
      const tip: [number, number] | null =
        i >= 0 && i < frames.lat.length ? [frames.lat[i], frames.lon[i]] : null;
      // A kept point at exactly frame i would duplicate the tip's position.
      let end = lastIndexAtOrBefore(trail.frame, i);
      if (tip !== null && trail.frame[end] === i) end -= 1;
      if (drawnEnd === null || end < drawnEnd) drawFull(end, tip);
      else drawTail(drawnEnd, end, tip);
    },
  };
}
