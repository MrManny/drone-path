// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LatLngExpression } from 'leaflet';

import { createScene } from '../../src/renderer/scene.js';
import type { LeafletApi, SceneData } from '../../src/renderer/scene.js';
import { themeFor } from '../../src/renderer/theme.js';
import { TILE_SOURCES } from '../../src/tilesources.js';

interface PolylineRecord {
  points: Array<[number, number]>;
  sets: Array<Array<[number, number]>>;
  color: string;
  interactive?: boolean;
}

interface PolygonRecord {
  points: Array<[number, number]>;
  sets: Array<Array<[number, number]>>;
  color: string;
  interactive?: boolean;
}

interface MarkerRecord {
  kind: 'marker' | 'circle';
  latlngs: LatLngExpression[];
}

function latOf(ll: LatLngExpression): number {
  return Array.isArray(ll) ? ll[0] : ll.lat;
}

function lngOf(ll: LatLngExpression): number {
  return Array.isArray(ll) ? ll[1] : ll.lng;
}

function fakeL(host: HTMLElement): {
  L: LeafletApi;
  polylines: PolylineRecord[];
  polygons: PolygonRecord[];
  markers: MarkerRecord[];
  tile: {
    url: string;
    urls: string[];
    options: Array<{ maxZoom: number; maxNativeZoom?: number }>;
    handlers: Record<string, () => void>;
    onceEvents: string[];
  };
  map: { views: Array<[LatLngExpression, number]>; invalidations: number; removed: number };
  removals: { count: number };
} {
  const polylines: PolylineRecord[] = [];
  const polygons: PolygonRecord[] = [];
  const markers: MarkerRecord[] = [];
  const removals = { count: 0 };
  const tile = {
    url: '',
    urls: [] as string[],
    options: [] as Array<{ maxZoom: number; maxNativeZoom?: number }>,
    handlers: {} as Record<string, () => void>,
    onceEvents: [] as string[],
  };
  const map = { views: [] as Array<[LatLngExpression, number]>, invalidations: 0, removed: 0 };

  const L = {
    map: () => ({
      setView(center: LatLngExpression, zoom: number) {
        map.views.push([center, zoom]);
      },
      getCenter: () => ({ lat: 46.6, lng: 14.26 }),
      project: (latlng: LatLngExpression) => ({
        x: latOf(latlng) * 1000,
        y: lngOf(latlng) * 1000,
      }),
      invalidateSize() {
        map.invalidations++;
      },
      remove() {
        map.removed++;
      },
    }),
    tileLayer: (url: string, options: { maxZoom: number; maxNativeZoom?: number }) => {
      tile.url = url;
      tile.urls.push(url);
      tile.options.push(options);
      return {
        addTo: () => {},
        remove: () => {
          removals.count++;
        },
        setUrl: (next: string) => {
          tile.url = next;
          tile.urls.push(next);
        },
        on: (event: string, handler: () => void) => {
          tile.handlers[event] = handler;
        },
        once: (event: string, handler: () => void) => {
          tile.onceEvents.push(event);
          tile.handlers[event] = () => {
            delete tile.handlers[event];
            handler();
          };
        },
      };
    },
    latLngBounds: (points: Array<[number, number]>) => {
      const lats = points.map((p) => p[0]);
      const lngs = points.map((p) => p[1]);
      return {
        getCenter: () => ({
          lat: (Math.min(...lats) + Math.max(...lats)) / 2,
          lng: (Math.min(...lngs) + Math.max(...lngs)) / 2,
        }),
        getNorthWest: () => ({ lat: Math.max(...lats), lng: Math.min(...lngs) }),
        getSouthEast: () => ({ lat: Math.min(...lats), lng: Math.max(...lngs) }),
      };
    },
    polyline: (points: Array<[number, number]>, options: { color: string; interactive?: boolean }) => {
      const rec: PolylineRecord = { points, sets: [], color: options.color, interactive: options.interactive };
      let line: Array<[number, number]> = [];
      polylines.push(rec);
      return {
        addTo: () => {},
        remove: () => {
          removals.count++;
        },
        setLatLngs: (pts: Array<[number, number]>) => {
          line = [...pts];
          rec.sets.push([...line]);
        },
        getLatLngs: () => line,
        getBounds: () => ({ extend: () => {} }),
        redraw: () => {
          rec.sets.push([...line]);
        },
      };
    },
    polygon: (points: Array<[number, number]>, options: { color: string; interactive?: boolean }) => {
      const rec: PolygonRecord = { points, sets: [], color: options.color, interactive: options.interactive };
      let ring: Array<[number, number]> = [];
      polygons.push(rec);
      return {
        addTo: () => {},
        remove: () => {
          removals.count++;
        },
        setLatLngs: (pts: Array<[number, number]>) => {
          ring = [...pts];
          rec.sets.push([...ring]);
        },
      };
    },
    circleMarker: (latlng: LatLngExpression) => {
      markers.push({ kind: 'circle', latlngs: [latlng] });
      return {
        addTo: () => {},
        remove: () => {
          removals.count++;
        },
      };
    },
    marker: (latlng: LatLngExpression, options: { icon: unknown }) => {
      const rec: MarkerRecord = { kind: 'marker', latlngs: [latlng] };
      markers.push(rec);
      return {
        addTo: () => {
          const icon = options.icon as { html?: string };
          if (icon?.html) host.insertAdjacentHTML('beforeend', icon.html);
        },
        remove: () => {
          removals.count++;
        },
        setLatLng: (ll: LatLngExpression) => {
          rec.latlngs.push(ll);
        },
      };
    },
    divIcon: (options: { html: string }) => options,
    latLng: (lat: number, lng: number) => [lat, lng],
  } as unknown as LeafletApi;
  return { L, polylines, polygons, markers, tile, map, removals };
}

