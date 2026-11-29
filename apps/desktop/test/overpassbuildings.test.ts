import { afterEach, expect, it, vi } from 'vitest';
import { readdir } from 'node:fs/promises';
import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';
import { buildingQuery, createBuildingLookup } from '../src/overpassbuildings.js';

const BOUNDS = { minLat: 46, maxLat: 46.01, minLon: 14, maxLon: 14.01 };

afterEach(cleanupTmpDirs);

it('splits both dateline lobes in one query with a bounded element limit', () => {
  const query = buildingQuery({ ...BOUNDS, minLon: 179.99, maxLon: 180.01 });
  expect(query).toContain('(46,179.99,46.01,180)');
  expect(query).toMatch(/\(46,-180,46\.01,-179\.99\d*\)/);
  expect(query).toContain('out geom 5001;');
  expect(query).toContain('relation["type"="multipolygon"]');
});

it('identifies the app in the POST, caches the result, and refuses oversized regions', async () => {
  const directory = tmpDir();
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ elements: [] })));
  const find = createBuildingLookup(directory, request);
  const result = await find.load('first', BOUNDS);
  expect(result).toEqual({ ok: true, data: { type: 'FeatureCollection', features: [] } });
  expect(request).toHaveBeenCalledExactlyOnceWith('https://overpass.private.coffee/api/interpreter', expect.objectContaining({
    method: 'POST', headers: expect.objectContaining({ 'User-Agent': expect.stringContaining('Drone Path') }),
    body: expect.any(URLSearchParams), redirect: 'error',
  }));
  expect(await find.load('immediate', BOUNDS)).toEqual(result);
  await vi.waitFor(async () => expect((await readdir(directory)).some((name) => name.endsWith('.json'))).toBe(true));
  expect(await createBuildingLookup(directory, request).load('second', BOUNDS)).toEqual(result);
  expect(await find.load('large', { ...BOUNDS, maxLat: 50 })).toEqual({ ok: false, reason: 'area' });
  expect(request).toHaveBeenCalledOnce();
});

it('times out a stalled fetch without retrying', async () => {
  const request = vi.fn<typeof fetch>(() => new Promise(() => {}));
  const lookup = createBuildingLookup(tmpDir(), request, 50);
  expect(await lookup.load('stalled', BOUNDS)).toEqual({ ok: false, reason: 'unavailable' });
  expect(request).toHaveBeenCalledOnce();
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
  const lookup = createBuildingLookup(tmpDir(), request);
  const stalled = lookup.load('first', BOUNDS);
  await promise;
  expect(await lookup.load('concurrent', BOUNDS)).toEqual({ ok: false, reason: 'unavailable' });
  lookup.cancel('first');
  expect(await stalled).toEqual({ ok: false, reason: 'unavailable' });
  expect(await lookup.load('second', BOUNDS)).toMatchObject({ ok: true });
  expect(request).toHaveBeenCalledTimes(2);
});

it('rejects provider failure and oversize bodies without caching', async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response('error', { status: 503 }))
    .mockResolvedValueOnce(new Response('x'.repeat(4 * 1024 * 1024 + 1)))
    .mockResolvedValueOnce(new Response('{"elements":[]}'));
  const lookup = createBuildingLookup(tmpDir(), request);
  expect(await lookup.load('one', BOUNDS)).toEqual({ ok: false, reason: 'unavailable' });
  expect(await lookup.load('two', BOUNDS)).toEqual({ ok: false, reason: 'unavailable' });
  expect(await lookup.load('three', BOUNDS)).toMatchObject({ ok: true });
  expect(request).toHaveBeenCalledTimes(3);
});
