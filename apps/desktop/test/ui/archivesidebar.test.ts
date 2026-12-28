import { describe, expect, it } from 'vitest';

import type { ArchiveFlightClipDto, ArchiveFlightDto } from '../../shared/ipc.js';
import { archiveSidebar } from '../../ui/lib/archivesidebar.js';

function makeClip(path: string, cameraCreationTime: string | null): ArchiveFlightClipDto {
  return {
    path,
    mediaType: 'video',
    size: 1024,
    mtimeMs: 1000,
    status: 'no-gps',
    availability: 'online',
    video: null,
    cameraCreationTime,
    telemetry: null,
    bbox: null,
    track: [],
    error: null,
    splitFromKey: null,
  };
}

function makeFlight(
  flightId: string,
  cameraTimes: readonly (string | null)[],
  startMs?: number | null,
): ArchiveFlightDto {
  return {
    flightId,
    ...(startMs !== undefined ? { startMs } : {}),
    clips: cameraTimes.map((time, index) => makeClip(`E:\\Drone\\${flightId}\\DJI_000${index + 1}.MP4`, time)),
  };
}

function groupedIds(result: ReturnType<typeof archiveSidebar>) {
  return result.dates.map(([day, items]) => [day, items.map(({ flight }) => flight.flightId)]);
}

describe('archivesidebar', () => {
  it('groups by day and sorts by start, with undated flights last', () => {
    const flights = [
      makeFlight('late', ['2026-01-06T09:00:00Z']),
      makeFlight('undated', [null]),
      makeFlight('early', ['2026-01-05T08:00:00Z'], Date.parse('2026-01-05T08:00:00Z')),
    ];
    const oldest = archiveSidebar(flights, '', 'oldest');
    expect(groupedIds(oldest)).toEqual([
      ['2026-01-05', ['early']],
      ['2026-01-06', ['late']],
      [null, ['undated']],
    ]);
    expect(oldest.items.map(({ flight, day }) => [flight.flightId, day])).toEqual([
      ['early', '2026-01-05'],
      ['late', '2026-01-06'],
      ['undated', null],
    ]);
    expect(oldest.matchCount).toBe(3);
    const newest = archiveSidebar(flights, '', 'newest');
    expect(groupedIds(newest).map(([day]) => day)).toEqual([
      '2026-01-06',
      '2026-01-05',
      null,
    ]);
    expect(newest.items.map(({ flight }) => flight.flightId)).toEqual(['late', 'early', 'undated']);
  });

  it.for([
    { name: 'startMs is null', startMs: null },
    { name: 'startMs is absent', startMs: undefined },
  ])('falls back to a later clip camera time when $name', ({ startMs }) => {
    const flight = makeFlight('overview', [null, '2026-01-07T12:00:00Z'], startMs);
    const { dates } = archiveSidebar([flight], '', 'oldest');
    expect(dates).toHaveLength(1);
    expect(dates[0][0]).toBe('2026-01-07');
    expect(dates[0][1][0].start).toBe(Date.parse('2026-01-07T12:00:00Z'));
  });

  it('keeps only flights with matching clip names and counts the matches', () => {
    const flights = [makeFlight('a', ['2026-01-05T08:00:00Z', null]), makeFlight('b', [null])];
    const result = archiveSidebar(flights, ' dji_0002 ', 'oldest');
    expect(groupedIds(result)).toEqual([['2026-01-05', ['a']]]);
    expect(result.matchCount).toBe(1);
    expect([...(result.dates[0][1][0].matches ?? [])]).toEqual(['E:\\Drone\\a\\DJI_0002.MP4']);
  });

  it('matches and sorts flights by custom flight name and falls back when unnamed', () => {
    const flights: ArchiveFlightDto[] = [
      { ...makeFlight('a', ['2026-01-05T08:00:00Z', null]), name: 'Hochosterwitz Castle' },
      { ...makeFlight('b', ['2026-01-06T08:00:00Z']), name: 'Dolomites Pass' },
      makeFlight('c', ['2026-01-07T08:00:00Z']),
    ];
    const searched = archiveSidebar(flights, 'hochosterwitz', 'newest');
    expect(searched.items.map(({ flight }) => flight.flightId)).toEqual(['a']);
    expect(searched.matchCount).toBe(2);

    const byName = archiveSidebar(flights, '', 'name');
    expect(byName.items.map(({ flight, name }) => [flight.flightId, name])).toEqual([
      ['c', 'DJI_0001.MP4'],
      ['b', 'Dolomites Pass'],
      ['a', 'Hochosterwitz Castle'],
    ]);
  });
});