function sceneData(overrides: Partial<SceneData> = {}): SceneData {
  return {
    style: 'satellite',
    trailColor: null,
    tileUrl: '/tiles/satellite/{z}/{x}/{y}.png',
    tileSource: TILE_SOURCES.satellite,
    view: 'overview',
    width: 768,
    height: 768,
    zoom: 15,
    center: { lat: 46.61, lon: 14.26 },
    attribution: 'Test Attribution',
    lat: [46.61, 46.611, 46.612],
    lon: [14.26, 14.261, 14.262],
    alt: [10, 11, null],
    speed: [null, 2.5, 3.1],
    headingDeg: [0, 90, 180],
    hud: { heading: true, alt: true, speed: true },
    trailLat: [46.61, 46.612],
    trailLon: [14.26, 14.262],
    trailFrame: [0, 2],
    ...overrides,
  };
}

const rafQueue: Array<() => void> = [];

function flushRaf(): void {
  for (const cb of rafQueue.splice(0)) cb();
}

async function applyFrame(
  scene: { setFrame(i: number): Promise<void> },
  i: number,
): Promise<void> {
  const done = scene.setFrame(i);
  flushRaf();
  flushRaf();
  await done;
}

function mount(): { host: HTMLElement } {
  const host = document.createElement('div');
  document.body.appendChild(host);
  return { host };
}

