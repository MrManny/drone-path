import {
  DEFAULT_LOCALE,
  createTranslator,
  fixed,
  isLocale,
  languageName,
  resolveLocale,
  tEnglish,
} from './core.js';
import type { Catalog, LanguageSettings, Locale, Translate } from './core.js';
import { catalogs } from './generated/catalogs.js';

export { DEFAULT_LOCALE, fixed, isLocale, languageName, resolveLocale };
export type { LanguageSettings, Locale, Translate };

const messages: Readonly<Record<Locale, Catalog>> = catalogs;

const translatorCache = new Map<Locale, Translate>([[DEFAULT_LOCALE, tEnglish]]);

export function translator(locale: Locale): Translate {
  const cached = translatorCache.get(locale);
  if (cached) return cached;
  const translate = createTranslator(locale, messages[locale], messages.en);
  translatorCache.set(locale, translate);
  return translate;
}
