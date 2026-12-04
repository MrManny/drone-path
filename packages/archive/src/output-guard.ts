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

/**
 * Resolves a path by canonicalizing its deepest existing ancestor via realpath
 * (following symlinks, including dangling symlinks) and reattaching remaining
 * non-existent segments so boundary checks defeat `..` and symlink escapes.
 */
export function canonicalizePath(
  targetPath: string,
  depth = 0,
  seen = new Set<string>(),
): string {
  if (typeof targetPath !== 'string' || targetPath.trim() === '') {
    throw new Error('path must not be empty');
  }
  if (targetPath.includes('\0')) {
    throw new Error('path contains null byte');
  }

  const absolute = path.resolve(targetPath);
  const pending: string[] = [];
  let current = absolute;

  for (;;) {
    try {
      const stat = fs.lstatSync(current);
      try {
        const real = fs.realpathSync(current);
        return pending.length > 0 ? path.join(real, ...pending) : real;
      } catch (err) {
        if (!isErrno(err, 'ENOENT') || !stat.isSymbolicLink()) {
          throw err;
        }
        if (depth >= MAX_SYMLINK_DEPTH || seen.has(current)) {
          throw new Error(`symlink loop detected while resolving path: ${targetPath}`, {
            cause: err,
          });
        }
        seen.add(current);
        const linkTarget = fs.readlinkSync(current);
        const resolvedTarget = path.resolve(path.dirname(current), linkTarget);
        const canonicalTarget = canonicalizePath(resolvedTarget, depth + 1, seen);
        return pending.length > 0 ? path.join(canonicalTarget, ...pending) : canonicalTarget;
      }
    } catch (err) {
      if (!isErrno(err, 'ENOENT')) {
        throw err;
      }
      const parent = path.dirname(current);
      if (parent === current) {
        return pending.length > 0 ? path.join(current, ...pending) : current;
      }
      pending.unshift(path.basename(current));
      current = parent;
    }
  }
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
  assertNotProtectedPath(
    outputPath,
    SQLITE_SIDECAR_SUFFIXES.map((suffix) => `${archiveDb}${suffix}`),
    message,
  );
}
