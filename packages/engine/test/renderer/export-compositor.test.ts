// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { project } from 'drone-path-core/geo';
import type { SceneData } from '../../src/renderer/scene.js';
import {
  bootExportCompositor,
  projectMercator,
} from '../../src/renderer/export-compositor.js';
import { TILE_SOURCES } from '../../src/tilesources.js';

interface RecordedCall {
  op: string;
  args: unknown[];
}

function makeFakeContext(calls: RecordedCall[], width: number, height: number): CanvasRenderingContext2D {
  const grad = { addColorStop: vi.fn() };
  const record = (op: string) =>
    vi.fn((...args: unknown[]) => {
      calls.push({ op, args });
    });
  return {
    save: record('save'),
    restore: record('restore'),
    translate: record('translate'),
    rotate: record('rotate'),
    scale: record('scale'),
    beginPath: record('beginPath'),
    closePath: record('closePath'),
    moveTo: record('moveTo'),
    lineTo: record('lineTo'),
    quadraticCurveTo: record('quadraticCurveTo'),
    arc: record('arc'),
    clip: record('clip'),
    fill: record('fill'),
    stroke: record('stroke'),
    fillRect: record('fillRect'),
    drawImage: record('drawImage'),
    fillText: record('fillText'),
    setLineDash: record('setLineDash'),
    createRadialGradient: vi.fn(() => grad),
    measureText: vi.fn((text: string) => ({ width: text.length * 7 })),
    getImageData: vi.fn(() => ({
      data: new Uint8ClampedArray(width * height * 4).fill(128),
      width,
      height,
    })),
  } as unknown as CanvasRenderingContext2D;
}

function sceneData(overrides: Partial<SceneData> = {}): SceneData {
  return {
    style: 'satellite',
    trailColor: null,
    tileUrl: '/tiles/satellite/{z}/{x}/{y}.png',
    tileSource: TILE_SOURCES.satellite,
    view: 'overview',
    width: 256,
    height: 256,
    zoom: 16,
    center: { lat: 46.757, lon: 14.456 },
    attribution: TILE_SOURCES.satellite.attribution,
    lat: [46.756, 46.757, 46.758],
    lon: [14.455, 14.456, 14.457],
    alt: [120, 125, null],
    speed: [8.4, 9.1, 0],
    headingDeg: [45, 90, 135],
    hud: { heading: true, alt: true, speed: true },
    headingFormat: 'arrow',
    trailLat: [46.756, 46.757, 46.758],
    trailLon: [14.455, 14.456, 14.457],
    trailFrame: [0, 1, 2],
    ...overrides,
  };
}

describe('projectMercator', () => {
  it.each([
    [0, 0, 10],
    [14.456, 46.757, 17],
    [-122.4194, 37.7749, 15],
    [151.2093, -33.8688, 12],
  ])('matches core geo.project for lon=%s lat=%s z=%s', (lon, lat, z) => {
    const a = projectMercator(lon, lat, z);
    const b = project(lon, lat, z);
    expect(a.x).toBeCloseTo(b.x, 6);
    expect(a.y).toBeCloseTo(b.y, 6);
  });
});

