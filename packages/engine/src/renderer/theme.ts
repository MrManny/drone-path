import type { MapStyle } from '../config.js';

export type ChipTone = 'dark' | 'light';

export interface Theme {
  core: string;
  trailCore: string;
  glow: string;
  casing: string;
  ghost: string;
  ghostOpacity: number;
  ghostCasing: string | null;
  discBg: string;
  vignette: number;
  chipTone: ChipTone;
  chipBg: string;
  chipFg: string;
  chipUnit: string;
  chipBorder: string;
}

export const TRAIL_COLOR = '#e87f54';

interface Rgb {
  r: number;
  g: number;
  b: number;
  a: number;
}

function parseHexColor(hex: string): Rgb {
  const m = /^#([0-9a-f]{6}|[0-9a-f]{8})$/i.exec(hex);
  if (!m) throw new Error(`invalid trail color: ${hex}`);
  const [r, g, b, a] = [0, 2, 4, 6].map((i) =>
    i < m[1].length ? Number.parseInt(m[1].slice(i, i + 2), 16) : 255,
  );
  return { r, g, b, a: a / 255 };
}

function rgba(c: Rgb, alpha: number): string {
  return `rgba(${c.r},${c.g},${c.b},${Math.round(alpha * 10000) / 10000})`;
}

function luminance(c: Rgb): number {
  const linear = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(c.r) + 0.7152 * linear(c.g) + 0.0722 * linear(c.b);
}

function contrastRatio(a: Rgb, b: Rgb): number {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function mix(base: Rgb, tint: Rgb, amount: number): Rgb {
  const k = (x: number, y: number): number => Math.round(x + (y - x) * amount);
  return { r: k(base.r, tint.r), g: k(base.g, tint.g), b: k(base.b, tint.b), a: 1 };
}

const DARK_CHIP_SURFACE: Rgb = { r: 14, g: 19, b: 28, a: 1 };
const LIGHT_CHIP_SURFACE: Rgb = { r: 248, g: 250, b: 252, a: 1 };

const DARK_CHIP_PALETTE = {
  chipTone: 'dark' as const,
  chipBg: 'rgba(14,19,28,0.9)',
  chipFg: '#ffffff',
  chipUnit: 'rgba(255,255,255,0.72)',
  chipBorder: 'rgba(255,255,255,0.20)',
};

const LIGHT_CHIP_PALETTE = {
  chipTone: 'light' as const,
  chipBg: 'rgba(248,250,252,0.92)',
  chipFg: '#0e131c',
  chipUnit: 'rgba(14,19,28,0.72)',
  chipBorder: 'rgba(14,19,28,0.18)',
};

function deriveChipPalette(core: Rgb) {
  return contrastRatio(core, LIGHT_CHIP_SURFACE) > contrastRatio(core, DARK_CHIP_SURFACE)
    ? LIGHT_CHIP_PALETTE
    : DARK_CHIP_PALETTE;
}

const CASING_ANCHORS: Record<
  MapStyle,
  { anchor: Rgb; opposite: Rgb; alpha: number }
> = {
  satellite: {
    anchor: { r: 10, g: 14, b: 20, a: 1 },
    opposite: { r: 255, g: 255, b: 255, a: 1 },
    alpha: 0.9,
  },
  topo: {
    anchor: { r: 255, g: 255, b: 255, a: 1 },
    opposite: { r: 10, g: 14, b: 20, a: 1 },
    alpha: 1,
  },
};

const CONTRAST_FLIP = 0.18;
const CORE_TINT = 0.2;

function deriveCasing(style: MapStyle, core: Rgb): string {
  const { anchor, opposite, alpha } = CASING_ANCHORS[style];
  const base =
    Math.abs(luminance(core) - luminance(anchor)) < CONTRAST_FLIP ? opposite : anchor;
  return rgba(mix(base, core, CORE_TINT), alpha);
}

const GLOW_ALPHA: Record<MapStyle, number> = { satellite: 0.32, topo: 0.26 };

function trailGlow(alpha: number): string {
  return rgba(parseHexColor(TRAIL_COLOR), alpha);
}

const THEMES: Record<MapStyle, Theme> = {
  satellite: {
    core: TRAIL_COLOR,
    trailCore: TRAIL_COLOR,
    glow: trailGlow(GLOW_ALPHA.satellite),
    casing: 'rgba(10,14,20,0.9)',
    ghost: '#ffffff',
    ghostOpacity: 0.85,
    ghostCasing: 'rgba(8,12,18,0.55)',
    discBg: 'rgba(10,14,20,0.82)',
    vignette: 0.16,
    ...DARK_CHIP_PALETTE,
  },
  topo: {
    core: TRAIL_COLOR,
    trailCore: TRAIL_COLOR,
    glow: trailGlow(GLOW_ALPHA.topo),
    casing: '#ffffff',
    ghost: '#6b6252',
    ghostOpacity: 0.7,
    ghostCasing: 'rgba(255,255,255,0.8)',
    discBg: 'rgba(26,22,18,0.85)',
    vignette: 0.06,
    ...DARK_CHIP_PALETTE,
  },
};

export function themeFor(style: MapStyle, trailColor: string | null = null): Theme {
  const base = THEMES[style];
  if (trailColor === null) return base;
  const core = parseHexColor(trailColor);
  return {
    ...base,
    core: rgba(core, 1),
    trailCore: trailColor,
    glow: rgba(core, GLOW_ALPHA[style] * core.a),
    casing: deriveCasing(style, core),
    ...deriveChipPalette(core),
  };
}
