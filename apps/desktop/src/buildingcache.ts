import { mkdir, open, readdir, readFile, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';

export const BUILDING_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 8;
export const MAX_BUILDING_BYTES = 4 * 1024 * 1024;

export function buildingCache(directory: string, now = Date.now) {
  let writing = false;
  function entry(key: string): string {
    return path.join(directory, `${key}.json`);
  }

  return {
    async read(key: string): Promise<string | null> {
      const file = entry(key);
      try {
        const info = await stat(file);
        if (!info.isFile() || info.size > MAX_BUILDING_BYTES || now() - info.mtimeMs >= BUILDING_CACHE_TTL_MS) return null;
        return await readFile(file, 'utf8');
      } catch {
        return null;
      }
    },
    async write(key: string, data: string): Promise<void> {
      if (writing || Buffer.byteLength(data) > MAX_BUILDING_BYTES) return;
      writing = true;
      const file = entry(key);
      const pending = path.join(directory, 'pending.tmp');
      let ownsPending = false;
      try {
        await mkdir(directory, { recursive: true });
        const oldPending = await stat(pending).catch(() => null);
        if (oldPending && now() - oldPending.mtimeMs >= BUILDING_CACHE_TTL_MS) await unlink(pending);
        const handle = await open(pending, 'wx', 0o600);
        ownsPending = true;
        try {
          await handle.writeFile(data);
        } finally {
          await handle.close();
        }
        const names = await readdir(directory);
        const entries = await Promise.all(names.filter((name) => /^[a-f0-9]{64}\.json$/.test(name)).map(async (name) => {
          const filename = path.join(directory, name);
          const info = await stat(filename);
          return { filename, updated: info.mtimeMs, size: info.size };
        }));
        const previous = entries.filter(({ filename }) => filename !== file).sort((a, b) => b.updated - a.updated);
        await Promise.all(previous.filter(({ updated, size }, index) =>
          size > MAX_BUILDING_BYTES || now() - updated >= BUILDING_CACHE_TTL_MS || index >= MAX_ENTRIES - 1,
        ).map(({ filename }) => unlink(filename)));
        await rename(pending, file);
      } catch {
        if (ownsPending) await unlink(pending).catch(() => {});
      } finally {
        writing = false;
      }
    },
  };
}
