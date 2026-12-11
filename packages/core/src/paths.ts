import path from 'node:path';

function pathApi(platform: NodeJS.Platform): path.PlatformPath {
  return platform === 'win32' ? path.win32 : path.posix;
}

/** Applies the platform's case rule while preserving path spelling and segments. */
export function foldPathCase(
  filePath: string,
  platform: NodeJS.Platform = process.platform,
): string {
  return platform === 'win32' ? filePath.toLowerCase() : filePath;
}

/** Comparable identity of a path: resolved, and case-folded on Windows. */
export function pathKey(
  p: string,
  platform: NodeJS.Platform = process.platform,
): string {
  return foldPathCase(pathApi(platform).resolve(p), platform);
}

export function samePath(
  a: string,
  b: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  return pathKey(a, platform) === pathKey(b, platform);
}

/** True when `filePath` lies strictly below `root` (the root itself does not count). */
export function isWithinRoot(
  root: string,
  filePath: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  const api = pathApi(platform);
  const rel = api.relative(pathKey(root, platform), pathKey(filePath, platform));
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${api.sep}`) && !api.isAbsolute(rel);
}
