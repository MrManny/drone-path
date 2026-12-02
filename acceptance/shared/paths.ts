import fs from 'node:fs';
import path from 'node:path';

export function resolveRepoRoot(fromDir: string): string {
  let current = path.resolve(fromDir);
  for (;;) {
    if (
      fs.existsSync(path.join(current, 'package.json')) &&
      fs.existsSync(path.join(current, 'acceptance', 'tsconfig.json'))
    ) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      throw new Error(`could not locate repository root from ${fromDir}`);
    }
    current = parent;
  }
}

export const REPO_ROOT = resolveRepoRoot(import.meta.dirname);
