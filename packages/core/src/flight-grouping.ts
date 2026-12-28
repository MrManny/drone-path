import { createHash } from 'node:crypto';
import path from 'node:path';

import { haversineM } from './geo.js';
import type { LatLon } from './geo.js';

interface TimedFix extends LatLon {
  tSec: number;
}

export interface FlightClip {
  key: string;
  size: number;
  startMs: number | null;
  durationSec: number | null;
  mediaType?: 'video' | 'photo';
  firstFix?: TimedFix;
  lastFix?: TimedFix;
}

export interface FlightMembership {
  key: string;
  flightId: string;
  order: number;
  splitFromKey: string | null;
}

interface TimedClip extends FlightClip {
  startMs: number;
  endMs: number;
  sequence: number;
}

const SPLIT_MIN_BYTES = 3_800_000_000;
const SPLIT_MAX_BYTES = 4_300_000_000;
// MP4 creation tags may have only whole-second precision.
const CLOCK_TOLERANCE_MS = 1000;
// DJI clip numbers have four digits and wrap from 9999 to 0000.
const CLIP_SEQUENCE_MODULUS = 10_000;
const FIX_MAX_START_OFFSET_SEC = 5;
const REMAINING_MIN_SEC = -1;
const REMAINING_MAX_SEC = 5;
const SPLIT_MAX_GAP_MS = 3000;
const SPLIT_MAX_DISTANCE_M = 30;
const SPLIT_MAX_REMAINING_SEC = 2;
const SPLIT_MAX_START_OFFSET_SEC = 2;
// The user manual documents this as "gaps over 45 seconds start a new flight".
const FLIGHT_MAX_GAP_MS = 45_000;
const FLIGHT_MAX_DISTANCE_M = 100;
// Photos attach to a flight within the same gap that would otherwise start a new flight.
const PHOTO_FLIGHT_MAX_GAP_MS = FLIGHT_MAX_GAP_MS;
const PHOTO_FLIGHT_MAX_DISTANCE_M = 500;
const FLIGHT_MIN_LAUNCH_DISTANCE_M = 12;
const FLIGHT_SHORT_GAP_MS = 10_000;
const FLIGHT_RETURN_RADIUS_M = 150;

function groupableClip(clip: FlightClip): (TimedClip & { stream: string }) | null {
  const { key, startMs, durationSec } = clip;
  if (startMs === null || durationSec === null || !Number.isFinite(startMs) ||
      !Number.isFinite(durationSec) || durationSec <= 0) return null;
  const name = path.basename(key);
  const legacy = /^DJI_(\d{4})\.mp4$/iu.exec(name);
  const fly = /^dji_fly_\d{8}_\d{6}_(\d{4})_\d+_video\.mp4$/iu.exec(name);
  const match = legacy ?? fly;
  if (!match) return null;
  return {
    ...clip, startMs, endMs: startMs + durationSec * 1000,
    sequence: Number(match[1]),
    stream: JSON.stringify([path.dirname(key), legacy ? 'dji' : 'dji_fly']),
  };
}

function newFlight(key: string): FlightMembership {
  const id = createHash('sha256').update(key).digest('hex');
  return { key, flightId: id, order: 0, splitFromKey: null };
}

function continuation(previous: TimedClip, next: TimedClip, launch?: TimedFix): 'split' | 'flight' | null {
  const { firstFix: previousStart, lastFix } = previous;
  const { firstFix: nextStart } = next;
  const remainingSec = (previous.endMs - previous.startMs) / 1000 - (lastFix?.tSec ?? 0);
  if (!launch || !previousStart || !lastFix || !nextStart ||
      previousStart.tSec > FIX_MAX_START_OFFSET_SEC || nextStart.tSec > FIX_MAX_START_OFFSET_SEC ||
      remainingSec < REMAINING_MIN_SEC || remainingSec > REMAINING_MAX_SEC) return null;
  const gap = next.startMs - previous.endMs;
  if (gap < -CLOCK_TOLERANCE_MS || next.startMs === previous.startMs ||
      next.sequence !== (previous.sequence + 1) % CLIP_SEQUENCE_MODULUS) return null;
  const distance = haversineM(lastFix, nextStart);
  if (previous.size >= SPLIT_MIN_BYTES && previous.size <= SPLIT_MAX_BYTES &&
      gap <= SPLIT_MAX_GAP_MS && distance <= SPLIT_MAX_DISTANCE_M &&
      remainingSec <= SPLIT_MAX_REMAINING_SEC && nextStart.tSec <= SPLIT_MAX_START_OFFSET_SEC) return 'split';
  // A return to the first clip's start can mark a landing or battery change.
  if (gap <= FLIGHT_MAX_GAP_MS && distance <= FLIGHT_MAX_DISTANCE_M &&
      haversineM(launch, lastFix) > FLIGHT_MIN_LAUNCH_DISTANCE_M &&
      (gap <= FLIGHT_SHORT_GAP_MS || haversineM(launch, nextStart) <= FLIGHT_RETURN_RADIUS_M)) return 'flight';
  return null;
}

