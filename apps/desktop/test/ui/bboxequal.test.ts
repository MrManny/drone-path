import { describe, expect, it } from 'vitest';

import { bboxEqual } from '../../ui/lib/bboxequal.js';

const BOX = { minLat: 46.5, maxLat: 46.7, minLon: 14.1, maxLon: 14.3 };

describe('bboxEqual', () => {
  it('treats identical, null, and sub-epsilon boxes as equal', () => {
    expect(bboxEqual(null, null)).toBe(true);
    expect(bboxEqual(BOX, BOX)).toBe(true);
    expect(bboxEqual(BOX, { ...BOX, minLat: BOX.minLat + 1e-7 })).toBe(true);
  });

  it.for([
    ['minLat', { ...BOX, minLat: 46.51 }],
    ['maxLat', { ...BOX, maxLat: 46.71 }],
    ['minLon', { ...BOX, minLon: 14.11 }],
    ['maxLon', { ...BOX, maxLon: 14.31 }],
  ] as const)('detects a moved %s edge', ([, moved]) => {
    expect(bboxEqual(BOX, moved)).toBe(false);
  });

  it('treats a box and null as different', () => {
    expect(bboxEqual(BOX, null)).toBe(false);
    expect(bboxEqual(null, BOX)).toBe(false);
  });
});
