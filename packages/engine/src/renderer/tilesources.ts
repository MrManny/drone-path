import type { MapStyle } from '../config.js';
import type { Basemap } from 'drone-path-core/basemaps';
import { BASEMAPS } from './basemaps.js';

export interface TileSource extends Basemap {
  cacheKey: string;
  bg: string;
  placeholderBg: string;
  tileFilter: string | null;
}

export const TILE_SOURCES: Record<MapStyle, TileSource> = {
  satellite: {
    ...BASEMAPS.satellite,
    cacheKey: 'esri-imagery',
    bg: '#0b0e14',
    placeholderBg: '#2a2f38',
    tileFilter: 'saturate(1.06) contrast(1.03)',
  },
  topo: {
    ...BASEMAPS.topo,
    cacheKey: 'opentopomap',
    bg: '#eae5da',
    placeholderBg: '#eae5da',
    tileFilter: null,
  },
};

export interface AttributionSegment {
  text: string;
  href?: string;
}

/** Splits an attribution HTML string (`<a>` tags and `&copy;`) into typed
    segments per `|`-separated source so UI callers can render links directly. */
export function parseAttributionCredits(html: string): AttributionSegment[][] {
  return html.split(' | ').map((part) => {
    const normalized = part.replaceAll('&copy;', '©');
    const segments: AttributionSegment[] = [];
    const anchor = /<a\s+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
    let last = 0;
    for (const match of normalized.matchAll(anchor)) {
      const index = match.index ?? 0;
      if (index > last) segments.push({ text: normalized.slice(last, index) });
      segments.push({ text: match[2], href: match[1] });
      last = index + match[0].length;
    }
    if (last < normalized.length) segments.push({ text: normalized.slice(last) });
    return segments;
  });
}