beforeEach(() => {
  rafQueue.length = 0;
  vi.stubGlobal('requestAnimationFrame', (cb: () => void): number => {
    rafQueue.push(cb);
    return rafQueue.length;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe('createScene', () => {
  it('paints the renderer markup and the theme style', () => {
    const { host } = mount();
    const { L, tile } = fakeL(host);
    createScene(host, sceneData(), { L });
    expect(host.querySelector('#map-frame')).toBeTruthy();
    expect(host.querySelector('#attr')?.textContent).toBe('Test Attribution');
    expect(tile.url).toBe('/tiles/satellite/{z}/{x}/{y}.png');
    expect(document.head.textContent).toContain('#map-frame');
    expect(document.head.textContent).toContain('#e87f54');
  });

  it('paints the chosen trail color with its derived glow and casing', () => {
    const { host } = mount();
    const { L, polylines } = fakeL(host);
    createScene(host, sceneData({ trailColor: '#41f0ff' }), { L });
    const colors = polylines.map((p) => p.color);
    expect(colors).toContain('#41f0ff');
    expect(colors).toContain('rgba(65,240,255,0.32)');
    expect(colors).toContain('rgba(21,59,67,0.9)');
    expect(document.head.textContent).toContain('rgba(65,240,255,1)');
  });

  it('centers the overview view on the configured center', () => {
    const { host } = mount();
    const { L, map } = fakeL(host);
    createScene(host, sceneData(), { L });
    expect(map.views.at(-1)).toEqual([[46.61, 14.26], 15]);
  });

  it('renders HUD chips only for enabled chips', () => {
    const { host } = mount();
    const { L } = fakeL(host);
    createScene(host, sceneData({ hud: { heading: false, alt: true, speed: false } }), { L });
    expect(host.querySelector('#chip-heading')).toBeNull();
    expect(host.querySelector('#chip-alt')).toBeTruthy();
    expect(host.querySelector('#chip-speed')).toBeNull();
    expect((host.querySelector('#drone-arrow') as HTMLElement).style.display).toBe('none');
  });

  it('renders the HDG pill with its rotating arrow (#283 regression)', async () => {
    const { host } = mount();
    const { L } = fakeL(host);
    const scene = createScene(host, sceneData({ hud: { heading: true, alt: false, speed: false } }), { L });
    const chip = host.querySelector('#chip-heading');
    expect(chip?.querySelector('.label')?.textContent).toBe('HDG');
    expect(chip?.querySelector('.chip-arrow svg path')).toBeTruthy();

    await applyFrame(scene, 1);
    const arrow = chip?.querySelector<HTMLElement>('.chip-arrow');
    expect(arrow?.style.transform).toBe('rotate(90deg)');
  });

  it('renders heading, altitude, and speed in order with their export units', async () => {
    const { host } = mount();
    const { L } = fakeL(host);
    const scene = createScene(host, sceneData({
      hud: { heading: true, alt: true, speed: true },
      headingFormat: 'degrees',
      headingDeg: [135],
      alt: [42.4],
      speed: [11.23],
    }), { L });

    await applyFrame(scene, 0);
    expect(Array.from(host.querySelectorAll('#hud > div'), (chip) => chip.textContent)).toEqual([
      'HDG135°',
      'ALT42m',
      'SPD11.2m/s',
    ]);
  });

  it('renders numeric degrees in the HDG pill when headingFormat is degrees', async () => {
    const { host } = mount();
    const { L } = fakeL(host);
    const scene = createScene(
      host,
      sceneData({
        headingDeg: [135, 359.7],
        hud: { heading: true, alt: false, speed: false },
        headingFormat: 'degrees',
      }),
      { L },
    );
    const chip = host.querySelector('#chip-heading');
    expect(chip?.querySelector('.chip-arrow')).toBeNull();

    await applyFrame(scene, 0);
    expect(chip?.querySelector('.num')?.textContent).toBe('135°');

    await applyFrame(scene, 1);
    expect(chip?.querySelector('.num')?.textContent).toBe('0°');

    await applyFrame(scene, 2);
    expect(chip?.querySelector('.num')?.textContent).toBe('--');
  });

  it('switches the HDG pill between arrow and degrees on scene update', async () => {
    const { host } = mount();
    const { L } = fakeL(host);
    const scene = createScene(
      host,
      sceneData({ headingDeg: [135, 240, 0], hud: { heading: true, alt: false, speed: false } }),
      { L },
    );
    await applyFrame(scene, 0);
    expect(host.querySelector('#chip-heading .chip-arrow svg')).toBeTruthy();

    const toDegrees = scene.update(
      sceneData({
        headingDeg: [135, 240, 0],
        hud: { heading: true, alt: false, speed: false },
        headingFormat: 'degrees',
      }),
    );
    flushRaf();
    flushRaf();
    await toDegrees;
    expect(host.querySelector('#chip-heading .chip-arrow')).toBeNull();
    expect(host.querySelector('#chip-heading .num')?.textContent).toBe('135°');
  });

  it('refreshes HUD CSS on hudScale change without rebuilding map decor', async () => {
    const { host } = mount();
    const { L, polylines, tile, removals } = fakeL(host);
    const baseData = sceneData({
      hud: { heading: true, alt: true, speed: true },
      hudScale: 1,
    });
    const scene = createScene(host, baseData, { L });
    await applyFrame(scene, 0);
    const styleEl = document.head.querySelector('style');
    expect(styleEl?.textContent).toContain('font-size: 11px;');
    const layersBefore = polylines.length;

    await restyle(scene, { ...baseData, hudScale: 1.5 });
    expect(styleEl?.textContent).toContain('font-size: 16px;');
    expect(tile.urls).toHaveLength(1);
    expect(removals.count).toBe(0);
    expect(polylines.length).toBe(layersBefore);
  });

  it('refreshes HUD CSS on hudPosition change without rebuilding map decor', async () => {
    const { host } = mount();
    const { L, polylines, tile, removals } = fakeL(host);
    const baseData = sceneData({
      hud: { heading: true, alt: true, speed: true },
      hudPosition: 'top-left',
    });
    const scene = createScene(host, baseData, { L });
    await applyFrame(scene, 0);
    const styleEl = document.head.querySelector('style');
    expect(styleEl?.textContent).toContain('flex-direction: column; align-items: flex-start;');
    const layersBefore = polylines.length;

    await restyle(scene, { ...baseData, hudPosition: 'top-center' });
    expect(styleEl?.textContent).toContain('flex-direction: row; align-items: center; justify-content: center;');
    expect(tile.urls).toHaveLength(1);
    expect(removals.count).toBe(0);
    expect(polylines.length).toBe(layersBefore);
  });

  it('falls back to the dimmed placeholder when a heading sample is missing (#283)', async () => {
    const { host } = mount();
    const { L } = fakeL(host);
    const scene = createScene(
      host,
      sceneData({ headingDeg: [0, 90], hud: { heading: true, alt: false, speed: false } }),
      { L },
    );
    const chip = host.querySelector('#chip-heading');

    await applyFrame(scene, 1);
    expect(chip?.querySelector<HTMLElement>('.chip-arrow')?.hidden).toBe(false);

    await applyFrame(scene, 2);
    expect(chip?.querySelector<HTMLElement>('.chip-arrow')?.hidden).toBe(true);
    expect(chip?.querySelector<HTMLElement>('.num')?.style.display).not.toBe('none');
    expect(chip?.querySelector('.num')?.textContent).toBe('--');

    await applyFrame(scene, 0);
    expect(chip?.querySelector<HTMLElement>('.chip-arrow')?.hidden).toBe(false);
  });

  it('draws no pills when the caller overlays its own, keeping the marker arrow (#283)', async () => {
    const { host } = mount();
    const { L } = fakeL(host);
    const scene = createScene(host, sceneData({ hudPills: false }), { L });
    expect(host.querySelector('#hud')).toBeNull();
    expect(host.querySelector('#chip-heading')).toBeNull();
    expect(host.querySelector('#chip-alt')).toBeNull();
    expect(host.querySelector('#chip-speed')).toBeNull();
    // The marker arrow still follows the heading setting: the preview shows
    // the same heading HUD as the export, only its pills are overlaid.
    expect((host.querySelector('#drone-arrow') as HTMLElement).style.display).not.toBe('none');

    const off = scene.update(sceneData({ hudPills: false, hud: { heading: false, alt: true, speed: true } }));
    flushRaf();
    flushRaf();
    await off;
    expect(host.querySelector('#chip-alt')).toBeNull();
    expect((host.querySelector('#drone-arrow') as HTMLElement).style.display).toBe('none');
  });

  it('redraws the pills when the overlay flag flips on update (#283)', async () => {
    const { host } = mount();
    const { L } = fakeL(host);
    const scene = createScene(host, sceneData({ hudPills: false }), { L });
    expect(host.querySelector('#chip-alt')).toBeNull();

    const on = scene.update(sceneData());
    flushRaf();
    flushRaf();
    await on;
    expect(host.querySelector('#chip-heading')).toBeTruthy();
    expect(host.querySelector('#chip-alt')).toBeTruthy();
  });

  it('carries the full credit text in the attribution title', async () => {
    const { host } = mount();
    const { L } = fakeL(host);
    const scene = createScene(
      host,
      sceneData({ attribution: 'Imagery &copy; <a href="https://example.com/">Example</a>' }),
      { L },
    );
    const attr = host.querySelector('#attr') as HTMLElement;
    expect(attr.title).toBe('Imagery © Example');
    const updated = scene.update(sceneData({ attribution: 'Second credit' }));
    flushRaf();
    flushRaf();
    await updated;
    expect(attr.title).toBe('Second credit');
  });

  it('omits #attr when attributionOnMap is false and restores it when flipped on update (#658)', async () => {
    const { host } = mount();
    const { L } = fakeL(host);
    const scene = createScene(host, sceneData({ attributionOnMap: false }), { L });
    expect(host.querySelector('#attr')).toBeNull();

    const on = scene.update(sceneData());
    flushRaf();
    flushRaf();
    await on;
    expect(host.querySelector('#attr')?.textContent).toBe('Test Attribution');

    const off = scene.update(sceneData({ attributionOnMap: false }));
    flushRaf();
    flushRaf();
    await off;
    expect(host.querySelector('#attr')).toBeNull();
  });

  it('keeps trail, marker, arrow and HUD on the same frame index', async () => {
    const { host } = mount();
    const { L, polylines, markers } = fakeL(host);
    const scene = createScene(host, sceneData(), { L });
    const drone = markers.find((m) => m.kind === 'marker') as MarkerRecord;

    await applyFrame(scene, 1);
    expect(drone.latlngs.at(-1)).toEqual([46.611, 14.261]);
    expect(host.querySelector('#chip-alt .num')?.textContent).toBe('11');
    expect(host.querySelector('#chip-speed .num')?.textContent).toBe('2.5');
    expect((host.querySelector('#drone-arrow') as HTMLElement).style.transform).toBe('rotate(90deg)');
    expect(polylines.at(-1)?.sets.at(-1)).toEqual([
      [46.61, 14.26],
      [46.611, 14.261],
    ]);

    await applyFrame(scene, 2);
    expect(drone.latlngs.at(-1)).toEqual([46.612, 14.262]);
    expect(host.querySelector('#chip-alt .num')?.textContent).toBe('--');
    expect(host.querySelector('#chip-speed .num')?.textContent).toBe('3.1');
    expect(polylines.at(-1)?.sets.at(-1)).toEqual([
      [46.61, 14.26],
      [46.612, 14.262],
    ]);
  });

  it('resolves setFrame only after the canvas paint barrier', async () => {
    const { host } = mount();
    const { L } = fakeL(host);
    const scene = createScene(host, sceneData(), { L });
    let resolved = false;
    const done = scene.setFrame(1).then(() => {
      resolved = true;
    });
    flushRaf();
    expect(resolved).toBe(false);
    flushRaf();
    await done;
    expect(resolved).toBe(true);
  });

  it('resolves ready when the first tile pass finishes and clears the 12s timer (#314)', async () => {
    vi.useFakeTimers();
    const clearTimeoutSpy = vi.spyOn(globalThis, 'clearTimeout');
    const { host } = mount();
    const { L, tile } = fakeL(host);
    const scene = createScene(host, sceneData(), { L });
    expect(tile.onceEvents).toEqual(['load']);
    const timersBeforeLoad = vi.getTimerCount();
    tile.handlers['load']?.();
    await expect(scene.ready).resolves.toBeUndefined();
    expect(clearTimeoutSpy).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(timersBeforeLoad - 1);
    expect(tile.handlers['load']).toBeUndefined();
  });

  it('falls back to the warm-up timeout when tiles never finish', async () => {
    vi.useFakeTimers();
    const { host } = mount();
    const { L } = fakeL(host);
    const scene = createScene(host, sceneData(), { L });
    await vi.advanceTimersByTimeAsync(12000);
    await expect(scene.ready).resolves.toBeUndefined();
  });

  it('re-lays out and repaints the current frame on relayout', async () => {
    const { host } = mount();
    const { L, map, markers } = fakeL(host);
    const scene = createScene(host, sceneData({ view: 'follow' }), { L });
    const drone = markers.find((m) => m.kind === 'marker') as MarkerRecord;
    await applyFrame(scene, 2);
    const before = drone.latlngs.length;

    scene.relayout();
    expect(map.invalidations).toBeGreaterThan(0);
    expect(drone.latlngs.length).toBeGreaterThan(before);
    expect(drone.latlngs.at(-1)).toEqual([46.612, 14.262]);
  });

  it.for(['overview', 'follow'] as const)('uses the normal %s camera from first through last frame', async (view) => {
    const { host } = mount();
    const { L } = fakeL(host);
    const scene = createScene(host, sceneData({ view }), { L });
    const map = host.querySelector<HTMLElement>('#map')!;
    const transforms: string[] = [];
    for (const frame of [0, 1, 2]) {
      await applyFrame(scene, frame);
      expect(map.style.transform).toMatch(/^translate\(/);
      expect(map.style.transform).not.toContain('scale');
      transforms.push(map.style.transform);
    }
    expect(new Set(transforms).size).toBe(view === 'follow' ? 3 : 1);
  });

  it('stays quiet on an empty trail', async () => {
    const { host } = mount();
    const { L, polylines } = fakeL(host);
    const scene = createScene(
      host,
      sceneData({
        lat: [],
        lon: [],
        trailLat: [],
        trailLon: [],
        trailFrame: [],
      }),
      { L },
    );
    await applyFrame(scene, 2);
    expect(polylines.at(-1)?.sets).toEqual([]);
  });
});

async function restyle(
  scene: { update(data: SceneData): Promise<void> },
  data: SceneData,
): Promise<void> {
  const done = scene.update(data);
  flushRaf();
  flushRaf();
  await done;
}

describe('Scene.update', () => {
  it('restyles in place on a style change', async () => {
    const { host } = mount();
    const { L, polylines, tile, removals } = fakeL(host);
    const scene = createScene(host, sceneData(), { L });
    const layersBefore = polylines.length;

    await restyle(
      scene,
      sceneData({
        style: 'topo',
        tileUrl: '/tiles/topo/{z}/{x}/{y}.png',
        tileSource: TILE_SOURCES.topo,
        attribution: 'Topo Attribution',
      }),
    );

    expect(tile.urls).toContain('/tiles/topo/{z}/{x}/{y}.png');
    expect(tile.options.at(-1)).toMatchObject({ maxZoom: 19, maxNativeZoom: 17 });
    expect(document.head.textContent).toContain(themeFor('topo').glow);
    expect(host.querySelector('#attr')?.textContent).toBe('Topo Attribution');
    expect(removals.count).toBeGreaterThan(0);
    expect(polylines.length).toBeGreaterThan(layersBefore);
  });

  it('applies hud changes without touching tiles or decorations', async () => {
    const { host } = mount();
    const { L, polylines, tile, removals } = fakeL(host);
    const base = sceneData();
    const scene = createScene(host, base, { L });
    const layersBefore = polylines.length;

    await restyle(scene, {
      ...base,
      hud: { heading: false, alt: false, speed: true },
    });

    expect(host.querySelector('#chip-alt')).toBeNull();
    expect(host.querySelector('#chip-speed')).toBeTruthy();
    expect((host.querySelector('#drone-arrow') as HTMLElement).style.display).toBe('none');
    expect(tile.urls).toHaveLength(1);
    expect(removals.count).toBe(0);
    expect(polylines.length).toBe(layersBefore);
  });

  it('keeps the current frame painted after an update', async () => {
    const { host } = mount();
    const { L, markers } = fakeL(host);
    const base = sceneData();
    const scene = createScene(host, base, { L });
    const drone = markers.find((m) => m.kind === 'marker') as MarkerRecord;
    await applyFrame(scene, 1);

    await restyle(scene, { ...base, alt: [100, 101, null] });

    expect(drone.latlngs.at(-1)).toEqual([46.611, 14.261]);
    expect(host.querySelector('#chip-alt .num')?.textContent).toBe('101');
  });

  it.each([
    {
      name: 'the decimated trail changes',
      next: { trailLat: [46.61], trailLon: [14.26], trailFrame: [0] },
    },
    {
      name: 'the frame track changes',
      next: { lat: [46.61], lon: [14.26] },
    },
    {
      name: 'the trail color changes',
      next: { trailColor: '#41f0ff' },
    },
  ])('rebuilds the decorations when $name', async ({ next }) => {
    const { host } = mount();
    const { L, polylines, removals } = fakeL(host);
    const base = sceneData();
    const scene = createScene(host, base, { L });
    const layersBefore = polylines.length;

    await restyle(scene, {
      ...base,
      ...next,
    });

    expect(removals.count).toBeGreaterThan(0);
    expect(polylines.length).toBeGreaterThan(layersBefore);
  });

  it('re-plans the view on a view change', async () => {
    const { host } = mount();
    const { L, map } = fakeL(host);
    const base = sceneData();
    const scene = createScene(host, base, { L });

    await restyle(scene, { ...base, view: 'follow', zoom: 13 });

    expect(map.views.at(-1)).toEqual([
      { lat: expect.closeTo(46.611, 6), lng: expect.closeTo(14.261, 6) },
      13,
    ]);
  });

  it('updates coordinates and bounds when only lon changes (#314)', async () => {
    const { host } = mount();
    const { L, markers } = fakeL(host);
    const base = sceneData();
    const scene = createScene(host, base, { L });
    await applyFrame(scene, 1);

    await restyle(scene, {
      ...base,
      lon: [15.1, 15.2, 15.3],
      trailLon: [15.1, 15.3],
    });

    const drone = markers.filter((m) => m.kind === 'marker').at(-1) as MarkerRecord;
    expect(drone.latlngs.at(-1)).toEqual([46.611, 15.2]);
  });

  it('clamps curIdx when updating to a shorter track (#314)', async () => {
    const { host } = mount();
    const { L, markers } = fakeL(host);
    const base = sceneData({ view: 'follow' });
    const scene = createScene(host, base, { L });
    await applyFrame(scene, 2);

    await restyle(scene, {
      ...base,
      lat: [46.61, 46.611],
      lon: [14.26, 14.261],
      alt: [10, 22],
      speed: [1.0, 4.2],
      headingDeg: [0, 45],
      trailLat: [46.61, 46.611],
      trailLon: [14.26, 14.261],
      trailFrame: [0, 1],
    });

    const drone = markers.filter((m) => m.kind === 'marker').at(-1) as MarkerRecord;
    expect(drone.latlngs.at(-1)).toEqual([46.611, 14.261]);
    expect(host.querySelector('#chip-alt .num')?.textContent).toBe('22');
    expect(host.querySelector('#chip-speed .num')?.textContent).toBe('4.2');
    expect((host.querySelector('#drone-arrow') as HTMLElement).style.transform).toBe('rotate(45deg)');
  });
});

describe('coexisting scenes', () => {
  function scopeOf(host: HTMLElement): string {
    return [...host.classList].find((c) => c.startsWith('scene-scope-')) ?? '';
  }

  it('scopes each scene style to its own host', () => {
    const a = mount();
    const b = mount();
    createScene(a.host, sceneData(), { L: fakeL(a.host).L });
    const cssA = document.head.querySelector('style')?.textContent ?? '';
    createScene(b.host, sceneData(), { L: fakeL(b.host).L });
    const styles = document.head.querySelectorAll('style');
    const cssB = styles[1]?.textContent ?? '';
    const scopeA = scopeOf(a.host);
    const scopeB = scopeOf(b.host);

    expect(scopeA).not.toBe('');
    expect(scopeB).not.toBe('');
    expect(scopeA).not.toBe(scopeB);
    expect(cssA).toContain(`.${scopeA} #map`);
    expect(cssA).not.toContain(scopeB);
    expect(cssB).toContain(`.${scopeB} #map`);
    expect(cssB).not.toContain(scopeA);
  });

  it('binds each scene chips to its own hud root (#236)', async () => {
    const a = mount();
    const sceneA = createScene(a.host, sceneData(), { L: fakeL(a.host).L });
    const b = mount();
    const sceneB = createScene(b.host, sceneData(), { L: fakeL(b.host).L });

    const chip = (root: ParentNode, id: string): string | null | undefined =>
      root.querySelector<HTMLElement>(`${id} .num`)?.textContent;

    await applyFrame(sceneA, 1);
    expect(chip(a.host, '#chip-alt')).toBe('11');
    expect(chip(a.host, '#chip-speed')).toBe('2.5');
    expect(chip(b.host, '#chip-alt')).toBe('--');

    await applyFrame(sceneB, 0);
    expect(chip(b.host, '#chip-alt')).toBe('10');
    expect(chip(a.host, '#chip-alt')).toBe('11');

    const updated = sceneB.update(sceneData({ alt: [20, 21, null] }));
    flushRaf();
    flushRaf();
    await updated;
    expect(chip(b.host, '#chip-alt')).toBe('20');
    expect(chip(a.host, '#chip-alt')).toBe('11');

    const rebuilt = sceneA.update(sceneData({ hud: { heading: true, alt: true, speed: false } }));
    flushRaf();
    flushRaf();
    await rebuilt;
    expect(a.host.querySelector('#chip-speed')).toBeNull();
    const refilled = sceneB.update(sceneData({ alt: [30, 31, null] }));
    flushRaf();
    flushRaf();
    await refilled;
    expect(chip(b.host, '#chip-alt')).toBe('30');
    expect(chip(a.host, '#chip-alt')).toBe('11');
  });

  it('dispose removes the injected style and the map and settles ready', async () => {
    const { host } = mount();
    const { L, map } = fakeL(host);
    const scene = createScene(host, sceneData(), { L });
    const stylesBefore = document.head.querySelectorAll('style').length;

    scene.dispose();

    expect(document.head.querySelectorAll('style').length).toBe(stylesBefore - 1);
    expect(map.removed).toBe(1);
    await expect(scene.ready).resolves.toBeUndefined();

    const invalidationsBefore = map.invalidations;
    scene.relayout();
    expect(map.invalidations).toBeGreaterThanOrEqual(invalidationsBefore);
  });

  it('draws non-interactive 2D camera footprint, direction cue, and clears on missing orientation without moving the viewport', async () => {
    const { host } = mount();
    const { L, polylines, polygons, map } = fakeL(host);
    const cameraView = [
      {
        status: 'footprint' as const,
        polygon: [
          { lat: 46.6003, lon: 14.2605 },
          { lat: 46.5997, lon: 14.2605 },
          { lat: 46.5999, lon: 14.2601 },
          { lat: 46.6001, lon: 14.2601 },
        ] as [
          { lat: number; lon: number },
          { lat: number; lon: number },
          { lat: number; lon: number },
          { lat: number; lon: number },
        ],
        target: { lat: 46.6, lon: 14.2603 },
      },
      { status: 'direction' as const, yawDeg: 180 },
      null,
    ];
    const base = sceneData({ cameraView, cameraViewEnabled: false });
    const scene = createScene(host, base, { L });
    expect(polygons).toHaveLength(0);

    const viewsBeforeToggle = map.views.length;
    await restyle(scene, { ...base, cameraViewEnabled: true });
    expect(map.views).toHaveLength(viewsBeforeToggle);
    expect(polygons).toHaveLength(2);
    expect(polygons.every((p) => p.interactive === false)).toBe(true);
    expect(polygons[1].sets.at(-1)).toHaveLength(4);

    // Frame 1: direction-only fallback clears footprint polygon and draws ray + chevron
    await applyFrame(scene, 1);
    expect(map.views).toHaveLength(viewsBeforeToggle);
    expect(polygons[1].sets.at(-1)).toEqual([]);
    const cameraLines = polylines.filter((p) => p.interactive === false);
    expect(cameraLines.length).toBe(4);
    expect(cameraLines[1].sets.at(-1)).toHaveLength(2);
    expect(cameraLines[3].sets.at(-1)).toHaveLength(3);

    // Frame 2: missing orientation clears both footprint and direction cue
    await applyFrame(scene, 2);
    expect(polygons[1].sets.at(-1)).toEqual([]);
    expect(cameraLines.every((line) => (line.sets.at(-1) ?? []).length === 0)).toBe(true);
  });

  it('draws a searched reference pin without moving the viewport and clears it on update', async () => {
    const { host } = mount();
    const { L, markers, removals, map } = fakeL(host);
    const base = sceneData();
    const scene = createScene(host, base, { L });
    const startCircles = markers.filter((m) => m.kind === 'circle').length;
    const viewsBefore = map.views.length;

    const point = { lat: 46.6005, lon: 14.2608 };
    await restyle(scene, { ...base, referencePoint: point });
    expect(map.views).toHaveLength(viewsBefore);
    const addedCircles = markers.filter((m) => m.kind === 'circle').slice(startCircles);
    expect(addedCircles.filter((m) => JSON.stringify(m.latlngs[0]) === JSON.stringify([point.lat, point.lon]))).toHaveLength(2);

    const removalsBeforeClear = removals.count;
    await restyle(scene, { ...base, referencePoint: null });
    expect(map.views).toHaveLength(viewsBefore);
    expect(removals.count).toBeGreaterThan(removalsBeforeClear);
  });

  it('unwraps a searched reference pin onto the same map copy across the antimeridian', async () => {
    const { host } = mount();
    const { L, markers } = fakeL(host);
    const base = sceneData({
      center: { lat: 0, lon: 179.999 },
      lat: [0, 0],
      lon: [179.999, 179.999],
      trailLat: [0, 0],
      trailLon: [179.999, 179.999],
    });
    const scene = createScene(host, base, { L });
    const startCircles = markers.filter((m) => m.kind === 'circle').length;

    await restyle(scene, { ...base, referencePoint: { lat: 0, lon: -179.999 } });
    const addedCircles = markers.filter((m) => m.kind === 'circle').slice(startCircles);
    const pinCircles = addedCircles.filter((m) => {
      const [lat, lon] = m.latlngs[0] as [number, number];
      return Math.abs(lat) < 1e-6 && Math.abs(lon - 180.001) < 1e-6;
    });
    expect(pinCircles).toHaveLength(2);
    expect(
      addedCircles.some((m) => (m.latlngs[0] as [number, number])[1] < 0),
    ).toBe(false);
  });
});
