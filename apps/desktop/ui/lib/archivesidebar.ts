import { leafName } from '../../shared/errors.js';
import type { ArchiveFlightDto } from '../../shared/ipc.js';
import { archiveClipMatcher, clipSearchCandidate, flightDurationSec, flightStartMs } from './archivefilters.js';

export type ArchiveSort = 'newest' | 'oldest' | 'longest' | 'name';
export type ArchiveGrouping = 'date' | 'none';

export function flightDisplayName(flight: ArchiveFlightDto): string {
  if (flight.name) return flight.name;
  return flight.clips.length > 0 ? leafName(flight.clips[0].path) : flight.flightId;
}

export function archiveSidebar(
  flights: readonly ArchiveFlightDto[], search: string, sort: ArchiveSort, exactTags: readonly string[] = [],
) {
  const matchesClip = archiveClipMatcher(search, exactTags);
  let matchCount = 0;
  const visible = flights.flatMap((flight) => {
    if (flight.clips.length === 0) return [];
    const matches = matchesClip
      ? new Set(
          flight.clips
            .filter((clip) => matchesClip(clipSearchCandidate(clip, flight.startMs, flight.name)))
            .map(({ path }) => path),
        )
      : null;
    if (matches?.size === 0) return [];
    matchCount += matches?.size ?? flight.clips.length;
    const start = flightStartMs(flight);
    const day = start === null ? null : new Date(start).toISOString().split('T')[0];
    const duration = flightDurationSec(flight);
    const name = flightDisplayName(flight);
    return [{ flight, matches, start, day, duration, name }];
  });

  visible.sort((a, b) => {
    if (sort === 'longest') {
      if (b.duration !== a.duration) return b.duration - a.duration;
      if (a.start === null) return b.start === null ? 0 : 1;
      if (b.start === null) return -1;
      return b.start - a.start;
    }
    if (sort === 'name') {
      const cmp = a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
      if (cmp !== 0) return cmp;
      return (b.start ?? 0) - (a.start ?? 0);
    }
    if (a.start === null) return b.start === null ? 0 : 1;
    if (b.start === null) return -1;
    return sort === 'oldest' ? a.start - b.start : b.start - a.start;
  });

  const dates = new Map<string | null, typeof visible>();
  for (const item of visible) {
    const group = dates.get(item.day);
    if (group) group.push(item);
    else dates.set(item.day, [item]);
  }
  return { dates: [...dates], items: visible, matchCount };
}
