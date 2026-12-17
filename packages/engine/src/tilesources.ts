import { BASEMAPS } from 'drone-path-core/basemaps';

import type { MapStyle } from './config.js';
import type { TileSource } from './renderer/tilesources.js';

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
