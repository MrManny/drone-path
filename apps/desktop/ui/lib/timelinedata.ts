import type { KinematicShot, ShotType } from 'drone-path-core/shot-segmentation';
import type { ArchivePointFramingSample, UiSession } from '../../shared/ipc.js';
import { decimalSeparator, fixed, formatNumber } from '../../shared/desktop-i18n/loader.js';
import type { Locale, Translate } from '../../shared/desktop-i18n/loader.js';
import { formatTime, formatTimeReadout } from './frametime.js';

export type Metric = 'altitude' | 'speed' | 'sharpness' | 'centerDistance';

const MAX_FRAMING_CONTINUITY_GAP_SEC = 1.5;

export interface Point {
  time: number;
  value: number | null;
  x?: number;
  y?: number;
}

export interface TimelineLane {
  metric: Metric;
  points: readonly Point[];
}

export interface TimelineData {
  lanes: TimelineLane[];
  shots: KinematicShot[];
}

function finiteValue(value: number | null | undefined): number | null {
  return value !== null && value !== undefined && Number.isFinite(value) ? value : null;
}

function framingLanePoints(samples: readonly ArchivePointFramingSample[]): Point[] {
  const sorted = samples
    .filter(({ tSec }) => Number.isFinite(tSec) && tSec >= 0)
    .sort((a, b) => a.tSec - b.tSec);
  const points: Point[] = [];
  let lastValidTime: number | null = null;
  let gapInserted = false;
  for (const sample of sorted) {
    const distance = sample.inFrame ? finiteValue(sample.centerDistancePct) : null;
    const x = sample.inFrame ? finiteValue(sample.x) : null;
    const y = sample.inFrame ? finiteValue(sample.y) : null;
    if (distance !== null && x !== null && y !== null) {
      if (lastValidTime !== null && !gapInserted && sample.tSec - lastValidTime > MAX_FRAMING_CONTINUITY_GAP_SEC) {
        points.push({ time: (lastValidTime + sample.tSec) / 2, value: null });
      }
      points.push({ time: sample.tSec, value: distance, x, y });
      lastValidTime = sample.tSec;
      gapInserted = false;
    } else {
      points.push({ time: sample.tSec, value: null });
      gapInserted = true;
    }
  }
  return points;
}

export function timelineData(
  { scene, altitude, video, sharpness, shots }: UiSession,
  pointFraming?: readonly ArchivePointFramingSample[],
): TimelineData {
  const lanes: TimelineLane[] = [];
  const addTelemetry = (metric: Metric, values: readonly (number | null)[]) => {
    if (video.fps > 0 && values.some((value) => finiteValue(value) !== null)) {
      lanes.push({
        metric,
        points: values.map((value, frame) => ({ time: frame / video.fps, value: finiteValue(value) })),
      });
    }
  };
  addTelemetry('altitude', scene?.alt ?? altitude ?? []);
  addTelemetry('speed', scene?.speed ?? []);
  if (sharpness !== undefined) {
    lanes.push({
      metric: 'sharpness',
      points: sharpness.filter(({ tSec }) => Number.isFinite(tSec) && tSec >= 0)
        .map(({ tSec, sharpnessScore }) => ({ time: tSec, value: finiteValue(sharpnessScore) }))
        .sort((a, b) => a.time - b.time),
    });
  }
  if (pointFraming !== undefined && pointFraming.length > 0) {
    lanes.push({
      metric: 'centerDistance',
      points: framingLanePoints(pointFraming),
    });
  }
  return { lanes, shots: shots ?? [] };
}

