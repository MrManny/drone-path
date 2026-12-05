import type { Locale } from '../../shared/desktop-i18n/loader.js';

export interface NumberStyle {
  /** Minimum (and, unless `maxFractionDigits` is set, exact) number of decimals. */
  fractionDigits?: number;
  maxFractionDigits?: number;
  grouping?: boolean;
}

const formats = new Map<string, Intl.NumberFormat>();
const decimalSeparators = new Map<Locale, string>();

/** Formats a readout number with the app language's separators, never as "-0". */
export function formatNumber(
  locale: Locale,
  value: number,
  { fractionDigits = 0, maxFractionDigits = fractionDigits, grouping = true }: NumberStyle = {},
): string {
  const key = `${locale}|${fractionDigits}|${maxFractionDigits}|${grouping}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(locale, {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: maxFractionDigits,
      useGrouping: grouping,
      signDisplay: 'negative',
    });
    formats.set(key, format);
  }
  return format.format(value);
}

export function decimalSeparator(locale: Locale): string {
  let separator = decimalSeparators.get(locale);
  if (separator === undefined) {
    separator = new Intl.NumberFormat(locale).formatToParts(1.1).find(({ type }) => type === 'decimal')?.value ?? '.';
    decimalSeparators.set(locale, separator);
  }
  return separator;
}