function competingClips(clips: readonly TimedClip[]): Set<string> {
  const competing = new Set<string>();
  let latestEnding = clips[0];
  for (const clip of clips.slice(1)) {
    if (clip.startMs === latestEnding.startMs || clip.startMs < latestEnding.endMs - CLOCK_TOLERANCE_MS) {
      competing.add(clip.key);
      competing.add(latestEnding.key);
    }
    if (clip.endMs > latestEnding.endMs) latestEnding = clip;
  }
  return competing;
}

function groupStream(clips: TimedClip[], memberships: Map<string, FlightMembership>): void {
  clips.sort((a, b) => a.startMs - b.startMs || compareKeys(a.key, b.key));
  const competing = competingClips(clips);
  let launch = clips[0].firstFix;
  for (const [index, clip] of clips.entries()) {
    const previous = clips[index - 1];
    const link = previous && !competing.has(previous.key) && !competing.has(clip.key)
      ? continuation(previous, clip, launch)
      : null;
    if (link) {
      const prior = memberships.get(previous.key)!;
      memberships.set(clip.key, {
        key: clip.key, flightId: prior.flightId, order: prior.order + 1,
        splitFromKey: link === 'split' ? previous.key : null,
      });
    } else {
      launch = clip.firstFix;
    }
  }
}

function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isPhotoClip(clip: FlightClip): boolean {
  if (clip.mediaType === 'photo') return true;
  if (clip.mediaType === 'video') return false;
  const lower = clip.key.toLowerCase();
  return lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.dng');
}

interface VideoFlightSpan {
  flightId: string;
  dir: string;
  clips: Array<{ startMs: number; endMs: number; fixes: LatLon[] }>;
}

function collectVideoSpans(
  clips: readonly FlightClip[],
  memberships: ReadonlyMap<string, FlightMembership>,
): Map<string, Map<string, VideoFlightSpan>> {
  const flightsByDir = new Map<string, Map<string, VideoFlightSpan>>();
  for (const clip of clips) {
    if (isPhotoClip(clip)) continue;
    const { startMs, durationSec, firstFix, lastFix } = clip;
    if (startMs === null || durationSec === null || !Number.isFinite(startMs) ||
        !Number.isFinite(durationSec) || durationSec <= 0) continue;
    const fixes: LatLon[] = [];
    if (firstFix) fixes.push(firstFix);
    if (lastFix) fixes.push(lastFix);
    if (fixes.length === 0) continue;

    const membership = memberships.get(clip.key);
    if (!membership) continue;
    const dir = path.dirname(clip.key);
    let dirFlights = flightsByDir.get(dir);
    if (!dirFlights) {
      dirFlights = new Map();
      flightsByDir.set(dir, dirFlights);
    }
    let span = dirFlights.get(membership.flightId);
    if (!span) {
      span = { flightId: membership.flightId, dir, clips: [] };
      dirFlights.set(membership.flightId, span);
    }
    span.clips.push({ startMs, endMs: startMs + durationSec * 1000, fixes });
  }
  return flightsByDir;
}

function timeGapMs(timeMs: number, startMs: number, endMs: number): number {
  if (timeMs < startMs) return startMs - timeMs;
  if (timeMs > endMs) return timeMs - endMs;
  return 0;
}

interface PhotoFlightCandidate {
  flightId: string;
  timeGapMs: number;
  distanceM: number;
}

