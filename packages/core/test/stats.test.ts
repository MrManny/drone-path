import { describe, expect, it } from 'vitest';

import { mean, variance } from '../src/stats.js';

describe('mean', () => {
  it.each([
    [[], 0],
    [[4], 4],
    [[1, 2, 3, 4], 2.5],
    [[-3, 3], 0],
  ])('of %j is %d', (values, expected) => {
    expect(mean(values)).toBe(expected);
  });
});

describe('variance', () => {
  it.each([
    [[], 0],
    [[7], 0],
    [[5, 5, 5], 0],
    [[1, 3], 1],
    [[2, 4, 4, 4, 5, 5, 7, 9], 4],
  ])('of %j is %d', (values, expected) => {
    expect(variance(values)).toBe(expected);
  });
});
