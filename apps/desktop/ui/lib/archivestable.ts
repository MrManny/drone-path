import type { ArchiveFlightDto, ArchiveTrackPoint } from '../../shared/ipc.js';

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

/**
 * Swaps in the previous overview track array for every reloaded clip whose
 * track is point-for-point identical, so map layers keyed on track identity
 * survive metadata-only reloads such as tag edits and renames.
 */
export function reuseUnchangedClipTracks(
  previous: readonly ArchiveFlightDto[],
  next: ArchiveFlightDto[],
): ArchiveFlightDto[] {
  const priorTracks = new Map<string, ArchiveTrackPoint[][]>();
  for (const flight of previous) {
    for (const clip of flight.clips) priorTracks.set(clip.path, clip.track);
  }
  if (priorTracks.size === 0) return next;
  return next.map((flight) => {
    let reused = false;
    const clips = flight.clips.map((clip) => {
      const prior = priorTracks.get(clip.path);
      if (prior === undefined || prior === clip.track || !sameTrack(prior, clip.track)) return clip;
      reused = true;
      return { ...clip, track: prior };
    });
    return reused ? { ...flight, clips } : flight;
  });
}
