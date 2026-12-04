import type { ArchiveTrackPoint } from '../../shared/ipc.js';

function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Returns a function that hands back its previous result while the items are
 * unchanged, so memoized consumers (map layers, list rows) skip their work
 * when a recomputation yields the same elements in a fresh array.
 */
export function createArrayStabilizer<T, A extends readonly T[] = readonly T[]>(): (next: A) => A {
  let previous: A | null = null;
  return (next) => {
    if (previous !== null && sameItems(previous, next)) return previous;
    previous = next;
    return next;
  };
}

function sameTrack(
  a: readonly (readonly ArchiveTrackPoint[])[],
  b: readonly (readonly ArchiveTrackPoint[])[],
): boolean {
  if (a.length !== b.length) return false;
  for (let s = 0; s < a.length; s += 1) {
    const segA = a[s];
    const segB = b[s];
    if (segA.length !== segB.length) return false;
    for (let i = 0; i < segA.length; i += 1) {
      const pa = segA[i];
      const pb = segB[i];
      if (pa.lat !== pb.lat || pa.lon !== pb.lon || pa.tSec !== pb.tSec) return false;
    }
  }
  return true;
}

/**
 * Keeps the previous track arrays for clips whose fetched detail track is
 * point-for-point identical, and the previous map when nothing changed, so a
 * detail refetch only invalidates the clips whose geometry actually changed.
 */
export function reuseUnchangedTracks(
  previous: ReadonlyMap<string, ArchiveTrackPoint[][]>,
  next: ReadonlyMap<string, ArchiveTrackPoint[][]>,
): ReadonlyMap<string, ArchiveTrackPoint[][]> {
  let changed = previous.size !== next.size;
  const merged = new Map<string, ArchiveTrackPoint[][]>();
  for (const [path, track] of next) {
    const prior = previous.get(path);
    if (prior !== undefined && sameTrack(prior, track)) {
      merged.set(path, prior);
    } else {
      merged.set(path, track);
      changed = true;
    }
  }
  return changed ? merged : previous;
}
