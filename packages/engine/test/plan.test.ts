import { describe, expect, it } from 'vitest';

import { computeOverview, planView, zoomLimits } from '../src/plan.js';
import { project } from 'drone-path-core/geo';
import type { Bbox } from 'drone-path-core/geo';
import { TILE_SOURCES } from '../src/tilesources.js';

const BBOX: Bbox = {
  minLat: 46.6129,
  maxLat: 46.6132,
  minLon: 14.2622,
  maxLon: 14.2626,
};

describe('computeOverview', () => {
  it('auto-fits a small track inside the frame', () => {
    const r = computeOverview({ bbox: BBOX, width: 768, height: 768 });
    expect(r.zoom).toBeGreaterThanOrEqual(2);
    expect(r.zoom).toBeLessThanOrEqual(19);
    expect(r.tiles.length).toBeGreaterThan(0);
    expect(Number.isFinite(r.centerPx.x)).toBe(true);
    expect(Number.isFinite(r.centerPx.y)).toBe(true);
  });

  it('clamps hover-scale spans at zoom 16 for a useful close-up', () => {
    const hover: Bbox = {
      minLat: 46.6130705,
      maxLat: 46.61307051,
      minLon: 14.2623885,
      maxLon: 14.26238851,
    };
    const r = computeOverview({ bbox: hover, width: 768, height: 768 });
    expect(r.zoom).toBe(16);
    expect(r.tiles.length).toBeGreaterThan(0);
  });

  it('honors a fixed zoom override', () => {
    const r = computeOverview({
      bbox: BBOX,
      width: 768,
      height: 768,
      zoomOverride: 15,
    });
    expect(r.zoom).toBe(15);
  });

  it('pulls the camera back with zoomOut', () => {
    const base = computeOverview({ bbox: BBOX, width: 768, height: 768 });
    const out = computeOverview({
      bbox: BBOX,
      width: 768,
      height: 768,
      zoomOut: 2,
    });
    expect(out.zoom).toBeLessThanOrEqual(base.zoom);
  });

  it('fetches topo tiles at the native zoom level when zoomed in', () => {
    const r = computeOverview({
      bbox: BBOX,
      width: 768,
      height: 768,
      zoomOverride: 18,
      maxNativeZoom: 17,
    });
    expect(r.zoom).toBe(18);
    expect(r.tiles.every((t) => t.z === 17)).toBe(true);
  });

  it('trims overview tiles to half-viewport plus one-tile buffer and covers every viewport corner', () => {
    const r = computeOverview({ bbox: BBOX, width: 768, height: 768, zoomOverride: 17 });
    // Before #958 this fetched 9x9 = 81 tiles; trimmed half-viewport + 1-tile pad is <= 36.
    expect(r.tiles.length).toBeLessThanOrEqual(36);
    const set = new Set(r.tiles.map((t) => `${t.x},${t.y}`));
    for (const dx of [-384, 0, 384]) {
      for (const dy of [-384, 0, 384]) {
        const tx = Math.floor((r.centerPx.x + dx) / 256);
        const ty = Math.floor((r.centerPx.y + dy) / 256);
        expect(set.has(`${tx},${ty}`)).toBe(true);
      }
    }
  });

  it('selects corridor-only tiles along a diagonal follow track and drops empty corners', () => {
    const lat = Array.from({ length: 100 }, (_, i) => 46.75 + (i / 99) * 0.01);
    const lon = Array.from({ length: 100 }, (_, i) => 14.45 + (i / 99) * 0.015);
    const diagBbox: Bbox = {
      minLat: lat[0],
      maxLat: lat[lat.length - 1],
      minLon: lon[0],
      maxLon: lon[lon.length - 1],
    };
    const bboxPlan = computeOverview({
      bbox: diagBbox,
      width: 768,
      height: 768,
      follow: true,
      zoomOverride: 17,
    });
    const corridorPlan = computeOverview({
      bbox: diagBbox,
      width: 768,
      height: 768,
      follow: true,
      zoomOverride: 17,
      track: { lat, lon },
    });
    expect(corridorPlan.tiles.length).toBeLessThan(bboxPlan.tiles.length);
    // Every track point's visible viewport corners must be covered.
    const set = new Set(corridorPlan.tiles.map((t) => `${t.x},${t.y}`));
    for (const i of [0, 25, 50, 75, 99]) {
      const p = project(lon[i], lat[i], 17);
      for (const dx of [-384, 384]) {
        for (const dy of [-384, 384]) {
          const tx = Math.floor((p.x + dx) / 256);
          const ty = Math.floor((p.y + dy) / 256);
          expect(set.has(`${tx},${ty}`)).toBe(true);
        }
      }
    }
  });
});

describe('zoomLimits (#270)', () => {
  it.for(['satellite', 'topo'] as const)(
    '%s zooms between the floor and the tile maximum',
    (style) => {
      const limits = zoomLimits(style);
      expect(limits.min).toBe(2);
      expect(limits.max).toBe(TILE_SOURCES[style].maxZoom);
    },
  );

  it('is the clamp planView applies to a fixed zoom', () => {
    const { min, max } = zoomLimits('satellite');
    const over = planView(BBOX, 768, 768, {
      style: 'satellite',
      view: 'overview',
      zoom: max + 6,
      zoomOut: 0,
    });
    const under = planView(BBOX, 768, 768, {
      style: 'satellite',
      view: 'overview',
      zoom: 1,
      zoomOut: 0,
    });
    expect(over.zoom).toBe(max);
    expect(under.zoom).toBe(min);
  });

  it('renders a pinned zoom at the same level at any output size (#270)', () => {
    const config = { style: 'satellite', view: 'overview', zoom: 14, zoomOut: 0 } as const;
    const preview = planView(BBOX, 768, 768, config);
    const output = planView(BBOX, 1920, 1080, config);
    expect(preview.zoom).toBe(14);
    expect(output.zoom).toBe(preview.zoom);
  });
});
