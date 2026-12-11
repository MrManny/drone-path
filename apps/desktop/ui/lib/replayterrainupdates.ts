import type { Map } from 'maplibre-gl';

const RESAMPLE_DELAY_MS = 250;
export const ELEVATION_CHANGE_M = 0.25;

export function replayTerrainUpdates(map: Map, update: () => void) {
  let coverage: ReturnType<Map['terrain']['getCoverageIndex']> = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;

  function recordCoverage() {
    coverage = map.terrain?.getCoverageIndex() ?? null;
  }

  function scheduleUpdate() {
    // Drawn DEM tiles can change during Follow playback. Resample outside the draw call.
    if (stopped || timer !== undefined || (map.terrain?.getCoverageIndex() ?? null) === coverage) return;
    timer = setTimeout(() => {
      timer = undefined;
      update();
    }, RESAMPLE_DELAY_MS);
  }

  return {
    recordCoverage,
    start: () => map.on('render', scheduleUpdate),
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      map.off('render', scheduleUpdate);
    },
  };
}
