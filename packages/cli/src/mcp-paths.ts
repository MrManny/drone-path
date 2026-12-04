import fs from 'node:fs';
import path from 'node:path';

import { assertNotArchiveFiles, canonicalizePath } from 'drone-path-archive/output-guard';

export { canonicalizePath };

function pathKey(filePath: string): string {
  return process.platform === 'win32' ? filePath.toLowerCase() : filePath;
}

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
    const absolute = path.resolve(root);
    let canonical: string;
    try {
      canonical = fs.realpathSync(absolute);
    } catch (err) {
      throw new Error(`allowed root does not exist: ${root}`, { cause: err });
    }
    if (!fs.statSync(canonical).isDirectory()) {
      throw new Error(`allowed root is not a directory: ${root}`);
    }
    const key = pathKey(canonical);
    if (!seen.has(key)) {
      seen.add(key);
      resolved.push(canonical);
    }
  }

  return resolved;
}

export function isPathWithinRoot(canonicalTarget: string, canonicalRoot: string): boolean {
  const rel = path.relative(pathKey(canonicalRoot), pathKey(canonicalTarget));
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

export function isPathInAllowedRoots(
  targetPath: string,
  allowedRoots: readonly string[],
): boolean {
  try {
    const canonical = canonicalizePath(targetPath);
    return allowedRoots.some((root) => isPathWithinRoot(canonical, root));
  } catch {
    return false;
  }
}

export function assertPathInAllowedRoots(
  targetPath: string,
  allowedRoots: readonly string[],
): string {
  const canonical = canonicalizePath(targetPath);
  if (!allowedRoots.some((root) => isPathWithinRoot(canonical, root))) {
    throw new Error(`path is outside allowed roots: ${targetPath}`);
  }
  return canonical;
}

export function assertNotArchiveDb(outputPath: string, archiveDb: string): void {
  assertNotArchiveFiles(outputPath, archiveDb, 'output path cannot overwrite the archive database');
}
