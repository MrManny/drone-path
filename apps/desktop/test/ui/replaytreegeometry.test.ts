import { expect, it } from 'vitest';
import { archetypeIndex, createTreeArchetypes, TREE_ARCHETYPE_COUNT } from '../../ui/lib/replaytreegeometry.js';

it('builds six valid unit tree archetypes with finite coordinates and unit color range', () => {
  const archetypes = createTreeArchetypes();
  expect(archetypes).toHaveLength(TREE_ARCHETYPE_COUNT);
  for (const mesh of archetypes) {
    expect(mesh.length % 18).toBe(0);
    expect(mesh.length).toBeGreaterThan(100);
    for (let i = 0; i < mesh.length; i += 6) {
      for (let j = 0; j < 6; j++) expect(Number.isFinite(mesh[i + j])).toBe(true);
      expect(mesh[i + 3]).toBeGreaterThanOrEqual(0);
      expect(mesh[i + 3]).toBeLessThanOrEqual(1);
      expect(mesh[i + 4]).toBeGreaterThanOrEqual(0);
      expect(mesh[i + 4]).toBeLessThanOrEqual(1);
      expect(mesh[i + 5]).toBeGreaterThanOrEqual(0);
      expect(mesh[i + 5]).toBeLessThanOrEqual(1);
    }
  }
  expect(archetypeIndex('broadleaved', 0)).toBe(0);
  expect(archetypeIndex('needleleaved', 2)).toBe(5);
});
