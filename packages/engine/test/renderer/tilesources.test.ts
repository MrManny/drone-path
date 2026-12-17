import { describe, expect, it } from 'vitest';

import { parseAttributionCredits } from '../../src/renderer/tilesources.js';
import { TILE_SOURCES } from '../../src/tilesources.js';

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
