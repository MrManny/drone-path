import { LOCALES, englishCatalog } from './generated/en.js';

export const DEFAULT_LOCALE = 'en' as const;
export type Locale = (typeof LOCALES)[number];
type MessageKey = keyof typeof englishCatalog;
/** A number shown with exactly `fractionDigits` decimals in the message's locale. */
export interface FixedNumber {
  readonly number: number;
  readonly fractionDigits: number;
}
type MessageValue = string | number | FixedNumber;
type MessageValues = Readonly<Record<string, MessageValue>>;
export type Translate = (key: MessageKey, values?: MessageValues) => string;
export interface LanguageSettings {
  preference: string | null;
  locale: Locale;
}

export type PluralMessage = Readonly<Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }>;
export type Catalog = Readonly<Partial<Record<MessageKey, string | PluralMessage>>>;

export const locales: readonly Locale[] = LOCALES;

const localeSet = new Set<string>(LOCALES);

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && localeSet.has(value);
}

export function resolveLocale(preference: string | null, systemLanguages: readonly string[]): Locale {
  if (preference !== null && isLocale(preference)) return preference;
  for (const language of systemLanguages) {
    try {
      const locale = new Intl.Locale(language);
      const parts = locale.baseName.split('-');
      while (parts.length > 0) {
        const candidate = parts.join('-');
        if (isLocale(candidate)) return candidate;
        parts.pop();
      }
    } catch {
      // Ignore malformed tags and continue through the OS preference list.
    }
  }
  return DEFAULT_LOCALE;
}

export function languageName(locale: Locale): string {
  return new Intl.DisplayNames(locale, { type: 'language' }).of(locale) ?? locale;
}

const englishRules = new Intl.PluralRules(DEFAULT_LOCALE);

export function fixed(number: number, fractionDigits: number): FixedNumber {
  return { number, fractionDigits };
}

export interface NumberFormatOptions {
  /** Exactly this many decimals. */
  fractionDigits?: number;
  /** At most this many decimals, rounded half away from zero. */
  maxFractionDigits?: number;
  /** Thousands separators; off where a readout mirrors the ungrouped export HUD. */
  grouping?: boolean;
}

const numberFormats = new Map<string, Intl.NumberFormat>();

function numberFormat(
  locale: Locale,
  { fractionDigits, maxFractionDigits, grouping = true }: NumberFormatOptions,
): Intl.NumberFormat {
  const cacheKey = `${locale}|${fractionDigits ?? ''}|${maxFractionDigits ?? ''}|${grouping}`;
  let format = numberFormats.get(cacheKey);
  if (!format) {
    // 'negative' keeps a rounded -0 (e.g. an altitude of -0.1 m) from reading "-0".
    format = new Intl.NumberFormat(locale, {
      signDisplay: 'negative',
      // 'auto' keeps locale rules such as Spanish leaving four-digit numbers ungrouped; `true` would force it.
      useGrouping: grouping ? 'auto' : false,
      ...(fractionDigits !== undefined && { minimumFractionDigits: fractionDigits, maximumFractionDigits: fractionDigits }),
      ...(maxFractionDigits !== undefined && { maximumFractionDigits: maxFractionDigits }),
    });
    numberFormats.set(cacheKey, format);
  }
  return format;
}

/** Formats a number shown outside a message (e.g. a bare readout) with the locale's separators. */
export function formatNumber(locale: Locale, value: number, options: NumberFormatOptions = {}): string {
  return numberFormat(locale, options).format(value);
}

const decimalSeparators = new Map<Locale, string>();

export function decimalSeparator(locale: Locale): string {
  let separator = decimalSeparators.get(locale);
  if (separator === undefined) {
    separator = numberFormat(locale, { fractionDigits: 1 }).formatToParts(1.5).find(({ type }) => type === 'decimal')?.value ?? '.';
    decimalSeparators.set(locale, separator);
  }
  return separator;
}

function formatValue(value: MessageValue, locale: Locale): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return formatNumber(locale, value);
  return formatNumber(locale, value.number, { fractionDigits: value.fractionDigits });
}

function pluralOperand(value: MessageValue | undefined): number {
  return typeof value === 'object' ? value.number : Number(value);
}

/** Builds a message translator for one locale with English fallback. */
export function createTranslator(
  locale: Locale,
  entries: Catalog,
  fallback: Catalog = englishCatalog,
): Translate {
  const pluralRules = locale === DEFAULT_LOCALE ? englishRules : new Intl.PluralRules(locale);
  return (key, values = {}) => {
    const local = Object.hasOwn(entries, key) ? entries[key] : undefined;
    const message = local ?? (Object.hasOwn(fallback, key) ? fallback[key] : undefined);
    if (message === undefined) return '';
    const messageLocale = local === undefined ? DEFAULT_LOCALE : locale;
    const rules = local === undefined ? englishRules : pluralRules;
    const template = typeof message === 'string'
      ? message
      : message[rules.select(pluralOperand(values.count))] ?? message.other;
    return template.replace(/\{([a-zA-Z][a-zA-Z0-9]*)\}/g, (_, name: string) =>
      Object.hasOwn(values, name) ? formatValue(values[name], messageLocale) : '',
    );
  };
}

export const tEnglish = createTranslator(DEFAULT_LOCALE, englishCatalog);
