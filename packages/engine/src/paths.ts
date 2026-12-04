import os from 'node:os';
import path from 'node:path';

export { pathKey, samePath } from 'drone-path-core/paths';

export function uniquePath(
  dir: string,
  stem: string,
  ext: string,
  isTaken: (candidate: string) => boolean,
): string {
  for (let n = 1; ; n++) {
    const name = n === 1 ? `${stem}${ext}` : `${stem}-${n}${ext}`;
    const candidate = path.join(dir, name);
    if (!isTaken(candidate)) return candidate;
  }
}

export function userDataDir(): string {
  const base = process.env['LOCALAPPDATA'] ?? path.join(os.homedir(), '.cache');
  return path.join(base, 'drone-path');
}
