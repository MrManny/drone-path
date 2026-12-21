export interface ArchiveMapColors {
  selected: string;
  hover: string;
  outline: string;
  marker: string;
  track: string;
  offlineTrack: string;
  info: string;
  danger: string;
}

// Leaflet's canvas renderer cannot resolve var(--token), so the map snapshots
// the globals.css tokens once instead of mirroring them as hex literals.
const COLOR_TOKENS: Readonly<Record<keyof ArchiveMapColors, string>> = {
  selected: '--accent',
  hover: '--accent-hover',
  outline: '--page',
  marker: '--text',
  track: '--text-2',
  offlineTrack: '--text-3',
  info: '--info',
  danger: '--danger',
};

export function readArchiveMapColors(
  style: Pick<CSSStyleDeclaration, 'getPropertyValue'>,
): ArchiveMapColors {
  const entries = Object.entries(COLOR_TOKENS).map(([role, token]) => [
    role,
    style.getPropertyValue(token).trim(),
  ]);
  return Object.fromEntries(entries) as ArchiveMapColors;
}
