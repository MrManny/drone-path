import { randomUUID } from 'node:crypto';
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const BUILDING_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 8;
const ORPHAN_AGE_MS = 60_000;
const TEMP_FILE = /^pending(?:-[a-f0-9-]{36})?\.tmp$/;
const CACHE_FILE = /^[a-f0-9]{64}\.json$/;
export const MAX_BUILDING_BYTES = 8 * 1024 * 1024;

export function buildingCache(directory: string, now = Date.now) {
  let writing = false;
  function entry(key: string): string {
    return path.join(directory, `${key}.json`);
  }

  return {
    async read(key: string): Promise<{ body: string; expires: number } | null> {
      const file = entry(key);
      try {
        const info = await stat(file);
        if (!info.isFile() || info.size > MAX_BUILDING_BYTES || now() - info.mtimeMs >= BUILDING_CACHE_TTL_MS) return null;
        return { body: await readFile(file, 'utf8'), expires: info.mtimeMs + BUILDING_CACHE_TTL_MS };
      } catch {
        return null;
      }
    },
    async write(key: string, data: string): Promise<void> {
      if (writing || Buffer.byteLength(data) > MAX_BUILDING_BYTES) return;
      writing = true;
      const file = entry(key);
      const pending = path.join(directory, `pending-${randomUUID()}.tmp`);
      try {
        await mkdir(directory, { recursive: true });
        const names = await readdir(directory);
        const entries = await Promise.all(names.filter((name) => CACHE_FILE.test(name) || TEMP_FILE.test(name)).map(async (name) => {
          const filename = path.join(directory, name);
          const info = await stat(filename).catch(() => null);
          if (!info?.isFile()) return null;
          if (TEMP_FILE.test(name)) {
            if (now() - info.mtimeMs >= ORPHAN_AGE_MS) await unlink(filename).catch(() => {});
            return null;
          }
          return { filename, updated: info.mtimeMs, size: info.size };
        }));
        const previous = entries.filter((candidate) => candidate !== null).filter(({ filename }) => filename !== file)
          .sort((a, b) => b.updated - a.updated);
        await Promise.all(previous.filter(({ updated, size }, index) =>
          size > MAX_BUILDING_BYTES || now() - updated >= BUILDING_CACHE_TTL_MS || index >= MAX_ENTRIES - 1,
        ).map(({ filename }) => unlink(filename).catch(() => {})));
        await writeFile(pending, data, { mode: 0o600, flag: 'wx' });
        await rename(pending, file);
      } catch {
        await unlink(pending).catch(() => {});
      } finally {
        writing = false;
      }
    },
  };
}
