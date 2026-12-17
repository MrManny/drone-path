// Pure string rules with no `node:path` dependency, so the desktop renderer can share them.

export interface PathContainmentOptions {
  /** `'win32'` applies Windows separators, drive/UNC prefixes and case folding; anything else applies POSIX rules. */
  platform: string;
  /** Whether `root` itself counts as contained (default `false`). */
  includeRoot?: boolean;
}

interface LexicalPath {
  prefix: string;
  absolute: boolean;
  segments: string[];
}

const UNC_PREFIX = /^\\\\[^\\]+\\[^\\]+/;
const DRIVE_PREFIX = /^[a-z]:/;

function parsePath(p: string, win: boolean): LexicalPath {
  let rest = win ? p.replaceAll('/', '\\').toLowerCase() : p;
  const sep = win ? '\\' : '/';
  let prefix = '';
  if (win) {
    prefix = UNC_PREFIX.exec(rest)?.[0] ?? DRIVE_PREFIX.exec(rest)?.[0] ?? '';
    rest = rest.slice(prefix.length);
  }
  const absolute = prefix.startsWith('\\\\') || rest.startsWith(sep);
  const segments: string[] = [];
  for (const segment of rest.split(sep)) {
    if (segment === '' || segment === '.') continue;
    if (segment !== '..') segments.push(segment);
    else if (segments.length > 0 && segments.at(-1) !== '..') segments.pop();
    else if (!absolute) segments.push(segment);
  }
  return { prefix, absolute, segments };
}

/**
 * True when `filePath` lies below `root` (or is `root` itself with `includeRoot`), comparing
 * lexically normalized paths: separators, `.`/`..` segments and trailing separators, plus case on
 * Windows. Inputs are not resolved against a working directory, so callers pass absolute paths.
 */
export function containsPath(
  root: string,
  filePath: string,
  { platform, includeRoot = false }: PathContainmentOptions,
): boolean {
  const win = platform === 'win32';
  const r = parsePath(root, win);
  const f = parsePath(filePath, win);
  if (r.prefix !== f.prefix || r.absolute !== f.absolute) return false;
  if (f.segments.length < r.segments.length) return false;
  if (f.segments.length === r.segments.length && !includeRoot) return false;
  return r.segments.every((segment, i) => segment === f.segments[i]);
}

/** The path rules (`'win32'` or `'posix'`) an absolute path is spelled in, from its drive or UNC prefix. */
export function absolutePathPlatform(absolutePath: string): 'win32' | 'posix' {
  return /^[a-zA-Z]:[\\/]/.test(absolutePath) || /^[\\/]{2}[^\\/]/.test(absolutePath) ? 'win32' : 'posix';
}
