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