function isBetterCandidate(candidate: PhotoFlightCandidate, best: PhotoFlightCandidate | null): boolean {
  if (!best) return true;
  if (candidate.timeGapMs !== best.timeGapMs) return candidate.timeGapMs < best.timeGapMs;
  if (candidate.distanceM !== best.distanceM) return candidate.distanceM < best.distanceM;
  return compareKeys(candidate.flightId, best.flightId) < 0;
}

function bestFlightForPhoto(
  photoMs: number,
  photoFix: LatLon,
  dirFlights: ReadonlyMap<string, VideoFlightSpan>,
): string | null {
  let best: PhotoFlightCandidate | null = null;
  for (const span of dirFlights.values()) {
    let minTimeGapMs = Infinity;
    let minDistanceM = Infinity;
    for (const video of span.clips) {
      const gapMs = timeGapMs(photoMs, video.startMs, video.endMs);
      if (gapMs < minTimeGapMs) minTimeGapMs = gapMs;
      for (const fix of video.fixes) {
        const distanceM = haversineM(photoFix, fix);
        if (distanceM < minDistanceM) minDistanceM = distanceM;
      }
    }
    if (minTimeGapMs > PHOTO_FLIGHT_MAX_GAP_MS || minDistanceM > PHOTO_FLIGHT_MAX_DISTANCE_M) continue;
    const candidate = { flightId: span.flightId, timeGapMs: minTimeGapMs, distanceM: minDistanceM };
    if (isBetterCandidate(candidate, best)) best = candidate;
  }
  return best?.flightId ?? null;
}

function renumberFlights(
  clips: readonly FlightClip[],
  memberships: Map<string, FlightMembership>,
  flightIds: ReadonlySet<string>,
): void {
  const startMsByKey = new Map<string, number>();
  for (const clip of clips) {
    if (clip.startMs !== null && Number.isFinite(clip.startMs)) {
      startMsByKey.set(clip.key, clip.startMs);
    }
  }

  const membersByFlight = new Map<string, FlightMembership[]>();
  for (const membership of memberships.values()) {
    if (!flightIds.has(membership.flightId)) continue;
    const list = membersByFlight.get(membership.flightId);
    if (list) list.push(membership);
    else membersByFlight.set(membership.flightId, [membership]);
  }
  for (const members of membersByFlight.values()) {
    members.sort((a, b) => {
      const aTime = startMsByKey.get(a.key) ?? Infinity;
      const bTime = startMsByKey.get(b.key) ?? Infinity;
      return aTime - bTime || compareKeys(a.key, b.key);
    });
    for (let i = 0; i < members.length; i += 1) {
      members[i] = { ...members[i], order: i };
      memberships.set(members[i].key, members[i]);
    }
  }
}

function attachPhotosToFlights(
  clips: readonly FlightClip[],
  memberships: Map<string, FlightMembership>,
): void {
  const flightsByDir = collectVideoSpans(clips, memberships);
  const touchedFlights = new Set<string>();
  for (const clip of clips) {
    if (!isPhotoClip(clip)) continue;
    const { startMs, firstFix } = clip;
    if (startMs === null || !Number.isFinite(startMs) || !firstFix) continue;

    const dirFlights = flightsByDir.get(path.dirname(clip.key));
    if (!dirFlights || dirFlights.size === 0) continue;

    const flightId = bestFlightForPhoto(startMs, firstFix, dirFlights);
    if (flightId === null) continue;
    memberships.set(clip.key, { key: clip.key, flightId, order: 0, splitFromKey: null });
    touchedFlights.add(flightId);
  }

  if (touchedFlights.size > 0) renumberFlights(clips, memberships, touchedFlights);
}

/** Infer flights from the available camera tags and GPS fixes in one library snapshot. */
export function groupFlights(clips: readonly FlightClip[]): FlightMembership[] {
  const memberships = new Map(clips.map(({ key }) => [key, newFlight(key)]));
  const streams = new Map<string, TimedClip[]>();
  for (const clip of clips) {
    const candidate = groupableClip(clip);
    if (!candidate) continue;
    const stream = streams.get(candidate.stream);
    if (stream) stream.push(candidate);
    else streams.set(candidate.stream, [candidate]);
  }
  for (const stream of streams.values()) groupStream(stream, memberships);
  attachPhotosToFlights(clips, memberships);
  return [...memberships.values()].sort((a, b) => compareKeys(a.key, b.key));
}
