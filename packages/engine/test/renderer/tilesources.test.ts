import { describe, expect, it } from 'vitest';

import { TILE_SOURCES, parseAttributionCredits } from '../../src/renderer/tilesources.js';

describe('TILE_SOURCES', () => {
  it.for(['satellite', 'topo'] as const)('%s source is complete and usable', (style) => {
    const src = TILE_SOURCES[style];
    expect(src.cacheKey).toBeTruthy();
    expect(src.url).toContain('{z}');
    expect(src.url).toContain('{x}');
    expect(src.url).toContain('{y}');
    expect(src.subdomains.length).toBeGreaterThan(0);
    expect(src.attribution).toBeTruthy();
    expect(src.bg).toMatch(/^#[0-9a-f]{6}$/);
    expect(src.placeholderBg).toMatch(/^#[0-9a-f]{6}$/);
    expect(src.maxZoom).toBeGreaterThanOrEqual(1);
    if (src.maxNativeZoom !== undefined) {
      expect(src.maxNativeZoom).toBeLessThan(src.maxZoom);
    }
  });
});

describe('parseAttributionCredits', () => {
  it('splits satellite and topo attributions into text and link segments', () => {
    expect(parseAttributionCredits(TILE_SOURCES.satellite.attribution)).toEqual([
      [
        { text: 'Imagery © ' },
        { text: 'Esri', href: 'https://www.esri.com/' },
        { text: ', Vantor, Earthstar Geographics, and the GIS User Community' },
      ],
    ]);
    expect(parseAttributionCredits(TILE_SOURCES.topo.attribution)).toEqual([
      [
        { text: '© ' },
        { text: 'OpenStreetMap', href: 'https://www.openstreetmap.org/copyright' },
        { text: ' contributors, SRTM' },
      ],
      [
        { text: 'Style: © ' },
        { text: 'OpenTopoMap', href: 'https://opentopomap.org' },
        { text: ' (CC-BY-SA)' },
      ],
    ]);
  });
});
