import fs from 'node:fs';
import path from 'node:path';

import { assertNotArchiveFiles, canonicalizePath } from 'drone-path-archive/output-guard';
import { containsPath } from 'drone-path-core/path-containment';
import { foldPathCase } from 'drone-path-core/paths';

export { canonicalizePath };

export function resolveAllowedRoots(roots?: readonly string[]): string[] {
  if (!roots || roots.length === 0) {
    throw new Error('at least one allowed root directory is required (pass --allow-root <dir>)');
  }
  const candidates = roots;
  const resolved: string[] = [];
  const seen = new Set<string>();

  for (const root of candidates) {
    if (typeof root !== 'string' || root.trim() === '') {
      throw new Error('allowed root must not be empty');
    }
    if (root.includes('\0')) {
      throw new Error('allowed root contains null byte');
    }
    const canonical = canonicalizePath(root);
    try {
      const stat = fs.statSync(canonical);
      if (!stat.isDirectory()) {
        throw new Error(`allowed root is not a directory: ${root}`);
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException | null)?.code !== 'ENOENT') {
        throw err;
      }
      // Offline external drives or temporarily disconnected folders may not be
      // mounted when the MCP server starts; canonicalizePath already resolved
      // all existing ancestors and symlinks so offline archive queries stay scoped.
    }
    const key = foldPathCase(canonical);
    if (!seen.has(key)) {
      seen.add(key);
      resolved.push(canonical);
    }
  }

  return resolved;
}

/** The allowed root that contains `canonicalTarget` or is the target itself, if any. */
export function findAllowedRoot(
  canonicalTarget: string,
  allowedRoots: readonly string[],
): string | undefined {
  return allowedRoots.find((root) =>
    containsPath(root, canonicalTarget, { platform: process.platform, includeRoot: true }),
  );
}

export function isPathInAllowedRoots(
  targetPath: string,
  allowedRoots: readonly string[],
): boolean {
  try {
    const canonical = canonicalizePath(targetPath);
    return findAllowedRoot(canonical, allowedRoots) !== undefined;
  } catch {
    return false;
  }
}

/**
 * Returns an `isPathInAllowedRoots` predicate for one batch of paths that caches decisions per
 * path and canonical directories per parent, so rows sharing a clip or folder resolve it once.
 */
export function createAllowedRootsFilter(
  allowedRoots: readonly string[],
): (targetPath: string) => boolean {
  const decisions = new Map<string, boolean>();
  const directories = new Map<string, string | null>();

  const canonicalDirectory = (dir: string): string | null => {
    let canonical = directories.get(dir);
    if (canonical === undefined) {
      try {
        canonical = canonicalizePath(dir);
      } catch {
        canonical = null;
      }
      directories.set(dir, canonical);
    }
    return canonical;
  };

  const decide = (targetPath: string): boolean => {
    const base = path.basename(targetPath);
    if (
      !path.isAbsolute(targetPath) ||
      targetPath.includes('\0') ||
      base === '' ||
      base === '.' ||
      base === '..'
    ) {
      return isPathInAllowedRoots(targetPath, allowedRoots);
    }
    const dir = canonicalDirectory(path.dirname(targetPath));
    if (dir === null) return false;
    const leaf = path.join(dir, base);
    let canonical: string;
    try {
      const stat = fs.lstatSync(leaf);
      if (stat.isSymbolicLink()) return isPathInAllowedRoots(targetPath, allowedRoots);
      canonical = fs.realpathSync(leaf);
    } catch (err) {
      if ((err as NodeJS.ErrnoException | null)?.code !== 'ENOENT') return false;
      canonical = leaf;
    }
    return findAllowedRoot(canonical, allowedRoots) !== undefined;
  };

  return (targetPath) => {
    let allowed = decisions.get(targetPath);
    if (allowed === undefined) {
      allowed = decide(targetPath);
      decisions.set(targetPath, allowed);
    }
    return allowed;
  };
}

export function assertPathInAllowedRoots(
  targetPath: string,
  allowedRoots: readonly string[],
): string {
  const canonical = canonicalizePath(targetPath);
  if (findAllowedRoot(canonical, allowedRoots) === undefined) {
    throw new Error(`path is outside allowed roots: ${targetPath}`);
  }
  return canonical;
}

/**
 * Verifies that `targetPath` is inside an allowed root AND that the containing
 * allowed root currently exists as a directory on disk, so writes never create
 * phantom folders under an unmounted external drive mount point.
 */
export function assertWritablePathInAllowedRoots(
  targetPath: string,
  allowedRoots: readonly string[],
): string {
  const canonical = canonicalizePath(targetPath);
  const root = findAllowedRoot(canonical, allowedRoots);
  if (root === undefined) {
    throw new Error(`path is outside allowed roots: ${targetPath}`);
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(root);
  } catch (err) {
    throw new Error(`allowed root is currently offline or unavailable for writing: ${root}`, {
      cause: err,
    });
  }
  if (!stat.isDirectory()) {
    throw new Error(`allowed root is not a directory: ${root}`);
  }
  return canonical;
}

export function assertNotArchiveDb(outputPath: string, archiveDb: string): void {
  assertNotArchiveFiles(outputPath, archiveDb, 'output path cannot overwrite the archive database');
}
