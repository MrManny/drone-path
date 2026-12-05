import fs from 'node:fs';
import path from 'node:path';

import { REPO_ROOT } from '../shared/paths.js';

const CATALOG_DIR = path.join(REPO_ROOT, 'apps', 'desktop', 'shared', 'desktop-i18n', 'catalogs');

type Catalog = Record<string, unknown>;

let catalogs: Map<string, Catalog> | null = null;

function loadCatalogs(): Map<string, Catalog> {
  catalogs ??= new Map(
    fs.readdirSync(CATALOG_DIR)
      .filter((name) => name.endsWith('.json'))
      .map((name) => [
        path.basename(name, '.json'),
        JSON.parse(fs.readFileSync(path.join(CATALOG_DIR, name), 'utf8')) as Catalog,
      ]),
  );
  return catalogs;
}

/** Every shipped translation of a catalog message, so locators match whichever language is active. */
export function anyTranslationOf(key: string): RegExp {
  const texts = new Set<string>();
  for (const [locale, catalog] of loadCatalogs()) {
    const text = catalog[key];
    if (typeof text !== 'string') throw new Error(`catalog '${locale}' has no message '${key}'`);
    texts.add(text);
  }
  const alternatives = [...texts].map((text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`^(?:${alternatives.join('|')})$`);
}

/** The shipped locale whose name, in English or in its own language (as Settings lists it), is `name`. */
export function localeNamed(name: string): string {
  for (const locale of loadCatalogs().keys()) {
    const names = [locale, 'en'].map((inLocale) => new Intl.DisplayNames(inLocale, { type: 'language' }).of(locale));
    if (names.includes(name)) return locale;
  }
  throw new Error(`Drone Path Desktop ships no language named '${name}'`);
}
