import fs from 'node:fs';
import path from 'node:path';

import { archiveClipKey } from './store.js';
import type { ArchiveStore, TaggedIndexedClip } from './store.js';

/**
 * Paths a user-supplied clip path may have been indexed under, one per archive key, most
 * canonical first. Scans store realpaths, so the clip's own realpath comes first; an offline
 * clip inside a symlinked folder still matches through its folder's realpath.
 */
export function indexedClipPathCandidates(clipPath: string): string[] {
  const candidates = new Map<string, string>();
  const addCandidate = (candidatePath: string) => {
    const key = archiveClipKey(candidatePath);
    if (!candidates.has(key)) candidates.set(key, candidatePath);
  };

  try {
    if (fs.existsSync(clipPath)) {
      addCandidate(fs.realpathSync(clipPath));
    }
  } catch {
    // Fall through to directory / lexical candidates when offline or inaccessible.
  }
  try {
    const dir = path.dirname(clipPath);
    if (fs.existsSync(dir)) {
      addCandidate(path.join(fs.realpathSync(dir), path.basename(clipPath)));
    }
  } catch {
    // Fall through to lexical candidates.
  }
  addCandidate(path.resolve(clipPath));
  addCandidate(clipPath);
  return [...candidates.values()];
}

/** The indexed clip a user-supplied clip path refers to, or `null` when none is indexed. */
export function findIndexedClip(store: ArchiveStore, clipPath: string): TaggedIndexedClip | null {
  for (const candidate of indexedClipPathCandidates(clipPath)) {
    const clip = store.getClipByKey(archiveClipKey(candidate));
    if (clip) return clip;
  }
  return null;
}
