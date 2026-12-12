import { describe, expect, it } from 'vitest';

import { pointStyleFor } from '../../ui/lib/archivemapstyle.js';

describe('pointStyleFor', () => {
  it('fills a point marker with its stroke color and opacity', () => {
    expect(pointStyleFor({ color: '#e87f54', weight: 4, opacity: 0.75, dashArray: '6 4' })).toEqual({
      color: '#e87f54',
      weight: 4,
      opacity: 0.75,
      dashArray: '6 4',
      fillColor: '#e87f54',
      fillOpacity: 0.75,
    });
  });
});
