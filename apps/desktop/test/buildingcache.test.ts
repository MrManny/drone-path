import { readdir, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';
import { buildingCache } from '../src/buildingcache.js';

afterEach(cleanupTmpDirs);

it('reuses fresh persisted data and evicts expired and excess entries', async () => {
  const root = tmpDir();
  const cache = buildingCache(root);
  const key = '0'.repeat(64);
  await cache.write(key, 'first');
  expect(await buildingCache(root).read(key)).toMatchObject({ body: 'first' });
  const previous = new Date(Date.now() - 25 * 60 * 60 * 1000);
  await utimes(path.join(root, `${key}.json`), previous, previous);
  expect(await cache.read(key)).toBeNull();
  for (let i = 1; i < 12; i++) await cache.write(i.toString(16).repeat(64), 'fresh');
  const entries = await readdir(root);
  expect(entries).toHaveLength(8);
  expect(entries).not.toContain(`${key}.json`);
});

it('writes after a restart even with recent abandoned temp files and cleans old ones', async () => {
  const root = tmpDir();
  const legacy = 'pending.tmp';
  const orphan = 'pending-a5c9eab7-5061-4fb9-a7c6-a7b8f85a0a77.tmp';
  const active = 'pending-44a25de2-6d30-4c1d-80b1-1d7e99d60401.tmp';
  for (const filename of [legacy, orphan, active]) await writeFile(path.join(root, filename), 'partial');
  const old = new Date(Date.now() - 90_000);
  await utimes(path.join(root, orphan), old, old);
  const key = '1'.repeat(64);
  await buildingCache(root).write(key, 'fresh');
  expect(await buildingCache(root).read(key)).toMatchObject({ body: 'fresh' });
  expect(await readdir(root)).toEqual(expect.arrayContaining([legacy, active, `${key}.json`]));
  expect(await readdir(root)).not.toContain(orphan);
});
