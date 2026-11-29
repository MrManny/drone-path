import { readdir, utimes } from 'node:fs/promises';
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
  expect(await buildingCache(root).read(key)).toBe('first');
  const previous = new Date(Date.now() - 25 * 60 * 60 * 1000);
  await utimes(path.join(root, `${key}.json`), previous, previous);
  expect(await cache.read(key)).toBeNull();
  for (let i = 1; i < 12; i++) await cache.write(i.toString(16).repeat(64), 'fresh');
  const entries = await readdir(root);
  expect(entries).toHaveLength(8);
  expect(entries).not.toContain(`${key}.json`);
});