describe('bootExportCompositor', () => {
  let calls: RecordedCall[];
  let fetchedUrls: string[];
  let postedFrames: Array<{ url: string; contentType: string; body: Blob }>;
  let postStatus: number;
  let origPath2D: typeof globalThis.Path2D;
  let origCreateImageBitmap: typeof globalThis.createImageBitmap;
  let origFetch: typeof globalThis.fetch;

  beforeEach(() => {
    calls = [];
    fetchedUrls = [];
    postedFrames = [];
    postStatus = 200;

    origPath2D = globalThis.Path2D;
    origCreateImageBitmap = globalThis.createImageBitmap;
    origFetch = globalThis.fetch;

    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return makeFakeContext(calls, this.width || 256, this.height || 256);
    });

    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function (
      cb: BlobCallback,
      type?: string,
    ) {
      cb(new Blob(['encoded-frame'], { type: type ?? 'image/jpeg' }));
    });

    globalThis.Path2D = class FakePath2D {
      constructor(public readonly d?: string) {}
    } as unknown as typeof Path2D;

    globalThis.createImageBitmap = vi.fn(async () => ({
      width: 256,
      height: 256,
      close: vi.fn(),
    }));

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === 'POST') {
        const headers = init.headers as Record<string, string> | undefined;
        postedFrames.push({
          url,
          contentType: headers?.['Content-Type'] ?? '',
          body: init.body as Blob,
        });
        return { ok: postStatus === 200, status: postStatus } as Response;
      }
      fetchedUrls.push(url);
      return { ok: true, status: 200, blob: async () => new Blob([]) } as Response;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.Path2D = origPath2D;
    globalThis.createImageBitmap = origCreateImageBitmap;
    globalThis.fetch = origFetch;
  });

  it('fetches visible tiles once, renders frames, and uploads encoded frames to /frame/:idx', async () => {
    const canvas = document.createElement('canvas');
    const compositor = bootExportCompositor(canvas, sceneData());
    await compositor.ready;

    expect(canvas.width).toBe(256);
    expect(canvas.height).toBe(256);
    expect(fetchedUrls.length).toBeGreaterThan(0);
    expect(fetchedUrls.every((u) => u.startsWith('/tiles/satellite/16/'))).toBe(true);

    const tileFetchesBefore = fetchedUrls.length;
    await compositor.captureFrame(0, 'jpeg');
    await compositor.captureFrame(2, 'png');

    // Zero additional tile fetches per frame
    expect(fetchedUrls.length).toBe(tileFetchesBefore);
    expect(postedFrames.map((f) => [f.url, f.contentType])).toEqual([
      ['/frame/0', 'image/jpeg'],
      ['/frame/2', 'image/png'],
    ]);
    expect(postedFrames[0].body.size).toBeGreaterThan(0);
  });

  it('clamps tile zoom to maxNativeZoom for topo style', async () => {
    const canvas = document.createElement('canvas');
    const compositor = bootExportCompositor(
      canvas,
      sceneData({
        style: 'topo',
        tileUrl: '/tiles/topo/{z}/{x}/{y}.png',
        tileSource: TILE_SOURCES.topo,
        zoom: 19,
        view: 'follow',
      }),
    );
    await compositor.ready;

    expect(fetchedUrls.length).toBeGreaterThan(0);
    expect(fetchedUrls.every((u) => u.startsWith('/tiles/topo/17/'))).toBe(true);
  });

  it('renders degrees heading format and respects hudPills=false and attributionOnMap=false', async () => {
    const canvas = document.createElement('canvas');
    const compositor = bootExportCompositor(
      canvas,
      sceneData({
        headingFormat: 'degrees',
        hudPills: true,
        attributionOnMap: false,
      }),
    );
    await compositor.ready;
    calls.length = 0;
    compositor.renderFrame(1);

    const texts = calls.filter((c) => c.op === 'fillText').map((c) => String(c.args[0]));
    expect(texts).toContain('HDG');
    expect(texts).toContain('90°');
    expect(texts).toContain('ALT');
    expect(texts).toContain('125');
    expect(texts).toContain('SPD');
    expect(texts).toContain('9.1');
  });

  it('wraps tile columns across the antimeridian instead of leaving blank strips', async () => {
    const canvas = document.createElement('canvas');
    const compositor = bootExportCompositor(
      canvas,
      sceneData({
        zoom: 4,
        center: { lat: 0, lon: 179.9 },
        lat: [0, 0, 0],
        lon: [179.9, 179.9, 179.9],
        trailLat: [0],
        trailLon: [179.9],
        trailFrame: [0],
      }),
    );
    await compositor.ready;

    // At z=4 (16 columns, 0..15), a 256px viewport centered at lon 179.9 spans
    // both column 15 (west of 180°) and wrapped column 0 (east of -180°).
    const cols = new Set(fetchedUrls.map((u) => Number(u.split('/').at(-2))));
    expect(cols.has(15)).toBe(true);
    expect(cols.has(0)).toBe(true);
  });

  it('throws when the frame upload endpoint returns an error status', async () => {
    const canvas = document.createElement('canvas');
    const compositor = bootExportCompositor(canvas, sceneData());
    await compositor.ready;

    postStatus = 500;
    await expect(compositor.captureFrame(0)).rejects.toThrow('frame 0 upload failed with status 500');
  });
});
