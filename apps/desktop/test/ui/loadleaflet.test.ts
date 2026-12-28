import { describe, expect, it, vi } from 'vitest';

import { loadLeaflet } from '../../ui/lib/loadleaflet.js';

const namespace = vi.hoisted(() => ({ map: () => undefined }));

vi.mock('leaflet', () => ({ default: namespace }));

describe('loadLeaflet', () => {
  it('resolves to the namespace exposed on the module default', async () => {
    await expect(loadLeaflet()).resolves.toBe(namespace);
  });
});
