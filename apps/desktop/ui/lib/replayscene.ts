import {
  Map,
  MercatorCoordinate,
  setMaxParallelImageRequests,
  setWorkerUrl,
} from 'maplibre-gl';
import type { Tile } from 'maplibre-gl';
import { MAX_MERCATOR_LAT } from 'drone-path-core/geo';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import { flightBuildingBounds } from 'drone-path-desktop/shared/buildingbounds';
import { replayBuildingControls } from './replaybuildings.js';
import type { ReplayBuildingControls } from './replaybuildings.js';
import { replayCameraCueLayer } from './replaycameracue.js';
import { replayLayer } from './replaylayer.js';
import { FOLLOW_ZOOM, OVERVIEW_PITCH, replayCamera } from './replaycamera.js';
import type { ReplayCameraControls } from './replaycamera.js';

const TERRAIN = 'terrain';
const IMAGERY = 'imagery';
const LOAD_TIMEOUT_MS = 20_000;

interface ReplaySceneOptions {
  host: HTMLDivElement;
  data: SceneData;
  altitude: readonly number[];
  cameraViewEnabled?: boolean;
  onReady: (
    camera: ReplayCameraControls,
    buildings: ReplayBuildingControls,
  ) => void;
  onError: (error: unknown) => void;
}

export function createReplayScene({
  host,
  data,
  altitude,
  cameraViewEnabled = false,
  onReady,
  onError,
}: ReplaySceneOptions) {
  const first = data.lat.findIndex((lat, frame) =>
    Number.isFinite(lat) && Number.isFinite(data.lon[frame]),
  );
  if (first < 0 || data.lat.some((lat) => Math.abs(lat) > MAX_MERCATOR_LAT)) {
    throw new Error('flight is outside 3d map coverage');
  }
  const launch: [number, number] = [data.lon[first], data.lat[first]];
  const anchor = MercatorCoordinate.fromLngLat(launch);

  setWorkerUrl(new URL('maplibre-gl/dist/maplibre-gl-worker.mjs', import.meta.url).toString());
  setMaxParallelImageRequests(6);
  const map = new Map({
    container: host,
    style: {
      version: 8,
      sources: {
        [TERRAIN]: {
          type: 'raster-dem',
          tiles: ['https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'],
          tileSize: 512,
          encoding: 'terrarium',
          maxzoom: 12,
        },
        [IMAGERY]: {
          type: 'raster',
          tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg'],
          tileSize: 256,
          maxzoom: 14,
        },
      },
      terrain: { source: TERRAIN, exaggeration: 1 },
      layers: [{ id: IMAGERY, type: 'raster', source: IMAGERY, paint: { 'raster-fade-duration': 0 } }],
    },
    center: launch,
    zoom: FOLLOW_ZOOM,
    pitch: OVERVIEW_PITCH,
    keyboard: false,
    dragPan: false,
    dragRotate: false,
    scrollZoom: false,
    boxZoom: false,
    doubleClickZoom: false,
    touchZoomRotate: false,
    touchPitch: false,
    attributionControl: false,
    maxTileCacheSize: 48,
    refreshExpiredTiles: false,
  });
  const camera = replayCamera(map, data, altitude, first);

  let frame = first;
  let cameraViewOn = cameraViewEnabled;
  let ready = false;
  let failed = false;
  let imageryLoaded = false;
  let launchTerrainLoaded = false;
  let latestError: unknown;
  const timer = window.setTimeout(() => {
    fail(latestError ?? new Error('3d sources timed out'));
  }, LOAD_TIMEOUT_MS);

  function fail(error: unknown) {
    if (failed) return;
    failed = true;
    window.clearTimeout(timer);
    onError(error);
  }

  map.on('sourcedata', (event) => {
    const tile = event.tile as Tile | undefined;
    if (!event.coord || tile?.state !== 'loaded') return;
    if (event.sourceId === IMAGERY) imageryLoaded = true;
    if (event.sourceId === TERRAIN && tile.dem) {
      const { z, x, y } = event.coord.canonical;
      const size = 2 ** z;
      const launchX = Math.min(size - 1, Math.floor(anchor.x * size));
      const launchY = Math.max(0, Math.min(size - 1, Math.floor(anchor.y * size)));
      launchTerrainLoaded ||= launchX === x && launchY === y;
    }
  });
  map.on('error', ({ error }) => {
    // A single unavailable tile can be covered by its parent. Require usable
    // imagery and terrain during startup before deciding to revert to 2D.
    latestError = error;
  });
  map.on('webglcontextlost', () => fail(new Error('3d graphics context lost')));
  map.on('idle', () => {
    if (ready || failed || !imageryLoaded || !launchTerrainLoaded) return;
    const ground = map.queryTerrainElevation(launch);
    if (ground === null || !Number.isFinite(ground)) return;
    try {
      map.addLayer(
        replayCameraCueLayer(data, altitude, anchor, ground, () => frame, () => cameraViewOn),
      );
      map.addLayer(replayLayer(data, altitude, anchor, ground, () => frame));
    } catch (error) {
      fail(error);
      return;
    }
    if (failed) return;
    ready = true;
    window.clearTimeout(timer);
    camera.ready(ground);
    onReady(camera.controls, replayBuildingControls(map, flightBuildingBounds(data.lat, data.lon)));
  });

  const observer = new ResizeObserver(camera.resize);
  observer.observe(host);

  return {
    setFrame(index: number) {
      frame = index;
      camera.setFrame(index);
      if (ready) map.triggerRepaint();
    },
    setCameraViewEnabled(enabled: boolean) {
      if (cameraViewOn === enabled) return;
      cameraViewOn = enabled;
      if (ready) map.triggerRepaint();
    },
    dispose() {
      observer.disconnect();
      window.clearTimeout(timer);
      map.remove();
    },
  };
}
