import type { MapStyle } from '../config.js';

export interface TileSource {
  cacheKey: string;
  url: string;
  subdomains: string[];
  attribution: string;
  bg: string;
  placeholderBg: string;
  tileFilter: string | null;
  maxZoom: number;
  maxNativeZoom?: number;
}

export const TILE_SOURCES: Record<MapStyle, TileSource> = {
  // Esri World Imagery (free for non-commercial use, attribution required).
  satellite: {
    cacheKey: 'esri-imagery',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    subdomains: [''],
    attribution:
      'Imagery &copy; <a href="https://www.esri.com/">Esri</a>, Maxar, Earthstar Geographics, and the GIS User Community',
    bg: '#0b0e14',
    placeholderBg: '#2a2f38',
    tileFilter: 'saturate(1.06) contrast(1.03)',
    maxZoom: 19,
  },
  topo: {
    cacheKey: 'opentopomap',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    subdomains: ['a', 'b', 'c'],
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | Style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
    bg: '#eae5da',
    placeholderBg: '#eae5da',
    tileFilter: null,
    maxZoom: 19,
    maxNativeZoom: 17,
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

/** Leaflet wants HTML and the map style thumbnails plain text; the thumbnail
    credits derive from these attributions so the wording can never drift. */
function plainCredit(html: string): string[] {
  return parseAttributionCredits(html).map((segments) =>
    segments.map((segment) => segment.text).join('').replace('Style: ', 'Style '),
  );
}

export const TILE_CREDITS: string = [
  ...plainCredit(TILE_SOURCES.satellite.attribution),
  ...plainCredit(TILE_SOURCES.topo.attribution),
].join(' · ');
