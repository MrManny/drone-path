import type { SceneData } from 'drone-path-engine/renderer/scene';

export interface StripTelemetry {
  speed: string | null;
  alt: string | null;
}

export type TelemetrySource = Pick<SceneData, 'speed' | 'alt' | 'hud'>;

export const EMPTY_TELEMETRY: StripTelemetry = { speed: null, alt: null };

function validSample(value: number | null | undefined): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function sampleAt(channel: readonly (number | null)[] | undefined, frame: number): number | null {
  if (!channel || channel.length === 0) return null;
  const i = Math.max(0, Math.min(channel.length - 1, Math.round(frame)));
  const value = channel[i];
  return validSample(value) ? value : null;
}

/** Formats enabled and finite telemetry samples for the Review map strip at a playhead frame. */
export function stripTelemetryAt(
  source: Partial<TelemetrySource> | null | undefined,
  frame: number,
): StripTelemetry {
  if (!source?.hud) return EMPTY_TELEMETRY;
  const speed = source.hud.speed ? sampleAt(source.speed, frame) : null;
  const alt = source.hud.alt ? sampleAt(source.alt, frame) : null;
  return {
    speed: speed !== null ? speed.toFixed(1) : null,
    alt: alt !== null ? String(Math.round(alt)) : null,
  };
}

export function sameStripTelemetry(a: StripTelemetry, b: StripTelemetry): boolean {
  return a.speed === b.speed && a.alt === b.alt;
}
