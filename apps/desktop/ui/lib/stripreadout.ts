import type { SceneData } from 'drone-path-engine/renderer/scene';

export interface StripTelemetry {
  /** m/s, rounded to the one decimal the strip shows. */
  speed: number | null;
  /** Meters, rounded to the whole number the strip shows. */
  alt: number | null;
}

export type TelemetrySource = Pick<SceneData, 'speed' | 'alt'>;

export const EMPTY_TELEMETRY: StripTelemetry = { speed: null, alt: null };

function sampleAt(channel: readonly (number | null)[] | undefined, frame: number): number | null {
  if (!channel || channel.length === 0) return null;
  const i = Math.max(0, Math.min(channel.length - 1, Math.round(frame)));
  const value = channel[i];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// `|| 0` folds -0 into 0, so a tiny negative altitude reads "0" and compares equal to it.
function roundTo(value: number, fractionDigits: number): number {
  const scale = 10 ** fractionDigits;
  return Math.round(value * scale) / scale || 0;
}

export function stripTelemetryAt(
  source: Partial<TelemetrySource> | null | undefined,
  frame: number,
): StripTelemetry {
  if (!source) return EMPTY_TELEMETRY;
  const speed = sampleAt(source.speed, frame);
  const alt = sampleAt(source.alt, frame);
  return {
    speed: speed !== null ? roundTo(speed, 1) : null,
    alt: alt !== null ? roundTo(alt, 0) : null,
  };
}

export function sameStripTelemetry(a: StripTelemetry, b: StripTelemetry): boolean {
  return a.speed === b.speed && a.alt === b.alt;
}
