import { leafName } from '../../shared/errors.js';

export const WATCHED_PATH_MAX_CHARS = 38;

const ELLIPSIS = '…';

export interface ParsedWatchedPath {
  raw: string;
  sep: '\\' | '/';
  prefix: string;
  segments: readonly string[];
  windows: boolean;
  relative: boolean;
}

export interface WatchedFolderDisplay {
  root: string;
  name: string;
  shortPath: string;
  accessibleName: string;
}

export function parseWatchedPath(rawPath: string): ParsedWatchedPath {
  const sep: '\\' | '/' = rawPath.includes('\\') ? '\\' : '/';

  if (rawPath.startsWith('\\\\') || rawPath.startsWith('//')) {
    const parts = rawPath.slice(2).split(/[\\/]+/).filter(Boolean);
    const server = parts[0] ?? '';
    const share = parts[1] ?? '';
    const prefix = share ? `${sep}${sep}${server}${sep}${share}` : `${sep}${sep}${server}`;
    return {
      raw: rawPath,
      sep,
      prefix,
      segments: parts.slice(share ? 2 : 1),
      windows: true,
      relative: false,
    };
  }

  const driveMatch = /^([A-Za-z]:)(.*)$/.exec(rawPath);
  if (driveMatch) {
    return {
      raw: rawPath,
      sep,
      prefix: driveMatch[1],
      segments: driveMatch[2].split(/[\\/]+/).filter(Boolean),
      windows: true,
      relative: false,
    };
  }

  if (rawPath.startsWith('/')) {
    return {
      raw: rawPath,
      sep: '/',
      prefix: '',
      segments: rawPath.split(/[\\/]+/).filter(Boolean),
      windows: false,
      relative: false,
    };
  }

  return {
    raw: rawPath,
    sep,
    prefix: '',
    segments: rawPath.split(/[\\/]+/).filter(Boolean),
    windows: false,
    relative: true,
  };
}

function norm(value: string, caseInsensitive: boolean): string {
  return caseInsensitive ? value.toLowerCase() : value;
}

function joinWithMiddleEllipsis(parsed: ParsedWatchedPath, tailSegments: readonly string[]): string {
  const tail = tailSegments.join(parsed.sep);
  if (parsed.relative) return `${ELLIPSIS}${parsed.sep}${tail}`;
  return `${parsed.prefix}${parsed.sep}${ELLIPSIS}${parsed.sep}${tail}`;
}

function joinDifferingTail(
  parsed: ParsedWatchedPath,
  differingSegment: string,
  tailSegments: readonly string[],
  omitsLeading: boolean,
): string {
  const middle = `${differingSegment}${parsed.sep}${ELLIPSIS}${parsed.sep}${tailSegments.join(parsed.sep)}`;
  if (parsed.relative) return omitsLeading ? `${ELLIPSIS}${parsed.sep}${middle}` : middle;
  return omitsLeading
    ? `${parsed.prefix}${parsed.sep}${ELLIPSIS}${parsed.sep}${middle}`
    : `${parsed.prefix}${parsed.sep}${middle}`;
}

function sharedTrailingCount(
  a: ParsedWatchedPath,
  b: ParsedWatchedPath,
  caseInsensitive: boolean,
): number {
  const limit = Math.min(a.segments.length, b.segments.length);
  let shared = 0;
  while (
    shared < limit &&
    norm(a.segments[a.segments.length - 1 - shared], caseInsensitive) ===
      norm(b.segments[b.segments.length - 1 - shared], caseInsensitive)
  ) {
    shared += 1;
  }
  return shared;
}

function requiredTrailingCount(
  target: ParsedWatchedPath,
  others: readonly ParsedWatchedPath[],
): number {
  let needed = Math.min(2, target.segments.length);
  for (const other of others) {
    const ci = target.windows || other.windows;
    if (norm(target.prefix, ci) !== norm(other.prefix, ci)) continue;
    const shared = sharedTrailingCount(target, other, ci);
    if (shared === target.segments.length && shared === other.segments.length) continue;
    if (shared < target.segments.length) {
      needed = Math.max(needed, shared + 1);
    }
  }
  return Math.min(target.segments.length, needed);
}

function shortenParsedPath(
  target: ParsedWatchedPath,
  others: readonly ParsedWatchedPath[],
  maxChars: number,
): string {
  if (target.raw.length <= maxChars || target.segments.length <= 2) {
    return target.raw;
  }

  const minTrailing = requiredTrailingCount(target, others);
  if (minTrailing >= target.segments.length) {
    return target.raw;
  }

  let bestCount = minTrailing;
  while (bestCount + 1 < target.segments.length) {
    const nextCandidate = joinWithMiddleEllipsis(
      target,
      target.segments.slice(target.segments.length - (bestCount + 1)),
    );
    if (nextCandidate.length > maxChars) break;
    bestCount += 1;
  }

  let shortened = joinWithMiddleEllipsis(
    target,
    target.segments.slice(target.segments.length - bestCount),
  );

  // If the minimum distinguishing suffix itself overflows maxChars and spans
  // extra shared folders between the differing ancestor and parent/leaf,
  // collapse that inner shared span so both the differing ancestor and leaf stay visible.
  if (shortened.length > maxChars && minTrailing >= 4) {
    const diffIdx = target.segments.length - minTrailing;
    const diffSeg = target.segments[diffIdx];
    const omitsLeading = diffIdx > 0;
    const parentLeaf = joinDifferingTail(target, diffSeg, target.segments.slice(-2), omitsLeading);
    const leafOnly = joinDifferingTail(target, diffSeg, target.segments.slice(-1), omitsLeading);
    if (parentLeaf.length <= maxChars) {
      shortened = parentLeaf;
    } else if (leafOnly.length < shortened.length) {
      shortened = leafOnly;
    }
  }

  return shortened.length < target.raw.length ? shortened : target.raw;
}

