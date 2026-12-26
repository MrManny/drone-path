import { describe, expect, it } from 'vitest';

import { buildPageHtml, buildSceneData, planPageOpts } from '../src/render-page.js';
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
    decimated: { lat: [46.61, 46.612], lon: [14.26, 14.262], frame: [0, 2] },
    ...overrides,
  };
}

function dataOf(html: string): Record<string, unknown> {
  const m = /window\.__DATA = (\{.*\});/.exec(html);
  expect(m, 'page embeds __DATA').toBeTruthy();
  return JSON.parse((m as RegExpExecArray)[1]) as Record<string, unknown>;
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
  };

  it('computes the planning triple when none is passed', () => {
    const opts = planPageOpts({
      bbox: BBOX,
      width: 768,
      height: 768,
      config: { ...CONFIG, trailColor: '#e63946' },
      frames: FRAMES,
    });
    expect(opts.zoom).toBeGreaterThanOrEqual(2);
    expect(opts.hud).toEqual({ heading: true, alt: true, speed: true });
    expect(opts.trailColor).toBe('#e63946');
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

describe('buildPageHtml (headless)', () => {
  it('mounts the Canvas2D export compositor with no Leaflet or app chrome', () => {
    const html = buildPageHtml(baseOpts());
    expect(html).toContain('<canvas id="export-canvas"></canvas>');
    expect(html).not.toContain('/leaflet/leaflet.js');
    expect(html).toContain('<title>flight map</title>');
    expect(html).not.toContain('<video');
    expect(html).not.toContain('id="controls"');
    expect(html).not.toContain('/api/pick');
    expect(html).not.toContain('requestVideoFrameCallback');
  });

  it('imports the Canvas2D export compositor and bridges the capture globals', () => {
    const html = buildPageHtml(baseOpts());
    expect(html).toContain("import { bootExportCompositor } from '/renderer/export-compositor.js'");
    expect(html).toContain("bootExportCompositor(document.getElementById('export-canvas'), D)");
    expect(html).toContain('window.__captureFrame = function (i, format, token)');
    expect(html).toContain('compositor.ready.then(function () { window.__READY = true; })');
  });

  it('passes the scene data and the decimated trail arrays through to the page', () => {
    const data = dataOf(buildPageHtml(baseOpts()));
    expect(data['tileUrl']).toBe('/tiles/satellite/{z}/{x}/{y}.png');
    expect(data['style']).toBe('satellite');
    expect(data['trailLat']).toEqual([46.61, 46.612]);
    expect(data['trailLon']).toEqual([14.26, 14.262]);
    expect(data['trailFrame']).toEqual([0, 2]);
    expect(data['lat']).toEqual([46.61, 46.611, 46.612]);
    expect(data['lon']).toEqual([14.26, 14.261, 14.262]);
  });

  it('escapes "</" in the inlined JSON', () => {
    const html = buildPageHtml(baseOpts({ attribution: 'x</script>y' }));
    expect(html).toContain('x\\u003c/script>y');
  });
});
