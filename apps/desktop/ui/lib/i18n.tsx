'use client';

import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';

import { DEFAULT_LOCALE, cachedTranslator, loadTranslator, tEnglish } from '../../shared/desktop-i18n/loader.js';
import type { Locale, Translate } from '../../shared/desktop-i18n/loader.js';

interface LanguageContextValue {
  t: Translate;
  /** The locale `t` speaks, so numbers stay English while a catalog is still loading. */
  locale: Locale;
}

const LanguageContext = createContext<LanguageContextValue>({ t: tEnglish, locale: DEFAULT_LOCALE });

export function LanguageProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  const [loaded, setLoaded] = useState<{ locale: Locale; t: Translate } | null>(null);

  useEffect(() => {
    if (cachedTranslator(locale)) return;
    let cancelled = false;
    void loadTranslator(locale).then((t) => {
      if (!cancelled) setLoaded({ locale, t });
    });
    return () => {
      cancelled = true;
    };
  }, [locale]);

  const t = cachedTranslator(locale) ?? (loaded?.locale === locale ? loaded.t : tEnglish);
  const activeLocale = t === tEnglish ? DEFAULT_LOCALE : locale;
  const value = useMemo(() => ({ t, locale: activeLocale }), [t, activeLocale]);

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>;
}

export function useTranslation(): Translate {
  return useContext(LanguageContext).t;
}

/** The active app language, for formatting numbers next to `t`. */
export function useLocale(): Locale {
  return useContext(LanguageContext).locale;
}
