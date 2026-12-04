import fs from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';
import {
  assertNotArchiveFiles,
  assertNotProtectedPath,
  canonicalizePath,
  isSamePath,
} from '../src/output-guard.js';

afterEach(cleanupTmpDirs);

function archive() {
  const dir = tmpDir();
  const db = path.join(dir, 'archive.sqlite');
  fs.writeFileSync(db, 'sqlite');
  return { dir, db };
}

describe('canonicalizePath', () => {
  it('resolves future descendants under the canonical existing ancestor', () => {
    const dir = tmpDir();
    expect(canonicalizePath(path.join(dir, 'a', '..', 'b', 'out.csv')))
      .toBe(path.join(fs.realpathSync(dir), 'b', 'out.csv'));
  });

  it('follows dangling symlinks to their eventual target', () => {
    const dir = tmpDir();
    const link = path.join(dir, 'link');
    fs.symlinkSync(path.join(dir, 'missing.txt'), link, 'file');
    expect(canonicalizePath(link)).toBe(path.join(fs.realpathSync(dir), 'missing.txt'));
  });

  it('rejects empty and null-byte paths', () => {
    expect(() => canonicalizePath('')).toThrow('path must not be empty');
    expect(() => canonicalizePath('a\0b')).toThrow('path contains null byte');
  });
});

describe('isSamePath', () => {
  it('matches relative spellings, hard links, and nothing else', () => {
    const { dir, db } = archive();
    const hardLink = path.join(dir, 'hard.sqlite');
    fs.linkSync(db, hardLink);
    expect(isSamePath(path.join(dir, '.', 'archive.sqlite'), db)).toBe(true);
    expect(isSamePath(hardLink, db)).toBe(true);
    expect(isSamePath(path.join(dir, 'other.sqlite'), db)).toBe(false);
  });
});

describe('assertNotArchiveFiles', () => {
  it.for(['', '-wal', '-shm', '-journal'])('rejects the archive database file %j', (suffix) => {
    const { db } = archive();
    expect(() => assertNotArchiveFiles(`${db}${suffix}`, db))
      .toThrow('export file cannot overwrite the archive database');
  });

  it('rejects a symlink to a not-yet-created sidecar and uses a custom message', () => {
    const { dir, db } = archive();
    const link = path.join(dir, 'export.html');
    fs.symlinkSync(`${db}-wal`, link, 'file');
    expect(() => assertNotArchiveFiles(link, db, 'custom message')).toThrow('custom message');
  });

  it('allows unrelated outputs next to the archive', () => {
    const { dir, db } = archive();
    expect(() => assertNotArchiveFiles(path.join(dir, 'archive.sqlite-wal.html'), db)).not.toThrow();
  });
});

describe('assertNotProtectedPath', () => {
  it('rejects any listed path with the given message', () => {
    const { dir, db } = archive();
    const video = path.join(dir, 'clip.mp4');
    expect(() => assertNotProtectedPath(video, [db, video], 'protected')).toThrow('protected');
    expect(() => assertNotProtectedPath(path.join(dir, 'out.ndjson'), [db, video], 'protected')).not.toThrow();
  });
});
