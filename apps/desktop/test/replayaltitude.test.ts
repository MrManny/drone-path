import { describe, expect, it } from 'vitest';
import type { TrackRecord } from 'drone-path-core/track';
import { replayAltitude } from '../src/replayaltitude.js';

function sample(tSec: number, altRel: number | null): TrackRecord {
  return {
    tSec, lat: 46.6, lng: 8.0, altRel, altAbs: 600,
    iso: null, shutterTime: null, whiteBalanceCctK: null, fNumber: null,
  };
}

describe('replayAltitude', () => {
  it('anchors the first recorded height and preserves later changes', () => {
    expect(replayAltitude([sample(1, 39), sample(3, 55), sample(4, 35)], 6, 1))
      .toEqual([0, 0, 8, 16, -4, -4]);
  });

  it('bridges missing relative samples without substituting absolute values', () => {
    expect(replayAltitude([sample(0, 75), sample(1, null), sample(2, 95)], 4, 1))
      .toEqual([0, 10, 20, 20]);
    expect(replayAltitude([sample(0, null), sample(2, null)], 3, 1))
      .toEqual([0, 0, 0]);
  });
});
