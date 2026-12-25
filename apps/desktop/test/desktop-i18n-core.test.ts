import { describe, expect, it } from 'vitest';

import { createTranslator, decimalSeparator, fixed, formatNumber, locales, resolveLocale } from '../shared/desktop-i18n/core.js';
import type { Catalog } from '../shared/desktop-i18n/core.js';

const CATALOG: Catalog = {
  'archiveWorkspace.recordingCount': { one: '{count} recording', other: '{count} recordings' },
  'archiveWorkspace.distanceKilometers': '{value} km',
  'archiveWorkspace.distanceMeters': '{value} m',
};

describe('createTranslator number formatting', () => {
  describe.for([
    { locale: 'en', count: '1,234 recordings', km: '2.5 km', whole: '3.0 km', meters: '1,500.25 m' },
    { locale: 'de', count: '1.234 recordings', km: '2,5 km', whole: '3,0 km', meters: '1.500,25 m' },
    { locale: 'es', count: '1234 recordings', km: '2,5 km', whole: '3,0 km', meters: '1500,25 m' },
  ] as const)('in $locale', ({ locale, count, km, whole, meters }) => {
    const t = createTranslator(locale, CATALOG);

    it('groups digits and uses the locale decimal mark', () => {
      expect(t('archiveWorkspace.recordingCount', { count: 1234 })).toBe(count);
      expect(t('archiveWorkspace.distanceMeters', { value: 1500.25 })).toBe(meters);
    });

    it('keeps the requested fraction digits for fixed numbers', () => {
      expect(t('archiveWorkspace.distanceKilometers', { value: fixed(2.54, 1) })).toBe(km);
      expect(t('archiveWorkspace.distanceKilometers', { value: fixed(3, 1) })).toBe(whole);
    });
  });

  it('formats with the locale of the catalog the message came from', () => {
    const t = createTranslator('de', { 'archiveWorkspace.distanceMeters': '{value} m' });
    expect(t('archiveWorkspace.distanceMeters', { value: 1234.5 })).toBe('1.234,5 m');
    expect(t('archiveWorkspace.distanceKilometers', { value: fixed(1234.5, 1) })).toBe('1,234.5 km');
  });

  it('passes strings through unchanged', () => {
    const t = createTranslator('de', CATALOG);
    expect(t('archiveWorkspace.distanceMeters', { value: '1234.5' })).toBe('1234.5 m');
  });

  it('selects the plural form from a fixed count', () => {
    const t = createTranslator('de', CATALOG);
    expect(t('archiveWorkspace.recordingCount', { count: fixed(1, 0) })).toBe('1 recording');
  });

  it('never shows a rounded negative zero with a sign', () => {
    const t = createTranslator('de', CATALOG);
    expect(t('archiveWorkspace.distanceMeters', { value: -0 })).toBe('0 m');
    expect(t('archiveWorkspace.distanceKilometers', { value: fixed(-0.04, 1) })).toBe('0,0 km');
  });
});

describe('formatNumber and decimalSeparator', () => {
  it.for([
    { locale: 'en', separator: '.', speed: '2.6', alt: '1,234' },
    { locale: 'de', separator: ',', speed: '2,6', alt: '1.234' },
    { locale: 'es', separator: ',', speed: '2,6', alt: '1234' },
  ] as const)('formats bare readouts in $locale', ({ locale, separator, speed, alt }) => {
    expect(decimalSeparator(locale)).toBe(separator);
    expect(formatNumber(locale, 2.56, { fractionDigits: 1 })).toBe(speed);
    expect(formatNumber(locale, 1234)).toBe(alt);
    expect(formatNumber(locale, -0)).toBe('0');
    expect(formatNumber(locale, 1234, { grouping: false })).toBe('1234');
    expect(formatNumber(locale, -12.25, { maxFractionDigits: 1 })).toBe(`-12${separator}3`);
  });

  it('follows the locale minimum grouping digits', () => {
    expect(formatNumber('es', 1234)).toBe('1234');
    expect(formatNumber('es', 12345)).toBe('12.345');
  });
});

describe('supported locales and retired-preference fallback', () => {
  it('exposes only en, de, and es', () => {
    expect([...locales].sort()).toEqual(['de', 'en', 'es']);
  });

  it.each([
    ['ja', ['de-DE'], 'de'],
    ['fr', ['es-ES'], 'es'],
    ['ja', ['ja-JP'], 'en'],
    ['fr', ['fr-FR'], 'en'],
  ] as const)('falls back cleanly when saved preference %s is retired (system %j -> %s)', (preference, system, expected) => {
    expect(resolveLocale(preference, system)).toBe(expected);
  });
});
