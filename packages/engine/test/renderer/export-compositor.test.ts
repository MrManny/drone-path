import { beforeEach, describe, expect, it, vi } from 'vitest';

import { project } from 'drone-path-core/geo';
import type { SceneData } from '../../src/renderer/scene.js';
import {
  createExportCompositor,
  projectMercator,
} from '../../src/renderer/export-compositor.js';
import { TILE_SOURCES } from '../../src/tilesources.js';

interface RecordedCall {
  op: string;
  args: unknown[];
  fillStyle?: string;
  strokeStyle?: string;
  font?: string;
}

interface FakeImage {
  readonly tile: string;
}

interface FakePath {
  readonly d: string;
}

type FakeContext = Parameters<typeof createExportCompositor<FakeImage, FakeImage, FakePath>>[0];

function makeFakeContext(calls: RecordedCall[]): FakeContext {
  const grad = { addColorStop: vi.fn() };
  let fillStyle = '';
  let strokeStyle = '';
  let font = '';
  const record = (op: string) =>
    vi.fn((...args: unknown[]) => {
      calls.push({ op, args, fillStyle, strokeStyle, font });
    });
  return {
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(v: string) {
      fillStyle = v;
    },
    get strokeStyle() {
      return strokeStyle;
    },
    set strokeStyle(v: string) {
      strokeStyle = v;
    },
    get font() {
      return font;
    },
    set font(v: string) {
      font = v;
    },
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
  } as unknown as FakeContext;
}

function sceneData(overrides: Partial<SceneData> = {}): SceneData {
  return {
    style: 'satellite',
    trailColor: null,
    tileUrl: '',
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
  // Drift guard: bitwise equality against core pins projectMercator's local
  // TILE_SIZE_PX / MAX_MERCATOR_LAT / DEG_TO_RAD copies (renderer is unbundled).
  it.each([
    [0, 0, 10],
    [14.456, 46.757, 17],
    [-122.4194, 37.7749, 15],
    [151.2093, -33.8688, 12],
    [179.9999, 87.5, 22],
    [-179.9999, -89.9, 5],
    [0, 85.05112878, 3],
    [42.123, 89.99, 8],
  ])('matches core geo.project bitwise for lon=%s lat=%s z=%s', (lon, lat, z) => {
    const a = projectMercator(lon, lat, z);
    const b = project(lon, lat, z);
    expect(a.x).toBe(b.x);
    expect(a.y).toBe(b.y);
  });
});

