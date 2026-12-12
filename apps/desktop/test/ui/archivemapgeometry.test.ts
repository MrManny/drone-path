import { describe, expect, it } from 'vitest';

import { latLonOf } from '../../ui/lib/archivemapgeometry.js';

describe('latLonOf', () => {
  it.for([
    { latlng: { lat: 46.6, lng: 14.2 }, expected: { lat: 46.6, lon: 14.2 } },
    { latlng: { lat: 95, lng: 190 }, expected: { lat: 90, lon: -170 } },
    { latlng: { lat: -91, lng: -530 }, expected: { lat: -90, lon: -170 } },
  ])('normalizes $latlng to $expected', ({ latlng, expected }) => {
    expect(latLonOf(latlng)).toEqual(expected);
  });
});
