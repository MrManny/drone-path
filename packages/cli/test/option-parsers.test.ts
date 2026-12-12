import { describe, expect, it } from 'vitest';

import { decimal, integerInRange, unitInterval } from '../src/option-parsers.js';

describe('decimal', () => {
  it.each([
    ['1', 1], [' -2.5 ', -2.5], ['+.5', 0.5], ['3.', 3], ['1e3', 1000], ['2E-1', 0.2],
  ])('parses %j', (text, expected) => {
    expect(decimal(text)).toBe(expected);
  });

  it.each(['', ' ', '0x1', '1,5', 'abc', '1e', '.', 'Infinity'])('returns NaN for %j', (text) => {
    expect(decimal(text)).toBeNaN();
  });
});

describe('unitInterval', () => {
  const parse = unitInterval('ratio');

  it.each([['0', 0], ['1', 1], [' 0.25 ', 0.25], ['1e-2', 0.01]])('accepts %j', (text, expected) => {
    expect(parse(text)).toBe(expected);
  });

  it.each(['', '0x1', '-0.1', '1.5', 'NaN'])('rejects %j', (text) => {
    expect(() => parse(text)).toThrow('expected a ratio between 0 and 1');
  });
});

describe('integerInRange', () => {
  it.each([
    [integerInRange(1), '1', 1],
    [integerInRange(1), ' 42 ', 42],
    [integerInRange(0), '0', 0],
    [integerInRange(1, 10), '10', 10],
  ])('accepts in-range integers', (parse, text, expected) => {
    expect(parse(text)).toBe(expected);
  });

  it.each([
    [integerInRange(1), '0', 'expected a positive integer'],
    [integerInRange(1), '1.5', 'expected a positive integer'],
    [integerInRange(1), '', 'expected a positive integer'],
    [integerInRange(1), '9007199254740992', 'expected a positive integer'],
    [integerInRange(0), '-1', 'expected a non-negative integer'],
    [integerInRange(2), '1', 'expected an integer of at least 2'],
    [integerInRange(1, 10), '11', 'expected an integer between 1 and 10'],
    [integerInRange(1, 10, 'a page size of 1-10'), 'x', 'expected a page size of 1-10'],
  ])('rejects out-of-range or malformed input', (parse, text, message) => {
    expect(() => parse(text)).toThrow(message);
  });
});
