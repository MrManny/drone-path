import { afterEach, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';
import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';
import { buildingCache } from '../src/buildingcache.js';
import { buildingQuery, createBuildingLookup } from '../src/overpassbuildings.js';

const BOUNDS = { minLat: 46, maxLat: 46.01, minLon: 14, maxLon: 14.01 };
const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
const EMPTY = '{"elements":[]}';

afterEach(cleanupTmpDirs);

it('splits both dateline lobes in one query with bounded element limits for buildings and vegetation', () => {
  const query = buildingQuery({ ...BOUNDS, minLon: 179.99, maxLon: 180.01 });
  expect(query).toContain('(46,179.99,46.01,180)');
  expect(query).toMatch(/\(46,-180,46\.01,-179\.99\d*\)/);
  expect(query).toContain('out geom qt 5001;');
  expect(query).toMatch(/out geom qt 10001;$/);
  expect(query).toContain('relation["type"="multipolygon"]');
  expect(query).toContain('node["natural"="tree"]');
  expect(query).toContain('way["landuse"="forest"]');
});

it('identifies the app in the POST, caches the result, and refuses oversized regions', async () => {
  const directory = tmpDir();
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ elements: [] })));
  const find = createBuildingLookup(directory, () => {}, request);
  const result = await find.load('first', BOUNDS);
  expect(result).toEqual({ ok: true, data: { type: 'FeatureCollection', features: [] }, trees: [] });
  expect(request).toHaveBeenCalledExactlyOnceWith(ENDPOINTS[0], expect.objectContaining({
    method: 'POST', headers: expect.objectContaining({ 'User-Agent': expect.stringContaining('Drone Path') }),
    body: expect.any(URLSearchParams), redirect: 'error',
  }));
  expect(await find.load('immediate', BOUNDS)).toEqual(result);
  await vi.waitFor(async () => expect((await readdir(directory)).some((name) => name.endsWith('.json'))).toBe(true));
  expect(await createBuildingLookup(directory, () => {}, request).load('second', BOUNDS)).toEqual(result);
  expect(await find.load('large', { ...BOUNDS, maxLat: 50 })).toEqual({ ok: false, reason: 'area' });
  expect(request).toHaveBeenCalledOnce();
});

it('stops at the overall deadline even if the first provider is still stalled', async () => {
  const request = vi.fn<typeof fetch>(() => new Promise(() => {}));
  const log = vi.fn();
  const lookup = createBuildingLookup(tmpDir(), log, request, 50);
  expect(await lookup.load('stalled', BOUNDS)).toEqual({ ok: false, reason: 'unavailable' });
  expect(log).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('replay buildings unavailable: '));
  expect(request).toHaveBeenCalledOnce();
  expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
});

it('times out a stalled provider and succeeds with the next provider', async () => {
  const request = vi.fn<typeof fetch>()
    .mockImplementationOnce(() => new Promise(() => {}))
    .mockResolvedValueOnce(new Response(EMPTY));
  const lookup = createBuildingLookup(tmpDir(), () => {}, request, 1_000, 50);
  expect(await lookup.load('stalled', BOUNDS)).toMatchObject({ ok: true });
  expect(request.mock.calls.map(([url]) => url)).toEqual(ENDPOINTS.slice(0, 2));
  expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
});

it('cancels a stalled body and permits the next explicit request', async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  const request = vi.fn<typeof fetch>()
    .mockImplementationOnce(async () => new Response(new ReadableStream({
      pull() { resolve(); return new Promise(() => {}); },
      cancel() { return new Promise(() => {}); },
    })))
    .mockImplementationOnce(async () => new Response(JSON.stringify({ elements: [] })));
  const log = vi.fn();
  const lookup = createBuildingLookup(tmpDir(), log, request);
  const stalled = lookup.load('first', BOUNDS);
  await promise;
  expect(await lookup.load('concurrent', BOUNDS)).toEqual({ ok: false, reason: 'unavailable' });
  lookup.cancel('first');
  expect(await stalled).toEqual({ ok: false, reason: 'unavailable' });
  expect(log).not.toHaveBeenCalled();
  expect(await lookup.load('second', BOUNDS)).toMatchObject({ ok: true });
  expect(request).toHaveBeenCalledTimes(2);
});

it('tries providers in order with one query and caches a usable fallback result', async () => {
  const directory = tmpDir();
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('error', { status: 503 }))
    .mockResolvedValueOnce(new Response('x'.repeat(4 * 1024 * 1024 + 1)))
    .mockResolvedValueOnce(new Response(EMPTY));
  const lookup = createBuildingLookup(directory, () => {}, request);
  const result = await lookup.load('one', BOUNDS);
  expect(result).toMatchObject({ ok: true });
  expect(request.mock.calls.map(([url, init]) => [url, (init?.body as URLSearchParams).get('data')])).toEqual(
    ENDPOINTS.map((url) => [url, buildingQuery(BOUNDS)]),
  );
  await vi.waitFor(async () => expect((await readdir(directory)).some((name) => name.endsWith('.json'))).toBe(true));
  expect(await createBuildingLookup(directory, () => {}, request).load('two', BOUNDS)).toEqual(result);
  expect(request).toHaveBeenCalledTimes(3);
});

it('reports unavailable and keeps the cache empty when no provider returns usable data', async () => {
  const directory = tmpDir();
  const request = vi.fn<typeof fetch>()
    .mockRejectedValueOnce(new Error('network failure'))
    .mockResolvedValueOnce(new Response('invalid\n[drone-path] forged'))
    .mockResolvedValueOnce(new Response('{"elements":[],"remark":"runtime error: timeout"}'));
  const log = vi.fn();
  const lookup = createBuildingLookup(directory, log, request);
  expect(await lookup.load('one', BOUNDS)).toEqual({ ok: false, reason: 'unavailable' });
  expect(request.mock.calls.map(([url]) => url)).toEqual(ENDPOINTS);
  expect(log).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(
    /^replay buildings unavailable: all building lookup providers failed \(overpass-api\.de: network failure; overpass\.private\.coffee: .+; maps\.mail\.ru: .+\)$/,
  ));
  expect(log.mock.calls[0][0]).not.toMatch(/[\r\n]/);
  expect(await readdir(directory)).toEqual([]);
});

it('reuses a cached result under its query key', async () => {
  const directory = tmpDir();
  const key = createHash('sha256').update(buildingQuery(BOUNDS)).digest('hex');
  await buildingCache(directory).write(key, EMPTY);
  const request = vi.fn<typeof fetch>();
  expect(await createBuildingLookup(directory, () => {}, request).load('one', BOUNDS)).toMatchObject({ ok: true, trees: [] });
  expect(request).not.toHaveBeenCalled();
});
