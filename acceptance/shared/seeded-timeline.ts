// Archive and desktop scenarios group seeded clips into flights by camera time, so every fixture
// shares one base time, spacing and frame rate.
export const SEEDED_BASE_TIME_MS = Date.parse('2026-06-15T10:00:00Z');
export const SEEDED_CLIP_SPACING_MS = 60_000;
export const SEEDED_FPS = 30;

export function seededClipTimeMs(index: number): number {
  return SEEDED_BASE_TIME_MS + index * SEEDED_CLIP_SPACING_MS;
}
