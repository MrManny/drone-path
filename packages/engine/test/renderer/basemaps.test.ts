import { BASEMAPS as CORE_BASEMAPS } from 'drone-path-core/basemaps';
import { describe, expect, it } from 'vitest';

import { BASEMAPS } from '../../src/renderer/basemaps.js';

describe('renderer BASEMAPS', () => {
  it('matches drone-path-core (run node scripts/generate-renderer-basemaps.mjs when stale)', () => {
    expect(BASEMAPS).toEqual(CORE_BASEMAPS);
  });
});
