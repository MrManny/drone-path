import type { Map, MapLibreEvent } from 'maplibre-gl';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import { unwrapLongitude } from 'drone-path-core/geo';

export type ReplayCameraAxis = 'bearing' | 'pitch' | 'zoom';

export const OVERVIEW_PITCH = 52;
export const FOLLOW_ZOOM = 15;
const STEP = { bearing: 15, pitch: 8, zoom: 0.5 };

export interface ReplayCameraControls {
  adjust: (axis: ReplayCameraAxis, direction: 1 | -1) => void;
}

export function replayCamera(
  map: Map,
  data: SceneData,
  altitude: readonly number[],
  first: number,
) {
  const usableFrames = data.lat.flatMap((lat, frame) =>
    Number.isFinite(lat) && Number.isFinite(data.lon[frame]) ? [frame] : [],
  );
  const angle = { bearing: 0, pitch: OVERVIEW_PITCH, zoom: 0 };
  let frame = first;
  let ground: number | undefined;
  let gesture = false;

  function aim(framing: boolean) {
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
    const wrappedLon = unwrapLongitude(lon, data.lon[first]);
    map.jumpTo({
      center: [wrappedLon, data.lat[target]],
      elevation: ground + (altitude[target] ?? 0) + 0.5,
      ...(framing ? { ...angle, zoom: FOLLOW_ZOOM + angle.zoom } : {}),
    });
  }

  map.on('movestart', (event: MapLibreEvent & { originalEvent?: Event }) => {
    if (event.originalEvent) gesture = true;
  });
  map.on('moveend', () => {
    if (!gesture) return;
    gesture = false;
    angle.bearing = map.getBearing();
    angle.pitch = map.getPitch();
    angle.zoom = map.getZoom() - FOLLOW_ZOOM;
    aim(false);
  });

  const controls: ReplayCameraControls = {
    adjust(axis, direction) {
      const value = angle[axis] + STEP[axis] * direction;
      angle[axis] = axis === 'pitch' ? Math.max(0, Math.min(map.getMaxPitch(), value)) : value;
      if (axis === 'zoom') {
        angle.zoom = Math.max(map.getMinZoom() - FOLLOW_ZOOM, Math.min(map.getMaxZoom() - FOLLOW_ZOOM, value));
      }
      aim(true);
    },
  };

  return {
    controls,
    ready(elevation: number) {
      ground = elevation;
      map.setCenterClampedToGround(false);
      map.dragRotate.enable({ around: 'center', movement: 'linear' });
      map.scrollZoom.enable({ around: 'center' });
      map.touchZoomRotate.enable({ around: 'center' });
      map.touchPitch.enable();
      aim(true);
    },
    resize() {
      map.resize();
      if (!gesture) aim(true);
    },
    setFrame(index: number) {
      if (frame === index) return;
      frame = index;
      if (!gesture) aim(false);
    },
  };
}
