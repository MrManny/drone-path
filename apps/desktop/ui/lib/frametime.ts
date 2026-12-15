import { timeAt } from 'drone-path-core/frametime';

import type { TimelineViewport } from './timelineviewport.js';

// requestVideoFrameCallback quantizes mediaTime to the microsecond, so the
// product can land just under frame i's integer; the slack covers that error
// in frame units but stays below half a frame.
const QUANTIZATION_SLACK_SEC = 1.25e-6;

export function frameFromMediaTime(mediaTime: number, fps: number, frames: number): number {
  return clampFrame(Math.floor((mediaTime + QUANTIZATION_SLACK_SEC) * fps), frames);
}

export function clampFrame(i: number, frames: number): number {
  return Math.max(0, Math.min(frames - 1, i));
}

// Explicit seeks land half a frame into frame i's span: an exact i / fps can
// fall under frame i's PTS and settle the previous frame (#92).
export function frameMidTime(frame: number, fps: number): number {
  return (frame + 0.5) / fps;
}

export function formatTime(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  return Math.floor(total / 60) + ':' + ('0' + (total % 60)).slice(-2);
}

export function formatTimeReadout(frame: number, fps: number, durationSec: number): string {
  return `${formatTime(timeAt(frame, fps))} / ${formatTime(durationSec)}`;
}

const TICK_STEPS_SEC = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 20, 30, 60, 120, 300, 600];
const MAX_TICKS = 6;

function tickStep(spanSec: number, minStepSec: number): number {
  return TICK_STEPS_SEC.find((step) => step >= minStepSec && spanSec / step <= MAX_TICKS)
    ?? TICK_STEPS_SEC[TICK_STEPS_SEC.length - 1];
}

export function timelineTicks(durationSec: number): number[] {
  if (!(durationSec > 0)) return [];
  const step = tickStep(durationSec, 1);
  const ticks: number[] = [];
  for (let t = 0; t < durationSec; t += step) ticks.push(t);
  const last = Math.round(durationSec);
  if (ticks[ticks.length - 1] !== last) ticks.push(last);
  return ticks;
}

export function timelineViewportTicks(view: TimelineViewport, fps: number): number[] {
  const start = view.start / fps;
  const end = (view.start + view.span) / fps;
  const step = tickStep(end - start, 0);
  const ticks: number[] = [];
  for (let index = Math.ceil(start / step); index * step <= end; index += 1) {
    ticks.push(Math.round(index * step * 10) / 10);
  }
  return ticks;
}
