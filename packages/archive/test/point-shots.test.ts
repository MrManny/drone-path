import { describe, expect, it } from 'vitest';

import { comparePointShots } from '../src/point-shots.js';
import type { ComparablePointShot } from '../src/point-shots.js';

function shot(overrides: Partial<ComparablePointShot> & Pick<ComparablePointShot, 'clipKey' | 'startSec' | 'endSec'>) {
  return {
    durationSec: overrides.endSec - overrides.startSec,
    smoothness: 0.5,
    meanCenterDistancePct: null,
    ...overrides,
  };
}

describe('comparePointShots', () => {
  it('orders null center distances after known ones', () => {
    const known = shot({ clipKey: 'b', startSec: 0, endSec: 4, meanCenterDistancePct: 10 });
    const unknown = shot({ clipKey: 'a', startSec: 0, endSec: 4 });

    expect(comparePointShots(known, unknown, 'closest-to-center')).toBeLessThan(0);
    expect(comparePointShots(unknown, known, 'closest-to-center')).toBeGreaterThan(0);
  });

  it('breaks ties by clip key, start, then end', () => {
    const sorted = [
      shot({ clipKey: 'b', startSec: 0, endSec: 4 }),
      shot({ clipKey: 'a', startSec: 2, endSec: 6, durationSec: 4 }),
      shot({ clipKey: 'a', startSec: 0, endSec: 4 }),
    ].sort((x, y) => comparePointShots(x, y, 'duration'));

    expect(sorted.map((s) => `${s.clipKey}:${s.startSec}-${s.endSec}`)).toEqual(['a:0-4', 'a:2-6', 'b:0-4']);
  });
});
