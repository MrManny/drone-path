import type { SceneData } from 'drone-path-engine/renderer/scene';

export interface StripTelemetry {
  speed: string | null;
  alt: string | null;
}

export type TelemetrySource = Pick<SceneData, 'speed' | 'alt'>;

export const EMPTY_TELEMETRY: StripTelemetry = { speed: null, alt: null };

function sampleAt(channel: readonly (number | null)[] | undefined, frame: number): number | null {
  if (!channel || channel.length === 0) return null;
  const i = Math.max(0, Math.min(channel.length - 1, Math.round(frame)));
  const value = channel[i];
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function stripTelemetryAt(
  source: Partial<TelemetrySource> | null | undefined,
  frame: number,
): StripTelemetry {
  if (!source) return EMPTY_TELEMETRY;
  const speed = sampleAt(source.speed, frame);
  const alt = sampleAt(source.alt, frame);
  return {
    speed: speed !== null ? speed.toFixed(1) : null,
    alt: alt !== null ? String(Math.round(alt)) : null,
  };
}

export function sameStripTelemetry(a: StripTelemetry, b: StripTelemetry): boolean {
  return a.speed === b.speed && a.alt === b.alt;
}
