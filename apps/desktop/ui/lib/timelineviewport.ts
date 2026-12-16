export interface TimelineViewport {
  start: number;
  span: number;
}

export function fitTimeline(lastFrame: number): TimelineViewport {
  return { start: 0, span: lastFrame };
}

export function minimumTimelineSpan(lastFrame: number, fps: number): number {
  return Math.min(lastFrame, Math.max(1, Math.min(lastFrame / 2, fps)));
}

export function panTimeline(
  view: TimelineViewport, lastFrame: number, frames: number,
): TimelineViewport {
  const start = Math.max(0, Math.min(lastFrame - view.span, view.start + frames));
  return start === view.start ? view : { ...view, start };
}

export function zoomTimeline(
  view: TimelineViewport, lastFrame: number, minSpan: number, factor: number, anchor: number,
): TimelineViewport {
  const span = Math.max(minSpan, Math.min(lastFrame, view.span * factor));
  if (span === view.span) return view;
  return panTimeline({ start: view.start, span }, lastFrame, anchor * (view.span - span));
}

export function timelineFrame(view: TimelineViewport, fraction: number): number {
  return view.start + view.span * fraction;
}

export function timelinePercent(view: TimelineViewport, frame: number): number {
  return view.span > 0 ? (frame - view.start) * 100 / view.span : 0;
}

/** Zooms the timeline around `[startSec, endSec]` with surrounding context while staying within `[0, lastFrame]`. */
export function zoomTimelineToRange(
  lastFrame: number,
  fps: number,
  minSpan: number,
  startSec: number,
  endSec: number,
): TimelineViewport {
  if (
    lastFrame <= minSpan ||
    !(fps > 0) ||
    !Number.isFinite(startSec) ||
    !Number.isFinite(endSec)
  ) {
    return fitTimeline(lastFrame);
  }
  const rangeStart = Math.max(0, Math.min(lastFrame, startSec * fps));
  const rangeEnd = Math.max(rangeStart, Math.min(lastFrame, endSec * fps));
  const rangeSpan = Math.max(1, rangeEnd - rangeStart);
  const paddingFrames = Math.max(rangeSpan * 0.5, 2 * fps);
  const span = Math.max(minSpan, Math.min(lastFrame, rangeSpan + paddingFrames * 2));
  if (span >= lastFrame) return fitTimeline(lastFrame);
  const center = (rangeStart + rangeEnd) / 2;
  const start = Math.max(0, Math.min(lastFrame - span, center - span / 2));
  return { start, span };
}