function firstPointAfter(points: readonly Point[], time: number): number {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (points[mid].time <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function valueAt(points: readonly Point[], time: number): number | null {
  const index = firstPointAfter(points, time);
  const previous = points[index - 1];
  if (previous?.time === time) return previous.value;
  const next = points[index];
  if (previous === undefined || next === undefined || previous.value === null || next.value === null) return null;
  const fraction = (time - previous.time) / (next.time - previous.time);
  return previous.value + fraction * (next.value - previous.value);
}

export function framingSampleAt(
  points: readonly Point[],
  time: number,
): { distance: number; x: number; y: number } | null {
  const index = firstPointAfter(points, time);
  const previous = points[index - 1];
  if (
    previous?.time === time &&
    previous.value !== null &&
    previous.x !== undefined &&
    previous.y !== undefined
  ) {
    return { distance: previous.value, x: previous.x, y: previous.y };
  }
  const next = points[index];
  if (
    previous === undefined ||
    next === undefined ||
    previous.value === null ||
    next.value === null ||
    previous.x === undefined ||
    previous.y === undefined ||
    next.x === undefined ||
    next.y === undefined
  ) {
    return null;
  }
  const span = next.time - previous.time;
  if (!(span > 0)) return { distance: previous.value, x: previous.x, y: previous.y };
  const fraction = (time - previous.time) / span;
  return {
    distance: previous.value + fraction * (next.value - previous.value),
    x: previous.x + fraction * (next.x - previous.x),
    y: previous.y + fraction * (next.y - previous.y),
  };
}

function nearestValueAt(points: readonly Point[], time: number, maxDistance: number): number | null {
  const index = firstPointAfter(points, time);
  const previous = points[index - 1];
  const next = points[index];
  const previousDistance = previous === undefined ? Infinity : time - previous.time;
  const nextDistance = next === undefined ? Infinity : next.time - time;
  if (Math.min(previousDistance, nextDistance) > maxDistance) return null;
  return (previousDistance <= nextDistance ? previous : next)?.value ?? null;
}

// Shot ends are exclusive so adjacent shots never overlap, except the last shot, whose end
// is the final frame of the recording and still belongs to it.
export function shotIndexAt(shots: readonly KinematicShot[], time: number): number {
  return shots.findIndex(
    ({ startSec, endSec }, index) =>
      time >= startSec && (time < endSec || (index === shots.length - 1 && time <= endSec)),
  );
}

export function shotAt(shots: readonly KinematicShot[], time: number): KinematicShot | undefined {
  const index = shotIndexAt(shots, time);
  return index >= 0 ? shots[index] : undefined;
}

export function timelineTime(time: number, locale: Locale): string {
  const tenths = Math.round(time * 10);
  return `${formatTime(Math.floor(tenths / 10))}${decimalSeparator(locale)}${tenths % 10}`;
}

export function laneLabel(metric: Metric, t: Translate): string {
  switch (metric) {
    case 'altitude': return t('chipreadouts.altitude');
    case 'speed': return t('chipreadouts.speed');
    case 'sharpness': return t('timelinePanel.sharpness');
    case 'centerDistance': return t('timelinePanel.centerDistance');
  }
}

export function shotLabel(type: ShotType, t: Translate): string {
  switch (type) {
    case 'takeoff': return t('timelinePanel.takeoff');
    case 'landing': return t('timelinePanel.landing');
    case 'hover': return t('timelinePanel.hover');
    case 'smooth-glide': return t('timelinePanel.smoothGlide');
    case 'orbit': return t('timelinePanel.orbit');
    case 'gimbal-reveal': return t('timelinePanel.gimbalReveal');
    case 'reposition': return t('timelinePanel.reposition');
  }
}

export function shotMetadataReadouts(shot: KinematicShot, t: Translate, locale: Locale) {
  const type = shotLabel(shot.type, t);
  const range = t('timelinePanel.shotRange', {
    start: timelineTime(shot.startSec, locale),
    end: timelineTime(shot.endSec, locale),
  });
  const smoothness = formatNumber(locale, shot.smoothness, { fractionDigits: 2 });
  const exposure = shot.exposureStable
    ? t('timelinePanel.exposureStable')
    : t('timelinePanel.exposureVariable');
  return { type, range, smoothness, exposure };
}

export function timelineReadouts(
  data: TimelineData, time: number, t: Translate, locale: Locale, halfFrameSec?: number,
) {
  const shot = shotAt(data.shots, time);
  return [
    ...data.lanes.map(({ metric, points }) => {
      if (metric === 'centerDistance') {
        const sample = framingSampleAt(points, time);
        const reading = sample
          ? t('timelinePanel.centerDistanceReading', {
              distance: formatNumber(locale, sample.distance, { maxFractionDigits: 1 }),
              x: fixed(sample.x, 2),
              y: fixed(sample.y, 2),
            })
          : t('timelinePanel.unavailable');
        return { label: laneLabel(metric, t), reading };
      }
      const value = metric === 'sharpness' && halfFrameSec !== undefined
        ? nearestValueAt(points, time, halfFrameSec)
        : valueAt(points, time);
      const text = value === null ? t('timelinePanel.unavailable') : formatNumber(locale, value, { maxFractionDigits: 1 });
      const reading = value === null || metric === 'sharpness' ? text
        : metric === 'altitude' ? t('timelinePanel.meters', { value: text })
        : t('timelinePanel.metersPerSecond', { value: text });
      return { label: laneLabel(metric, t), reading };
    }),
    ...(shot ? [{ label: t('timelinePanel.shots'), reading: shotLabel(shot.type, t) }] : []),
  ];
}

export function timelineScrubReadout(
  frame: number, fps: number, durationSec: number, data: TimelineData, t: Translate, locale: Locale,
): string {
  const time = formatTimeReadout(frame, fps, durationSec);
  if (data.lanes.length === 0 && data.shots.length === 0) return time;
  const values = timelineReadouts(data, fps > 0 ? frame / fps : 0, t, locale, fps > 0 ? 0.5 / fps : 0);
  return [time, ...values.map(({ label, reading }) => t('timelinePanel.labeledValue', { label, reading }))].join('; ');
}

// Keep endpoints and extrema per horizontal bucket, without joining across a telemetry gap.
export function lanePlot(lane: TimelineLane, endSec: number): string {
  let min = lane.metric === 'sharpness' || lane.metric === 'centerDistance' ? 0 : Infinity;
  let max = lane.metric === 'sharpness' || lane.metric === 'centerDistance' ? 100 : -Infinity;
  for (const { value } of lane.points) {
    if (value === null) continue;
    min = Math.min(min, value);
    max = Math.max(max, value);
  }
  const width = 1000;
  const paths: string[] = [];
  let penDown = false;
  let bucket = -1;
  let first = -1;
  let last = -1;
  let low = -1;
  let high = -1;
  const valueOf = (i: number) => lane.points[i].value as number;
  const xOf = (time: number) => endSec > 0 ? Math.min(width, (time / endSec) * width) : 0;
  const flush = () => {
    if (first < 0) return;
    for (const i of [...new Set([first, low, high, last])].sort((a, b) => a - b)) {
      const x = xOf(lane.points[i].time).toFixed(2);
      const y = (max === min ? 10 : 18 - 16 * (valueOf(i) - min) / (max - min)).toFixed(2);
      paths.push(penDown ? `L${x} ${y}` : `M${x} ${y}l0 0`);
      penDown = true;
    }
    first = -1;
  };
  lane.points.forEach(({ time, value }, i) => {
    if (value === null) {
      flush();
      penDown = false;
      return;
    }
    const nextBucket = Math.floor(xOf(time));
    if (bucket !== nextBucket) flush();
    bucket = nextBucket;
    if (first < 0) first = low = high = i;
    last = i;
    if (value < valueOf(low)) low = i;
    if (value > valueOf(high)) high = i;
  });
  flush();
  return paths.join(' ');
}