export function shortenWatchedPath(
  rawPath: string,
  allRoots: readonly string[] = [rawPath],
  maxChars: number = WATCHED_PATH_MAX_CHARS,
): string {
  const target = parseWatchedPath(rawPath);
  const parsedOthers = allRoots.map(parseWatchedPath);
  const shortened = shortenParsedPath(target, parsedOthers, maxChars);

  // Guard against a double-ellipsis collapse hiding a third sibling that differed inside the collapsed span.
  if (shortened !== rawPath) {
    const ci = parsedOthers.some((entry) => entry.windows);
    const collision = parsedOthers.some(
      (other) =>
        norm(other.raw, ci) !== norm(rawPath, ci) &&
        norm(shortenParsedPath(other, parsedOthers, maxChars), ci) === norm(shortened, ci),
    );
    if (collision) {
      const minTrailing = requiredTrailingCount(target, parsedOthers);
      if (minTrailing < target.segments.length) {
        const direct = joinWithMiddleEllipsis(
          target,
          target.segments.slice(target.segments.length - minTrailing),
        );
        return direct.length < rawPath.length ? direct : rawPath;
      }
      return rawPath;
    }
  }

  return shortened;
}

function disambiguateDuplicateAccessibleNames(
  group: readonly { parsed: ParsedWatchedPath; shortPath: string }[],
  maxChars: number,
): Map<string, string> {
  const result = new Map<string, string>();
  const ci = group.some((entry) => entry.parsed.windows);

  for (const entry of group) {
    const { parsed, shortPath } = entry;
    if (parsed.segments.length < 2) {
      result.set(parsed.raw, shortPath);
      continue;
    }

    // Find minimum trailing segments that distinguish this entry from all other entries in the duplicate-leaf group,
    // regardless of prefix (so C:\Projects\DCIM and D:\Projects\DCIM fall back to prefix-inclusive names).
    let needed = 2;
    let uniqueBySegments = true;
    for (const other of group) {
      if (norm(other.parsed.raw, ci) === norm(parsed.raw, ci)) continue;
      const shared = sharedTrailingCount(parsed, other.parsed, ci);
      if (shared >= parsed.segments.length) {
        uniqueBySegments = false;
        break;
      }
      needed = Math.max(needed, shared + 1);
    }

    if (uniqueBySegments && needed <= parsed.segments.length) {
      const tail = parsed.segments.slice(parsed.segments.length - needed).join(parsed.sep);
      if (tail.length <= maxChars) {
        result.set(parsed.raw, tail);
        continue;
      }
    }

    result.set(parsed.raw, shortPath);
  }

  // Verify no two distinct entries ended up with the same accessibleName; fall back to full raw path on collision.
  const counts = new Map<string, number>();
  for (const value of result.values()) {
    const key = norm(value, ci);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  for (const entry of group) {
    const current = result.get(entry.parsed.raw) ?? entry.parsed.raw;
    if ((counts.get(norm(current, ci)) ?? 0) > 1) {
      result.set(entry.parsed.raw, entry.parsed.raw);
    }
  }

  return result;
}

export function describeWatchedFolders(
  roots: readonly string[],
  maxChars: number = WATCHED_PATH_MAX_CHARS,
): WatchedFolderDisplay[] {
  const parsedList = roots.map(parseWatchedPath);
  const shortPaths = parsedList.map((parsed) => shortenWatchedPath(parsed.raw, roots, maxChars));

  const items = roots.map((root, index) => ({
    root,
    name: leafName(root) || root,
    parsed: parsedList[index],
    shortPath: shortPaths[index],
  }));

  // Group by case-insensitive leaf name when any entry with that leaf is a Windows path,
  // and exact leaf name when all entries with that leaf are POSIX paths.
  const exactGroups = new Map<string, typeof items>();
  const lowerGroups = new Map<string, typeof items>();
  for (const item of items) {
    const exactList = exactGroups.get(item.name);
    if (exactList) exactList.push(item);
    else exactGroups.set(item.name, [item]);

    const lowerKey = item.name.toLowerCase();
    const lowerList = lowerGroups.get(lowerKey);
    if (lowerList) lowerList.push(item);
    else lowerGroups.set(lowerKey, [item]);
  }

  const accessibleByRoot = new Map<string, string>();
  const handled = new Set<string>();

  for (const lowerGroup of lowerGroups.values()) {
    if (lowerGroup.some((item) => item.parsed.windows)) {
      if (lowerGroup.length > 1) {
        const mapped = disambiguateDuplicateAccessibleNames(lowerGroup, maxChars);
        for (const item of lowerGroup) {
          accessibleByRoot.set(item.root, mapped.get(item.root) ?? item.name);
          handled.add(item.root);
        }
      } else if (lowerGroup.length === 1) {
        accessibleByRoot.set(lowerGroup[0].root, lowerGroup[0].name);
        handled.add(lowerGroup[0].root);
      }
    }
  }

  for (const exactGroup of exactGroups.values()) {
    const remaining = exactGroup.filter((item) => !handled.has(item.root));
    if (remaining.length > 1) {
      const mapped = disambiguateDuplicateAccessibleNames(remaining, maxChars);
      for (const item of remaining) {
        accessibleByRoot.set(item.root, mapped.get(item.root) ?? item.name);
      }
    } else if (remaining.length === 1) {
      accessibleByRoot.set(remaining[0].root, remaining[0].name);
    }
  }

  return items.map((item) => ({
    root: item.root,
    name: item.name,
    shortPath: item.shortPath,
    accessibleName: accessibleByRoot.get(item.root) ?? item.name,
  }));
}
