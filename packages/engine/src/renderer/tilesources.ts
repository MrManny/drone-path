import type { Basemap } from 'drone-path-core/basemaps';

/** Tile provider metadata plus the render-only fields; engine's Node side injects it into scene data
    because renderer modules cannot import drone-path-core at runtime. */
export interface TileSource extends Basemap {
  cacheKey: string;
  bg: string;
  placeholderBg: string;
  tileFilter: string | null;
}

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
