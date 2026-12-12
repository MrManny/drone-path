import type * as Leaflet from 'leaflet';

import type { ArchiveMapClipItem } from './archivecluster.js';
import type { ArchiveMapColors } from './archivemapcolors.js';

const MIN_VISIBLE_TRACK_PX = 12;

/** Highlights a hovered flight's visible track, or a dot at its first visible fix when the track is too small to tell apart. */
export function drawFlightHover(
  L: typeof Leaflet,
  map: Leaflet.Map,
  group: Leaflet.LayerGroup,
  renderer: Leaflet.Canvas,
  items: readonly ArchiveMapClipItem[],
  colors: ArchiveMapColors,
) {
  group.clearLayers();
  const segments = items.flatMap(({ track }) => track)
    .filter((segment) => segment.length > 0)
    .map((segment) => segment.map(({ lat, lon }): Leaflet.LatLngTuple => [lat, lon]));
  if (segments.length === 0) return;

  const viewport = L.bounds([0, 0], map.getSize());
  const visibleSegments: Leaflet.LatLngTuple[][] = [];
  let firstVisibleFix: Leaflet.LatLngTuple | undefined;
  let distinguishable = false;
  for (const segment of segments) {
    const points = segment.map((point) => map.latLngToContainerPoint(point));
    if (!firstVisibleFix) {
      const firstVisibleIndex = points.findIndex((point) => viewport.contains(point));
      if (firstVisibleIndex >= 0) firstVisibleFix = segment[firstVisibleIndex];
    }
    const visiblePoints: Leaflet.Point[] = [];
    for (let index = 1; index < points.length; index += 1) {
      const edge = L.LineUtil.clipSegment(points[index - 1], points[index], viewport);
      if (edge) visiblePoints.push(...edge);
    }
    if (visiblePoints.length === 0) continue;
    visibleSegments.push(segment);
    const span = L.bounds(visiblePoints).getSize();
    distinguishable ||= Math.hypot(span.x, span.y) >= MIN_VISIBLE_TRACK_PX;
  }

  const options = { renderer, interactive: false };
  if (!distinguishable && firstVisibleFix) {
    L.circleMarker(firstVisibleFix, {
      ...options, radius: 6, color: colors.outline, weight: 2,
      fillColor: colors.hover, fillOpacity: 1,
    }).addTo(group);
  } else if (visibleSegments.length > 0) {
    L.polyline(visibleSegments, {
      ...options, color: colors.outline, weight: 7, smoothFactor: 0,
    }).addTo(group);
    L.polyline(visibleSegments, {
      ...options, color: colors.hover, weight: 4, smoothFactor: 0,
    }).addTo(group);
  }
}
