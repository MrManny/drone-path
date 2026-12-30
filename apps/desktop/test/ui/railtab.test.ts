import { describe, expect, it } from 'vitest';

import { resolveRailTab } from '../../ui/lib/railtab.js';
import type { PlayerRailTab } from '../../ui/lib/railtab.js';

describe('resolveRailTab', () => {
  it.for<[PlayerRailTab, boolean, boolean, PlayerRailTab]>([
    ['map', true, false, 'map'],
    ['map', false, false, 'shots'],
    ['map', false, true, 'shots'],
    ['shots', false, false, 'shots'],
    ['shots', true, true, 'shots'],
    ['studio', true, false, 'studio'],
    ['studio', false, false, 'studio'],
    ['studio', true, true, 'shots'],
    ['studio', false, true, 'shots'],
  ])('resolves %s (showMapTab=%s, isPhoto=%s) to %s', ([tab, showMapTab, isPhoto, expected]) => {
    expect(resolveRailTab(tab, { showMapTab, isPhoto })).toBe(expected);
  });
});
