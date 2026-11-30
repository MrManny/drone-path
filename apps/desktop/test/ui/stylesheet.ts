import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const desktopStyles = readFileSync(resolve(import.meta.dirname, '../../ui/app/globals.css'), 'utf8');

export function mountDesktopStyles(): HTMLStyleElement {
  const stylesheet = document.createElement('style');
  stylesheet.textContent = desktopStyles;
  document.head.append(stylesheet);
  return stylesheet;
}
