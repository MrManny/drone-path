import { describe, expect, it } from 'vitest';

import { createTranslator } from '../../shared/desktop-i18n/core.js';
import { tEnglish } from '../../shared/desktop-i18n/loader.js';
import { formatArchiveAltitude, formatArchiveDistance } from '../../ui/lib/archivedistance.js';

describe('formatArchiveDistance', () => {
  it('returns -- for missing or non-finite values', () => {
    expect(formatArchiveDistance(null, tEnglish)).toBe('--');
    expect(formatArchiveDistance(undefined, tEnglish)).toBe('--');
    expect(formatArchiveDistance(Number.NaN, tEnglish)).toBe('--');
    expect(formatArchiveDistance(Infinity, tEnglish)).toBe('--');
  });

  it('formats distances under 1000 meters in rounded meters', () => {
    expect(formatArchiveDistance(0, tEnglish)).toBe('0 m');
    expect(formatArchiveDistance(14.6, tEnglish)).toBe('15 m');
    expect(formatArchiveDistance(999.4, tEnglish)).toBe('999 m');
  });

  it('formats distances of 1000 meters or more in kilometers', () => {
    expect(formatArchiveDistance(1000, tEnglish)).toBe('1.0 km');
    expect(formatArchiveDistance(1540, tEnglish)).toBe('1.5 km');
    expect(formatArchiveDistance(1_234_000, tEnglish)).toBe('1,234.0 km');
  });

  it('formats with the locale decimal and grouping separators', () => {
    const t = createTranslator('de', {
      'archiveWorkspace.distanceKilometers': '{value} km',
      'archiveWorkspace.distanceMeters': '{value} m',
    });
    expect(formatArchiveDistance(2540, t)).toBe('2,5 km');
    expect(formatArchiveDistance(1_234_000, t)).toBe('1.234,0 km');
    expect(formatArchiveDistance(999.4, t)).toBe('999 m');
  });
});

describe('formatArchiveAltitude', () => {
  it('returns -- for missing or non-finite values', () => {
    expect(formatArchiveAltitude(null, tEnglish)).toBe('--');
    expect(formatArchiveAltitude(undefined, tEnglish)).toBe('--');
    expect(formatArchiveAltitude(Number.NaN, tEnglish)).toBe('--');
  });

  it('formats altitudes in rounded meters without switching to kilometers', () => {
    expect(formatArchiveAltitude(87.6, tEnglish)).toBe('88 m');
    expect(formatArchiveAltitude(1234.4, tEnglish)).toBe('1,234 m');
  });
});
