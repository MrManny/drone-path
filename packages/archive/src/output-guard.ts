import fs from 'node:fs';
import path from 'node:path';

import { foldPathCase } from 'drone-path-core/paths';

import { SQLITE_SIDECAR_SUFFIXES } from './paths.js';

const MAX_SYMLINK_DEPTH = 40;
const ARCHIVE_FILE_SUFFIXES = ['', ...SQLITE_SIDECAR_SUFFIXES] as const;

function isErrno(error: unknown, code: string): boolean {
  return (error as NodeJS.ErrnoException | null)?.code === code;
}

function isExistingNonDirectory(targetPath: string): boolean {
  try {
    return !fs.statSync(targetPath).isDirectory();
  } catch {
    return false;
  }
}

function notDirectoryError(targetPath: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`ENOTDIR: not a directory, lstat '${targetPath}'`), {
    code: 'ENOTDIR',
    syscall: 'lstat',
    path: targetPath,
  });
}

// Joins without path.join so `..` is not collapsed before the symlinks before it are followed.
function joinUnnormalized(base: string, relative: string): string {
  return base.endsWith(path.sep) ? `${base}${relative}` : `${base}${path.sep}${relative}`;
}

// Windows normalizes `..` lexically before resolving links; POSIX kernels do not.
function absoluteForResolution(targetPath: string): string {
  if (process.platform === 'win32') return path.resolve(targetPath);
  return path.isAbsolute(targetPath) ? targetPath : joinUnnormalized(process.cwd(), targetPath);
}

function resolveSegments(targetPath: string, followed: { count: number }): string {
  const absolute = absoluteForResolution(targetPath);
  const root = path.parse(absolute).root;
  const segments = absolute.slice(root.length).split(process.platform === 'win32' ? /[\\/]+/u : /\/+/u);
  let current = root;

  for (const segment of segments) {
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
      // Windows maps probing beneath a regular file (ERROR_PATH_NOT_FOUND) to
      // ENOENT rather than POSIX ENOTDIR; reject existing non-directory parents uniformly.
      if (isExistingNonDirectory(current)) {
        throw notDirectoryError(next);
      }
      // A missing directory would be created by a recursive mkdir, so keep walking past it.
      current = next;
      continue;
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
 * Resolves a path the way the OS would when writing it (after a recursive mkdir):
 * existing segments are followed through symlinks (including dangling ones) and
 * missing ones are kept, so boundary checks defeat `..` and symlink escapes.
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
  if (foldPathCase(canonicalA) === foldPathCase(canonicalB)) return true;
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
    databases.flatMap((db) => ARCHIVE_FILE_SUFFIXES.map((suffix) => `${db}${suffix}`)),
    message,
  );
}
