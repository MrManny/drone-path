import fs from 'node:fs';
import path from 'node:path';

const MAX_SYMLINK_DEPTH = 40;
const SQLITE_SIDECAR_SUFFIXES = ['', '-wal', '-shm', '-journal'] as const;

function pathKey(filePath: string): string {
  return process.platform === 'win32' ? filePath.toLowerCase() : filePath;
}

function isErrno(error: unknown, code: string): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === code;
}

// Joins without path.join so `..` is not collapsed before the symlinks before it are followed.
function joinUnnormalized(base: string, relative: string): string {
  return base.endsWith(path.sep) ? `${base}${relative}` : `${base}${path.sep}${relative}`;
}

function unnormalizedAbsolute(targetPath: string): string {
  if (path.isAbsolute(targetPath)) return targetPath;
  if (process.platform === 'win32' && /^[a-z]:/iu.test(targetPath)) return path.resolve(targetPath);
  return joinUnnormalized(process.cwd(), targetPath);
}

function resolveSegments(targetPath: string, followed: { count: number }): string {
  const absolute = unnormalizedAbsolute(targetPath);
  const root = path.parse(absolute).root;
  const segments = absolute.slice(root.length).split(/[\\/]+/u);
  let current = root;

  for (const [index, segment] of segments.entries()) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      current = path.dirname(current);
      continue;
    }
    const next = path.join(current, segment);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(next);
    } catch (err) {
      if (!isErrno(err, 'ENOENT')) throw err;
      return path.join(next, ...segments.slice(index + 1));
    }
    if (!stat.isSymbolicLink()) {
      current = fs.realpathSync(next);
      continue;
    }
    if (++followed.count > MAX_SYMLINK_DEPTH) {
      throw new Error(`symlink loop detected while resolving path: ${targetPath}`);
    }
    const linkTarget = fs.readlinkSync(next);
    current = resolveSegments(
      path.isAbsolute(linkTarget) ? linkTarget : joinUnnormalized(current, linkTarget),
      followed,
    );
  }
  return current;
}

/**
 * Resolves a path the way the kernel would: each existing segment is followed
 * through symlinks (including dangling ones) before any later `..` applies, and
 * the remaining non-existent segments are reattached, so boundary checks defeat
 * `..` and symlink escapes.
 */
export function canonicalizePath(targetPath: string): string {
  if (typeof targetPath !== 'string' || targetPath.trim() === '') {
    throw new Error('path must not be empty');
  }
  if (targetPath.includes('\0')) {
    throw new Error('path contains null byte');
  }
  return resolveSegments(targetPath, { count: 0 });
}

function sameInode(a: string, b: string): boolean {
  if (!fs.existsSync(a) || !fs.existsSync(b)) return false;
  const statA = fs.statSync(a, { bigint: true });
  const statB = fs.statSync(b, { bigint: true });
  return statA.dev === statB.dev && statA.ino === statB.ino;
}

/** True when both paths name the same file: canonical path match (case-folded on Windows) or same dev/ino. */
export function isSamePath(a: string, b: string): boolean {
  const canonicalA = canonicalizePath(a);
  const canonicalB = canonicalizePath(b);
  if (pathKey(canonicalA) === pathKey(canonicalB)) return true;
  return sameInode(canonicalA, canonicalB);
}

export function assertNotProtectedPath(
  outputPath: string,
  protectedPaths: readonly string[],
  message: string,
): void {
  if (protectedPaths.some((target) => isSamePath(outputPath, target))) {
    throw new Error(message);
  }
}

/** Rejects an output path that names the archive database or one of its SQLite sidecars. */
export function assertNotArchiveFiles(
  outputPath: string,
  archiveDb: string,
  message = 'export file cannot overwrite the archive database',
): void {
  // SQLite names the sidecars after the symlink-resolved database path.
  const databases = [archiveDb, canonicalizePath(archiveDb)];
  assertNotProtectedPath(
    outputPath,
    databases.flatMap((db) => SQLITE_SIDECAR_SUFFIXES.map((suffix) => `${db}${suffix}`)),
    message,
  );
}