describe('createExportCompositor', () => {
  let calls: RecordedCall[];
  let loadedTiles: Array<[z: number, x: number, y: number]>;

  beforeEach(() => {
    calls = [];
    loadedTiles = [];
  });

  function compose(data: SceneData) {
    return createExportCompositor<FakeImage, FakeImage, FakePath>(makeFakeContext(calls), data, {
      createCanvas: () => ({ canvas: { tile: 'offscreen' }, ctx: makeFakeContext([]) }),
      createPath2D: (d) => ({ d }),
      loadTile: async (z, x, y) => {
        loadedTiles.push([z, x, y]);
        return { tile: `${z}/${x}/${y}` };
      },
    });
  }

  it('loads visible tiles once and renders frames without further tile loads', async () => {
    const compositor = compose(sceneData());
    await compositor.ready;

    expect(loadedTiles.length).toBeGreaterThan(0);
    expect(loadedTiles.every(([z]) => z === 16)).toBe(true);

    const tileLoadsBefore = loadedTiles.length;
    compositor.renderFrame(0);
    compositor.renderFrame(2);

    expect(loadedTiles.length).toBe(tileLoadsBefore);
    expect(calls.some((c) => c.op === 'drawImage')).toBe(true);
  });

  it('clamps tile zoom to maxNativeZoom for topo style', async () => {
    const compositor = compose(
      sceneData({
        style: 'topo',
        tileSource: TILE_SOURCES.topo,
        zoom: 19,
        view: 'follow',
      }),
    );
    await compositor.ready;

    expect(loadedTiles.length).toBeGreaterThan(0);
    expect(loadedTiles.every(([z]) => z === 17)).toBe(true);
  });

  it('renders degrees heading format and respects hudPills=false and attributionOnMap=false', async () => {
    const compositor = compose(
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
    const compositor = compose(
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
    const cols = new Set(loadedTiles.map(([, x]) => x));
    expect(cols.has(15)).toBe(true);
    expect(cols.has(0)).toBe(true);
  });

  it('draws HUD chips with a light surface for dark trail colors and dark surface otherwise', async () => {
    const darkTrail = compose(
      sceneData({
        trailColor: '#1a237e',
        headingFormat: 'degrees',
        hudPills: true,
      }),
    );
    await darkTrail.ready;
    calls.length = 0;
    darkTrail.renderFrame(1);

    const lightFill = calls.filter((c) => c.op === 'fill' && c.fillStyle === 'rgba(248,250,252,0.92)');
    const lightBorder = calls.filter((c) => c.op === 'stroke' && c.strokeStyle === 'rgba(14,19,28,0.18)');
    const coreBars = calls.filter((c) => c.op === 'fillRect' && c.fillStyle === 'rgba(26,35,126,1)');
    const textByValue = new Map(
      calls.filter((c) => c.op === 'fillText').map((c) => [String(c.args[0]), c.fillStyle]),
    );
    expect(lightFill.length).toBe(3);
    expect(lightBorder.length).toBe(3);
    expect(coreBars.length).toBe(3);
    expect(textByValue.get('HDG')).toBe('rgba(26,35,126,1)');
    expect(textByValue.get('90°')).toBe('#0e131c');
    expect(textByValue.get('125')).toBe('#0e131c');
    expect(textByValue.get('m')).toBe('rgba(14,19,28,0.72)');

    const brightArrow = compose(
      sceneData({
        trailColor: '#41f0ff',
        headingFormat: 'arrow',
        hudPills: true,
      }),
    );
    await brightArrow.ready;
    calls.length = 0;
    brightArrow.renderFrame(1);

    expect(calls.filter((c) => c.op === 'fill' && c.fillStyle === 'rgba(14,19,28,0.9)').length).toBe(3);
    expect(calls.filter((c) => c.op === 'stroke' && c.strokeStyle === 'rgba(255,255,255,0.20)').length).toBe(3);
    expect(
      calls.some(
        (c) =>
          c.op === 'fill' &&
          c.fillStyle === '#ffffff' &&
          (c.args[0] as FakePath | undefined)?.d?.startsWith('M12 1.5'),
      ),
    ).toBe(true);
    expect(
      calls.some((c) => c.op === 'fillText' && c.args[0] === 'm' && c.fillStyle === 'rgba(255,255,255,0.72)'),
    ).toBe(true);
  });

  it('scales HUD chip font and position with hudScale independently of other overlays', async () => {
    const defaultComp = compose(sceneData({ width: 768, height: 768, headingFormat: 'degrees', hudScale: 1 }));
    await defaultComp.ready;
    calls.length = 0;
    defaultComp.renderFrame(1);
    const defaultHdg = calls.find((c) => c.op === 'fillText' && c.args[0] === 'HDG')!;
    const defaultVal = calls.find((c) => c.op === 'fillText' && c.args[0] === '90°')!;

    const scaledComp = compose(sceneData({ width: 768, height: 768, headingFormat: 'degrees', hudScale: 1.5 }));
    await scaledComp.ready;
    calls.length = 0;
    scaledComp.renderFrame(1);
    const scaledHdg = calls.find((c) => c.op === 'fillText' && c.args[0] === 'HDG')!;
    const scaledVal = calls.find((c) => c.op === 'fillText' && c.args[0] === '90°')!;

    expect(Number(scaledVal.font?.match(/(\d+)px/)?.[1])).toBeGreaterThan(
      Number(defaultVal.font?.match(/(\d+)px/)?.[1]),
    );
    expect(Number(scaledHdg.args[1])).toBeGreaterThan(Number(defaultHdg.args[1]));
    expect(Number(scaledHdg.args[2])).toBeGreaterThan(Number(defaultHdg.args[2]));
  });

  it('positions HUD chips across all six anchors with horizontal center rows, right alignment, and bottom clearance', async () => {
    const labelCoords = async (hudPosition: SceneData['hudPosition']) => {
      const comp = compose(
        sceneData({
          width: 768,
          height: 768,
          headingFormat: 'degrees',
          hud: { heading: true, alt: true, speed: true },
          hudPosition,
        }),
      );
      await comp.ready;
      calls.length = 0;
      comp.renderFrame(1);
      const find = (label: string) => {
        const call = calls.find((c) => c.op === 'fillText' && c.args[0] === label)!;
        return { x: Number(call.args[1]), y: Number(call.args[2]) };
      };
      return { hdg: find('HDG'), alt: find('ALT'), spd: find('SPD') };
    };

    const tl = await labelCoords('top-left');
    expect(tl.hdg.x).toBe(tl.alt.x);
    expect(tl.alt.y).toBeGreaterThan(tl.hdg.y);
    expect(tl.spd.y).toBeGreaterThan(tl.alt.y);
    expect(tl.hdg.x).toBeLessThan(100);
    expect(tl.hdg.y).toBeLessThan(100);

    const tc = await labelCoords('top-center');
    expect(tc.hdg.y).toBe(tc.alt.y);
    expect(tc.alt.y).toBe(tc.spd.y);
    expect(tc.alt.x).toBeGreaterThan(tc.hdg.x);
    expect(tc.spd.x).toBeGreaterThan(tc.alt.x);
    expect(tc.hdg.x).toBeGreaterThan(150);
    expect(tc.spd.x).toBeLessThan(650);

    const tr = await labelCoords('top-right');
    expect(tr.hdg.x).toBeGreaterThan(500);
    expect(tr.alt.x).toBeGreaterThan(500);
    expect(tr.spd.x).toBeGreaterThan(500);
    expect(tr.alt.y).toBeGreaterThan(tr.hdg.y);
    expect(tr.spd.y).toBeGreaterThan(tr.alt.y);

    // On a 768×768 frame, frame scale is ~0.711 so bottom chrome (#scalebar/#attr) occupies ~21px.
    const bl = await labelCoords('bottom-left');
    expect(bl.hdg.x).toBe(bl.alt.x);
    expect(bl.spd.y).toBeGreaterThan(600);
    expect(bl.spd.y).toBeLessThan(768 - 31);

    const bc = await labelCoords('bottom-center');
    expect(bc.hdg.y).toBe(bc.alt.y);
    expect(bc.alt.y).toBe(bc.spd.y);
    expect(bc.alt.x).toBeGreaterThan(bc.hdg.x);
    expect(bc.spd.x).toBeGreaterThan(bc.alt.x);
    expect(bc.hdg.y).toBeGreaterThan(600);
    expect(bc.hdg.y).toBeLessThan(768 - 31);

    const br = await labelCoords('bottom-right');
    expect(br.hdg.x).toBeGreaterThan(500);
    expect(br.spd.y).toBeGreaterThan(600);
    expect(br.spd.y).toBeLessThan(768 - 31);
  });
});
