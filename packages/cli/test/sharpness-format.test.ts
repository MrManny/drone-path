import { expect, it } from 'vitest';

import { formatSharpness } from '../src/sharpness-format.js';

it.each([
  [66.666, 0.05, 'sharpness 66.67 (edge coverage 5.00%)'],
  [null, 0.0005, 'sharpness n/a (edge coverage 0.05%)'],
])('formats score %j with edge coverage %j', (score, edgeCoverage, expected) => {
  expect(formatSharpness(score, edgeCoverage)).toBe(expected);
});
