import { describe, expect, it } from 'vitest';

import { buildSceneData, planPageOpts } from '../src/render-page.js';
import type { RenderPageOpts } from '../src/render-page.js';
import type { Bbox } from 'drone-path-core/geo';

function baseOpts(overrides: Partial<RenderPageOpts> = {}): RenderPageOpts {
  return {
    width: 768,
    height: 768,
    style: 'satellite',
    trailColor: null,
    view: 'follow',
    center: { lat: 46.61, lon: 14.26 },
    zoom: 15,
    attribution: 'Test Attribution',
    lat: [46.61, 46.611, 46.612],
    lon: [14.26, 14.261, 14.262],
    alt: [10, 11, null],
    speed: [null, 2.5, 3.1],
    headingDeg: [0, 90, 180],
    hud: { heading: true, alt: false, speed: false },
    headingFormat: 'arrow',
    hudScale: 1,
    hudPosition: 'top-left',
    decimated: { lat: [46.61, 46.612], lon: [14.26, 14.262], frame: [0, 2] },
    ...overrides,
  };
}

describe('buildSceneData', () => {
  it('roots tile URLs at the consumer serving base', () => {
    expect(buildSceneData(baseOpts(), '/tiles')['tileUrl']).toBe(
      '/tiles/satellite/{z}/{x}/{y}.png',
    );
    expect(buildSceneData(baseOpts(), 'app://bundle/tiles')['tileUrl']).toBe(
      'app://bundle/tiles/satellite/{z}/{x}/{y}.png',
    );
  });

  it('passes the trail color through to the scene', () => {
    expect(buildSceneData(baseOpts(), '/tiles')['trailColor']).toBeNull();
    expect(buildSceneData(baseOpts({ trailColor: '#41f0ff' }), '/tiles')['trailColor']).toBe(
      '#41f0ff',
    );
  });

  it('passes headingFormat through to the scene', () => {
    expect(buildSceneData(baseOpts(), '/tiles')['headingFormat']).toBe('arrow');
    expect(buildSceneData(baseOpts({ headingFormat: 'degrees' }), '/tiles')['headingFormat']).toBe(
      'degrees',
    );
  });

  it('passes hudScale through to the scene', () => {
    expect(buildSceneData(baseOpts(), '/tiles')['hudScale']).toBe(1);
    expect(buildSceneData(baseOpts({ hudScale: 1.5 }), '/tiles')['hudScale']).toBe(1.5);
  });

  it('passes hudPosition through to the scene', () => {
    expect(buildSceneData(baseOpts(), '/tiles')['hudPosition']).toBe('top-left');
    expect(buildSceneData(baseOpts({ hudPosition: 'bottom-right' }), '/tiles')['hudPosition']).toBe(
      'bottom-right',
    );
  });
});

describe('planPageOpts', () => {
  const BBOX: Bbox = {
    minLat: 46.6129,
    maxLat: 46.6132,
    minLon: 14.2622,
    maxLon: 14.2626,
  };

  const FRAMES = {
    lat: [46.613, 46.6131],
    lon: [14.2623, 14.2624],
    alt: [3.3, 3.4],
    speed: [1.2, 1.3],
    headingDeg: [90, 91],
  };

  const CONFIG = {
    style: 'satellite' as const,
    trailColor: null,
    view: 'overview' as const,
    zoom: 0,
    zoomOut: 0,
    hud: { heading: true, alt: true, speed: true },
    headingFormat: 'arrow' as const,
    hudScale: 1,
    hudPosition: 'top-left' as const,
  };

  it('computes the planning triple when none is passed', () => {
    const opts = planPageOpts({
      bbox: BBOX,
      width: 768,
      height: 768,
      config: { ...CONFIG, trailColor: '#e63946', hudScale: 1.35, hudPosition: 'top-center' },
      frames: FRAMES,
    });
    expect(opts.zoom).toBeGreaterThanOrEqual(2);
    expect(opts.hud).toEqual({ heading: true, alt: true, speed: true });
    expect(opts.trailColor).toBe('#e63946');
    expect(opts.hudScale).toBe(1.35);
    expect(opts.hudPosition).toBe('top-center');
  });

  it('uses precomputed planning values instead of recomputing', () => {
    const planned = {
      overview: { centerPx: { x: 1024, y: 2048 }, zoom: 12, tiles: [] },
      hud: { heading: true, alt: false, speed: false },
    };
    const opts = planPageOpts({
      bbox: BBOX,
      width: 768,
      height: 768,
      config: CONFIG,
      frames: FRAMES,
      planned,
    });
    expect(opts.zoom).toBe(12);
    expect(opts.hud).toEqual({ heading: true, alt: false, speed: false });
  });

  it('drops the altitude chip without altitude data', () => {
    const opts = planPageOpts({
      bbox: BBOX,
      width: 768,
      height: 768,
      config: CONFIG,
      frames: { ...FRAMES, alt: [null, null] },
    });
    expect(opts.hud).toEqual({ heading: true, alt: false, speed: true });
  });
});

describe('buildSceneData export channels', () => {
  it('preserves the frame and decimated trail arrays', () => {
    const data = buildSceneData(baseOpts(), '');
    expect(data['tileUrl']).toBe('/satellite/{z}/{x}/{y}.png');
    expect(data['style']).toBe('satellite');
    expect(data['trailLat']).toEqual([46.61, 46.612]);
    expect(data['trailLon']).toEqual([14.26, 14.262]);
    expect(data['trailFrame']).toEqual([0, 2]);
    expect(data['lat']).toEqual([46.61, 46.611, 46.612]);
    expect(data['lon']).toEqual([14.26, 14.261, 14.262]);
  });
});
