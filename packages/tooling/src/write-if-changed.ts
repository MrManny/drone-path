import fs from 'node:fs';
import path from 'node:path';

/** Writes `content` to `file` only when it differs, so unchanged outputs keep their mtime. */
export function writeFileIfChanged(file: string, content: string): void {
  const existing = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  if (existing === content) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}
