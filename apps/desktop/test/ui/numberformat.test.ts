import { describe, expect, it } from 'vitest';

import { decimalSeparator, formatNumber } from '../../ui/lib/numberformat.js';

describe('formatNumber', () => {
  it.for([
    { locale: 'en', value: 1234.56, style: { fractionDigits: 1 }, want: '1,234.6' },
    { locale: 'de', value: 1234.56, style: { fractionDigits: 1 }, want: '1.234,6' },
    { locale: 'fr', value: 2.5, style: { fractionDigits: 1 }, want: '2,5' },
    { locale: 'es', value: 46.605, style: { fractionDigits: 5 }, want: '46,60500' },
    { locale: 'ja', value: 2.5, style: { fractionDigits: 1 }, want: '2.5' },
    { locale: 'de', value: 12, style: { maxFractionDigits: 1 }, want: '12' },
    { locale: 'de', value: 12.25, style: { maxFractionDigits: 1 }, want: '12,3' },
    { locale: 'de', value: 1234, style: { grouping: false }, want: '1234' },
  ] as const)('formats $value for $locale as $want', ({ locale, value, style, want }) => {
    expect(formatNumber(locale, value, style)).toBe(want);
  });

  it('never shows a negative zero', () => {
    expect(formatNumber('en', -0.04, { fractionDigits: 1 })).toBe('0.0');
    expect(formatNumber('de', -0)).toBe('0');
    expect(formatNumber('de', -1.25, { fractionDigits: 1 })).toBe('-1,3');
  });
});

describe('decimalSeparator', () => {
  it.for([
    { locale: 'en', want: '.' },
    { locale: 'de', want: ',' },
    { locale: 'fr', want: ',' },
    { locale: 'es', want: ',' },
    { locale: 'ja', want: '.' },
  ] as const)('uses "$want" for $locale', ({ locale, want }) => {
    expect(decimalSeparator(locale)).toBe(want);
  });
});
