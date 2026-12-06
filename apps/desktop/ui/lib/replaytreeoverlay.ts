import { LngLat, MercatorCoordinate } from 'maplibre-gl';
import type { Map } from 'maplibre-gl';
import type { ReplayTreeInstance } from 'drone-path-desktop/shared/ipc';
import { archetypeIndex, TREE_ARCHETYPE_COUNT } from './replaytreegeometry.js';
import { REPLAY_TREES, replayTreeLayer, TREE_INSTANCE_FLOATS } from './replaytreelayer.js';

const RESAMPLE_DELAY_MS = 250;
const ELEVATION_CHANGE_M = 0.25;

interface AnchoredTree {
  location: LngLat;
  archetype: number;
  x: number;
  y: number;
  scale: number;
  crownScale: number;
  heightScale: number;
  yaw: number;
  tint: number;
  ground?: number;
}

function prepareTrees(trees: readonly ReplayTreeInstance[], anchor: MercatorCoordinate): AnchoredTree[] {
  return trees.map((tree) => {
    const location = new LngLat(tree.lon, tree.lat);
    const coord = MercatorCoordinate.fromLngLat(location);
    const x = coord.x + Math.round(anchor.x - coord.x) - anchor.x;
    const y = coord.y - anchor.y;
    const scale = coord.meterInMercatorCoordinateUnits();
    return {
      location,
      archetype: archetypeIndex(tree.species, tree.variant),
      x,
      y,
      scale,
      crownScale: tree.crown * scale,
      heightScale: tree.height * scale,
      yaw: tree.yaw,
      tint: tree.tint,
    };
  });
}

function packBuckets(items: readonly AnchoredTree[]): Float32Array<ArrayBuffer>[] {
  const counts = new Array<number>(TREE_ARCHETYPE_COUNT).fill(0);
  for (const item of items) {
    if (item.ground !== undefined) counts[item.archetype]++;
  }
  const buckets = counts.map((count) => new Float32Array(count * TREE_INSTANCE_FLOATS));
  const offsets = new Array<number>(TREE_ARCHETYPE_COUNT).fill(0);
  for (const item of items) {
    if (item.ground === undefined) continue;
    const slot = item.archetype;
    const offset = offsets[slot];
    buckets[slot].set([
      item.x,
      item.y,
      item.ground * item.scale,
      item.crownScale,
      item.heightScale,
      item.yaw,
      item.tint,
    ], offset);
    offsets[slot] = offset + TREE_INSTANCE_FLOATS;
  }
  return buckets;
}

export function showReplayTrees(map: Map, trees: readonly ReplayTreeInstance[]): () => void {
  if (!trees.length) return () => {};
  const anchor = MercatorCoordinate.fromLngLat(map.getCenter());
  const items = prepareTrees(trees, anchor);
  const renderer = replayTreeLayer(anchor);
  let coverage: ReturnType<Map['terrain']['getCoverageIndex']> = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  function clear() {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    map.off('render', scheduleUpdate);
    map.off('remove', clear);
    if (map.getLayer(REPLAY_TREES)) map.removeLayer(REPLAY_TREES);
  }

  function update() {
    if (closed || !map.terrain) return;
    let changed = false;
    try {
      coverage = map.terrain.getCoverageIndex() ?? null;
      for (const item of items) {
        const elevation = map.terrain.getDrawnElevationForLngLat(item.location);
        if (elevation !== undefined && Number.isFinite(elevation)) {
          if (item.ground === undefined || Math.abs(item.ground - elevation) >= ELEVATION_CHANGE_M) {
            item.ground = elevation;
            changed = true;
          }
        } else if (item.ground !== undefined) {
          item.ground = undefined;
          changed = true;
        }
      }
      if (!changed) return;
      if (!renderer.upload(packBuckets(items))) {
        clear();
        return;
      }
      map.triggerRepaint();
    } catch {
      clear();
    }
  }

  function scheduleUpdate() {
    if (closed || timer !== undefined || (map.terrain?.getCoverageIndex() ?? null) === coverage) return;
    timer = setTimeout(() => {
      timer = undefined;
      update();
    }, RESAMPLE_DELAY_MS);
  }

  try {
    map.addLayer(renderer.layer, 'replay-flight');
    map.on('render', scheduleUpdate);
    map.on('remove', clear);
    update();
  } catch {
    clear();
  }
  return clear;
}
