import { leafName } from '../../shared/errors.js';
import type { ArchiveFlightDto } from '../../shared/ipc.js';
import { flightStartMs } from './archivefilters.js';

export type ArchiveSort = 'oldest' | 'newest';
export type ArchiveGrouping = 'date' | 'none';

export function archiveSidebar(flights: readonly ArchiveFlightDto[], search: string, sort: ArchiveSort) {
  const needle = search.trim().toLowerCase();
  let matchCount = 0;
  const visible = flights.flatMap((flight) => {
    if (flight.clips.length === 0) return [];
    const matches = needle
      ? new Set(flight.clips
          .map(({ path }) => path)
          .filter((path) => leafName(path).toLowerCase().includes(needle)))
      : null;
    if (matches?.size === 0) return [];
    matchCount += matches?.size ?? flight.clips.length;
    const start = flightStartMs(flight);
    const day = start === null ? null : new Date(start).toISOString().split('T')[0];
    return [{ flight, matches, start, day }];
  });

  visible.sort((a, b) => {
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
