import { describe, expect, it } from 'vitest';

import { MAX_FLIGHT_NAME_LENGTH, parseFlightName } from '../src/flight-names.js';

describe('parseFlightName', () => {
  it('trims valid names and preserves inner spaces and Unicode', () => {
    expect(parseFlightName('  Hochosterwitz Castle  ')).toBe('Hochosterwitz Castle');
    expect(parseFlightName('Dolomites Pass — Morning')).toBe('Dolomites Pass — Morning');
  });

  it('returns null for null, empty, or whitespace-only inputs', () => {
    expect(parseFlightName(null)).toBeNull();
    expect(parseFlightName('')).toBeNull();
    expect(parseFlightName('     ')).toBeNull();
  });

  it('rejects control characters and overly long names', () => {
    expect(() => parseFlightName('line1\nline2')).toThrow(/printable/i);
    expect(() => parseFlightName('tab\tname')).toThrow(/printable/i);
    expect(() => parseFlightName('a'.repeat(MAX_FLIGHT_NAME_LENGTH + 1))).toThrow(/at most/);
    expect(parseFlightName('a'.repeat(MAX_FLIGHT_NAME_LENGTH))).toBe('a'.repeat(MAX_FLIGHT_NAME_LENGTH));
  });
});
