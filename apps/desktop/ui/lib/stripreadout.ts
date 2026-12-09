import type { SceneData } from 'drone-path-engine/renderer/scene';

/** Readouts rounded to the strip's precision: speed to 0.1 m/s, altitude to whole meters. */
export interface StripTelemetry {
  speed: number | null;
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

export function stripTelemetryAt(
  source: Partial<TelemetrySource> | null | undefined,
  frame: number,
): StripTelemetry {
  if (!source) return EMPTY_TELEMETRY;
  const speed = sampleAt(source.speed, frame);
  const alt = sampleAt(source.alt, frame);
  return {
    speed: speed !== null ? Math.round(speed * 10) / 10 : null,
    alt: alt !== null ? Math.round(alt) : null,
  };
}

export function sameStripTelemetry(a: StripTelemetry, b: StripTelemetry): boolean {
  return a.speed === b.speed && a.alt === b.alt;
}

/** Rounded live telemetry for the on-map export-style HUD overlay. */
export interface LiveHudTelemetry {
  headingDeg: number | null;
  alt: number | null;
  speed: number | null;
}

export type LiveHudSource = Pick<SceneData, 'headingDeg' | 'alt' | 'speed'>;

export const EMPTY_HUD_TELEMETRY: LiveHudTelemetry = {
  headingDeg: null,
  alt: null,
  speed: null,
};

export function liveHudTelemetryAt(
  source: Partial<LiveHudSource> | null | undefined,
  frame: number,
): LiveHudTelemetry {
  if (!source) return EMPTY_HUD_TELEMETRY;
  const headingDeg = sampleAt(source.headingDeg, frame);
  const alt = sampleAt(source.alt, frame);
  const speed = sampleAt(source.speed, frame);
  return {
    headingDeg: headingDeg !== null ? Math.round(headingDeg) : null,
    alt: alt !== null ? Math.round(alt) : null,
    speed: speed !== null ? Math.round(speed * 10) / 10 : null,
  };
}

export function sameLiveHudTelemetry(a: LiveHudTelemetry, b: LiveHudTelemetry): boolean {
  return a.headingDeg === b.headingDeg && a.alt === b.alt && a.speed === b.speed;
}
