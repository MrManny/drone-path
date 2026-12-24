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

  it('applies `..` after a directory symlink the way the OS does', () => {
    const dir = tmpDir();
    fs.mkdirSync(path.join(dir, 'a', 'inner'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'b'));
    fs.symlinkSync(path.join(dir, 'a', 'inner'), path.join(dir, 'b', 'link'), 'junction');
    const parentOfLink = process.platform === 'win32' ? 'b' : 'a';
    expect(canonicalizePath(path.join(dir, 'b', 'link') + `${path.sep}..${path.sep}out.csv`))
      .toBe(path.join(fs.realpathSync(dir), parentOfLink, 'out.csv'));
  });

  it('follows symlinks reached through `..` after a missing directory', () => {
    const dir = tmpDir();
    fs.mkdirSync(path.join(dir, 'outside'));
    fs.symlinkSync(path.join(dir, 'outside'), path.join(dir, 'link'), 'junction');
    const target = [dir, 'missing', '..', 'link', 'out.csv'].join(path.sep);
    expect(canonicalizePath(target)).toBe(path.join(fs.realpathSync(dir), 'outside', 'out.csv'));
  });

  it('keeps a backslash in a POSIX file name', () => {
    const dir = tmpDir();
    expect(canonicalizePath(path.join(dir, 'a\\b.sqlite')))
      .toBe(path.join(fs.realpathSync(dir), 'a\\b.sqlite'));
  });

  it('rejects symlink loops', () => {
    const dir = tmpDir();
    fs.symlinkSync(path.join(dir, 'loop-b'), path.join(dir, 'loop-a'), 'file');
    fs.symlinkSync(path.join(dir, 'loop-a'), path.join(dir, 'loop-b'), 'file');
    expect(() => canonicalizePath(path.join(dir, 'loop-a'))).toThrow('symlink loop detected');
  });

  it('rejects empty and null-byte paths', () => {
    expect(() => canonicalizePath('')).toThrow('path must not be empty');
    expect(() => canonicalizePath('a\0b')).toThrow('path contains null byte');
  });

  it('rejects descendants of an existing regular file with ENOTDIR across platforms', () => {
    const dir = tmpDir();
    const file = path.join(dir, 'file.txt');
    const link = path.join(dir, 'link.txt');
    fs.writeFileSync(file, 'data');
    fs.symlinkSync(file, link, 'file');

    for (const candidate of [
      path.join(file, 'child'),
      path.join(file, 'nested', 'child'),
      path.join(link, 'child'),
    ]) {
      expect(() => canonicalizePath(candidate)).toThrow(expect.objectContaining({ code: 'ENOTDIR' }));
    }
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

  it.for(['', '-wal'])('rejects %j reached through `..` after a directory symlink', (suffix) => {
    const dir = tmpDir();
    fs.mkdirSync(path.join(dir, 'a', 'inner'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'b'));
    const db = path.join(dir, process.platform === 'win32' ? 'b' : 'a', 'archive.sqlite');
    fs.writeFileSync(db, 'sqlite');
    fs.symlinkSync(path.join(dir, 'a', 'inner'), path.join(dir, 'b', 'link'), 'junction');
    const output = path.join(dir, 'b', 'link') + `${path.sep}..${path.sep}archive.sqlite${suffix}`;
    expect(() => assertNotArchiveFiles(output, db)).toThrow('cannot overwrite the archive database');
  });

  it('protects the sidecars of the database a symlinked archive path points to', () => {
    const { dir, db } = archive();
    const link = path.join(dir, 'link.sqlite');
    fs.symlinkSync(db, link, 'file');
    expect(() => assertNotArchiveFiles(`${db}-wal`, link)).toThrow('cannot overwrite the archive database');
    expect(() => assertNotArchiveFiles(`${link}-wal`, link)).toThrow('cannot overwrite the archive database');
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
