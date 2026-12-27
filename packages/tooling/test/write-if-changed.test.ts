import fs from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { writeFileIfChanged } from '../src/write-if-changed.js';
import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';

afterEach(cleanupTmpDirs);

describe('writeFileIfChanged', () => {
  it('creates missing parent directories and writes the file', () => {
    const file = path.join(tmpDir(), 'nested', 'dir', 'out.ts');
    writeFileIfChanged(file, 'export {};\n');
    expect(fs.readFileSync(file, 'utf8')).toBe('export {};\n');
  });

  it('writes empty content when the file is missing', () => {
    const file = path.join(tmpDir(), 'empty.ts');
    writeFileIfChanged(file, '');
    expect(fs.readFileSync(file, 'utf8')).toBe('');
  });

  it('leaves an unchanged file untouched', () => {
    const file = path.join(tmpDir(), 'out.ts');
    fs.writeFileSync(file, 'same\n');
    const past = new Date('2020-01-01T00:00:00Z');
    fs.utimesSync(file, past, past);
    writeFileIfChanged(file, 'same\n');
    expect(fs.statSync(file).mtimeMs).toBe(past.getTime());
  });

  it('rewrites a file whose content differs', () => {
    const file = path.join(tmpDir(), 'out.ts');
    fs.writeFileSync(file, 'old\n');
    writeFileIfChanged(file, 'new\n');
    expect(fs.readFileSync(file, 'utf8')).toBe('new\n');
  });
});
