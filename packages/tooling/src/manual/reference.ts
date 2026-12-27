import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runToolMain } from 'drone-path-core/errors';
import { writeFileIfChanged } from '../write-if-changed.js';
import { generateCliReference } from './cliref.js';

import { referenceCopy } from './reference-copy.js';
import type { ReferenceLocale } from './cliref.js';

function writeReference(file: string, locale?: ReferenceLocale): void {
  writeFileIfChanged(file, generateCliReference(locale));
}

function main(): void {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
  const file = path.join(root, 'docs', 'user', 'cli-reference.md');
  writeReference(file);
  for (const locale of Object.keys(referenceCopy) as ReferenceLocale[]) {
    writeReference(path.join(path.dirname(file), locale, 'cli-reference.md'), locale);
  }
  process.stderr.write(`[drone-path] manual: wrote ${path.relative(root, file)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void runToolMain(main);
}
