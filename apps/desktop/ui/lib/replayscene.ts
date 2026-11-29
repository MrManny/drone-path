import {
  Map,
  MercatorCoordinate,
  setMaxParallelImageRequests,
  setWorkerUrl,
} from 'maplibre-gl';
import type { Tile } from 'maplibre-gl';
import type { SceneData } from 'drone-path-engine/renderer/scene';
import { replayLayer } from './replaylayer.js';

const TERRAIN = 'terrain';
const IMAGERY = 'imagery';
const MERCATOR_LIMIT = 85.0511287;
const LOAD_TIMEOUT_MS = 20_000;
const OVERVIEW_PITCH = 52;
const OVERVIEW_FIT = { padding: 24, maxZoom: 15 };

interface ReplaySceneOptions {
  host: HTMLDivElement;
  data: SceneData;
  altitude: readonly number[];
  onReady: () => void;
  onError: (error: unknown) => void;
}

export function createReplayScene({ host, data, altitude, onReady, onError }: ReplaySceneOptions) {
  const first = data.lat.findIndex((lat, frame) =>
    Number.isFinite(lat) && Number.isFinite(data.lon[frame]),
  );
  if (first < 0 || data.lat.some((lat) => Math.abs(lat) > MERCATOR_LIMIT)) {
    throw new Error('flight is outside 3d map coverage');
  }
  const launch: [number, number] = [data.lon[first], data.lat[first]];
  const anchor = MercatorCoordinate.fromLngLat(launch);
  const bounds: [[number, number], [number, number]] = [[launch[0], launch[1]], [launch[0], launch[1]]];
  for (let frame = first + 1; frame < data.lat.length; frame++) {
    const lat = data.lat[frame];
    const lon = data.lon[frame];
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const x = lon + 360 * Math.round((launch[0] - lon) / 360);
    bounds[0][0] = Math.min(bounds[0][0], x);
    bounds[0][1] = Math.min(bounds[0][1], lat);
    bounds[1][0] = Math.max(bounds[1][0], x);
    bounds[1][1] = Math.max(bounds[1][1], lat);
  }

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
    bounds,
    fitBoundsOptions: OVERVIEW_FIT,
    pitch: OVERVIEW_PITCH,
    interactive: false,
    attributionControl: false,
    renderWorldCopies: false,
    maxTileCacheSize: 48,
    refreshExpiredTiles: false,
  });

  let frame = first;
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
      const launchY = Math.min(size - 1, Math.floor(anchor.y * size));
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
      map.addLayer(replayLayer(data, altitude, anchor, ground, () => frame));
    } catch (error) {
      fail(error);
      return;
    }
    if (failed) return;
    ready = true;
    window.clearTimeout(timer);
    onReady();
  });

  const observer = new ResizeObserver(() => {
    map.resize();
    const camera = map.cameraForBounds(bounds, OVERVIEW_FIT);
    if (!camera || camera.zoom === undefined) return;
    // The bounds fit is planar. Leave room for the pitched foreground and
    // for flight geometry above the terrain surface.
    map.jumpTo({ ...camera, zoom: camera.zoom - 0.65, pitch: OVERVIEW_PITCH });
  });
  observer.observe(host);

  return {
    setFrame(index: number) {
      frame = index;
      if (ready) map.triggerRepaint();
    },
    dispose() {
      observer.disconnect();
      window.clearTimeout(timer);
      map.remove();
    },
  };
}
