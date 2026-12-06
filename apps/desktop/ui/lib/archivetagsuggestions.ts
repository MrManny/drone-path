import { archiveTagKey } from 'drone-path-archive/tags';

export interface ArchiveTagSuggestion {
  tag: string;
  count: number;
}

export function countArchiveTags(
  flights: readonly { clips: readonly { tags?: readonly string[] }[] }[], knownTags: readonly string[],
): ArchiveTagSuggestion[] {
  const byKey = new Map(knownTags.map((tag) => [archiveTagKey(tag), { tag, count: 0 }]));
  for (const { clips } of flights) {
    for (const { tags } of clips) {
      const clipTags = new Map(tags?.map((tag) => [archiveTagKey(tag), tag]));
      for (const [key, tag] of clipTags) {
        const entry = byKey.get(key);
        if (entry) entry.count += 1;
        else byKey.set(key, { tag, count: 1 });
      }
    }
  }
  return [...byKey.values()].filter(({ count }) => count > 0);
}

export function matchArchiveTags(
  suggestions: readonly ArchiveTagSuggestion[], query: string, excluded: readonly string[],
): ArchiveTagSuggestion[] {
  const needle = archiveTagKey(query);
  if (!needle) return [];
  const excludedKeys = new Set(excluded.map(archiveTagKey));
  const prefix: ArchiveTagSuggestion[] = [];
  const contains: ArchiveTagSuggestion[] = [];
  for (const entry of suggestions) {
    const key = archiveTagKey(entry.tag);
    if (excludedKeys.has(key)) continue;
    if (key.startsWith(needle)) {
      prefix.push(entry);
      if (prefix.length === 8) return prefix;
    } else if (contains.length < 8 && key.includes(needle)) {
      contains.push(entry);
    }
  }
  return [...prefix, ...contains].slice(0, 8);
}
