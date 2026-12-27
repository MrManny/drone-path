import type { ArchiveFlightClipDto, ArchiveFlightDto } from '../../shared/ipc.js';

export function ownClipPath(flight: ArchiveFlightDto, path: string | null): string | null {
  return path !== null && flight.clips.some((clip) => clip.path === path) ? path : null;
}

export function flightOfClip(
  flights: readonly ArchiveFlightDto[],
  path: string | null,
): ArchiveFlightDto | undefined {
  return flights.find((flight) => flight.clips.some((clip) => clip.path === path));
}

export function clipOfPath(flights: readonly ArchiveFlightDto[], path: string | null): ArchiveFlightClipDto | undefined {
  return path === null ? undefined : flights.flatMap(({ clips }) => clips).find((clip) => clip.path === path);
}
