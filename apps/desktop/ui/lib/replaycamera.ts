import type { LngLatBoundsLike, Map, MapLibreEvent } from 'maplibre-gl';
import type { SceneData } from 'drone-path-engine/renderer/scene';

export type ReplayCameraMode = 'overview' | 'follow';
export type ReplayCameraAxis = 'bearing' | 'pitch' | 'zoom';

export const OVERVIEW_FIT = { padding: 24, maxZoom: 15 };
export const OVERVIEW_PITCH = 52;
const FOLLOW_ZOOM = 15;
const DEFAULT_ANGLE = { bearing: 0, pitch: OVERVIEW_PITCH, zoom: 0 };
const STEP = { bearing: 15, pitch: 8, zoom: 0.5 };

export interface ReplayCameraControls {
  select: (mode: ReplayCameraMode) => void;
  adjust: (axis: ReplayCameraAxis, direction: 1 | -1) => void;
  reset: () => void;
}

export function replayCamera(
  map: Map,
  data: SceneData,
  altitude: readonly number[],
  bounds: LngLatBoundsLike,
  first: number,
  startingHeight: () => number,
) {
  const usableFrames = data.lat.flatMap((lat, frame) =>
    Number.isFinite(lat) && Number.isFinite(data.lon[frame]) ? [frame] : [],
  );
  const angles = { overview: { ...DEFAULT_ANGLE }, follow: { ...DEFAULT_ANGLE } };
  let mode: ReplayCameraMode = 'overview';
  let frame = first;
  let ground: number | undefined;
  let overviewZoom = FOLLOW_ZOOM;
  let gesture = false;

  function overviewFit(bearing: number) {
    const fit = map.cameraForBounds(bounds, { ...OVERVIEW_FIT, bearing });
    if (!fit || fit.zoom === undefined) return;
    // The planar fit needs room for the pitched foreground and elevated trail.
    return { ...fit, zoom: fit.zoom - 0.65 };
  }

  function aim(framing: boolean) {
    const settings = angles[mode];
    if (mode === 'overview') {
      const fit = overviewFit(settings.bearing);
      if (!fit) return;
      overviewZoom = fit.zoom;
      map.jumpTo({ ...fit, ...settings, zoom: overviewZoom + settings.zoom });
      return;
    }
    if (ground === undefined) return;
    let left = 0;
    let right = usableFrames.length;
    while (left < right) {
      const mid = (left + right) >>> 1;
      if (usableFrames[mid] <= frame) left = mid + 1;
      else right = mid;
    }
    const target = usableFrames[Math.max(0, left - 1)];
    const lon = data.lon[target];
    const wrappedLon = lon + 360 * Math.round((data.lon[first] - lon) / 360);
    map.jumpTo({
      center: [wrappedLon, data.lat[target]],
      elevation: ground + startingHeight() + (altitude[target] ?? 0) + 0.5,
      ...(framing ? { ...settings, zoom: FOLLOW_ZOOM + settings.zoom } : {}),
    });
  }

  map.on('movestart', (event: MapLibreEvent & { originalEvent?: Event }) => {
    if (event.originalEvent) gesture = true;
  });
  map.on('moveend', () => {
    if (!gesture) return;
    gesture = false;
    const bearing = map.getBearing();
    if (mode === 'overview') overviewZoom = overviewFit(bearing)?.zoom ?? overviewZoom;
    angles[mode] = {
      bearing,
      pitch: map.getPitch(),
      zoom: map.getZoom() - (mode === 'overview' ? overviewZoom : FOLLOW_ZOOM),
    };
    if (mode === 'follow') aim(false);
  });

  const controls: ReplayCameraControls = {
    select(next) {
      mode = next;
      gesture = false;
      map.setCenterClampedToGround(mode === 'overview');
      aim(true);
    },
    adjust(axis, direction) {
      const settings = angles[mode];
      const value = settings[axis] + STEP[axis] * direction;
      settings[axis] = axis === 'pitch' ? Math.max(0, Math.min(map.getMaxPitch(), value)) : value;
      if (axis === 'zoom') {
        const baseline = mode === 'overview' ? overviewZoom : FOLLOW_ZOOM;
        settings.zoom = Math.max(map.getMinZoom() - baseline, Math.min(map.getMaxZoom() - baseline, value));
      }
      aim(true);
    },
    reset() {
      angles[mode] = { ...DEFAULT_ANGLE };
      aim(true);
    },
  };

  return {
    controls,
    ready(elevation: number) {
      ground = elevation;
      map.dragRotate.enable({ around: 'center', movement: 'linear' });
      map.scrollZoom.enable({ around: 'center' });
      map.touchZoomRotate.enable({ around: 'center' });
      map.touchPitch.enable();
    },
    heightChanged() {
      if (mode === 'follow' && !gesture) aim(false);
    },
    resize() {
      map.resize();
      if (!gesture) aim(true);
    },
    setFrame(index: number) {
      if (frame === index) return;
      frame = index;
      if (mode === 'follow' && !gesture) aim(false);
    },
  };
}
