import type * as Leaflet from 'leaflet';

import type { MapStyle } from 'drone-path-engine/config';
import { TILE_BASE } from '../../shared/appurls.js';
import type { ArchiveMapClipItem } from './archivecluster.js';
import type { ArchiveMapColors } from './archivemapcolors.js';

export function tileUrlFor(style: MapStyle): string {
  return `${TILE_BASE}/${style}/{z}/{x}/{y}.png`;
}

export function tileOptionsFor(style: MapStyle): Leaflet.TileLayerOptions {
  return style === 'topo' ? { maxZoom: 19, maxNativeZoom: 17 } : { maxZoom: 19 };
}

export function pathStyleFor(
  item: ArchiveMapClipItem,
  selectedClipPath: string | null,
  hoveredClipPath: string | null,
  colors: ArchiveMapColors,
): Leaflet.PathOptions {
  const isSelected = item.clip.path === selectedClipPath;
  const isHovered = item.clip.path === hoveredClipPath;
  const offline = item.clip.availability === 'offline';

  if (isSelected) {
    return {
      color: colors.selected,
      weight: 4,
      opacity: offline ? 0.75 : 1,
      dashArray: offline ? '6 4' : undefined,
    };
  }
  if (isHovered) {
    return {
      color: colors.hover,
      weight: 3.5,
      opacity: offline ? 0.75 : 0.95,
      dashArray: offline ? '6 4' : undefined,
    };
  }
  return {
    color: offline ? colors.offlineTrack : colors.track,
    weight: 2.5,
    opacity: offline ? 0.5 : 0.88,
    dashArray: offline ? '6 4' : undefined,
  };
}

/** Fills a single-fix clip marker in its track's stroke color and opacity. */
export function pointStyleFor(style: Leaflet.PathOptions): Leaflet.PathOptions {
  return { ...style, fillColor: style.color, fillOpacity: style.opacity };
}
