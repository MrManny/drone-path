import { describe, expect, it } from 'vitest';

import { tEnglish } from '../../shared/desktop-i18n/loader.js';
import { formatArchiveDistance } from '../../ui/lib/archivedistance.js';

describe('formatArchiveDistance', () => {
  it('returns -- for missing or non-finite values', () => {
    expect(formatArchiveDistance(null, tEnglish, 'en')).toBe('--');
    expect(formatArchiveDistance(undefined, tEnglish, 'en')).toBe('--');
    expect(formatArchiveDistance(Number.NaN, tEnglish, 'en')).toBe('--');
    expect(formatArchiveDistance(Infinity, tEnglish, 'en')).toBe('--');
  });

  it('formats distances under 1000 meters in rounded meters', () => {
    expect(formatArchiveDistance(0, tEnglish, 'en')).toBe('0 m');
    expect(formatArchiveDistance(14.6, tEnglish, 'en')).toBe('15 m');
    expect(formatArchiveDistance(999.4, tEnglish, 'en')).toBe('999 m');
  });

  it('formats distances of 1000 meters or more in kilometers', () => {
    expect(formatArchiveDistance(1000, tEnglish, 'en')).toBe('1.0 km');
    expect(formatArchiveDistance(1540, tEnglish, 'en')).toBe('1.5 km');
  });

  it('uses the app language separators', () => {
    expect(formatArchiveDistance(1540, tEnglish, 'de')).toBe('1,5 km');
    expect(formatArchiveDistance(12_340_000, tEnglish, 'de')).toBe('12.340,0 km');
    expect(formatArchiveDistance(12_340_000, tEnglish, 'en')).toBe('12,340.0 km');
  });
});
