import type { ArchiveClip, ArchiveFlight, FlightListClip } from 'drone-path-archive/query';
import type { ScanRecord } from 'drone-path-archive/scanner';

export type ArchiveFieldMode = 'scan' | 'clip' | 'flight';

const VIDEO_SUBFIELDS = ['durationSec', 'width', 'height', 'fps', 'frames'] as const;
export type VideoSubfield = (typeof VIDEO_SUBFIELDS)[number];
const VIDEO_SUBFIELD_SET: ReadonlySet<string> = new Set(VIDEO_SUBFIELDS);

const DEFAULT_VIDEO_SUBFIELDS: readonly VideoSubfield[] = ['durationSec'];

const SCAN_TOP_FIELDS = [
  'path',
  'mediaType',
  'size',
  'mtimeMs',
  'status',
  'video',
  'photo',
  'cameraCreationTime',
  'telemetry',
  'bbox',
  'track',
  'error',
] as const;

const CLIP_TOP_FIELDS = [...SCAN_TOP_FIELDS, 'availability', 'tags'] as const;
const FLIGHT_TOP_FIELDS = [...CLIP_TOP_FIELDS, 'splitFromKey'] as const;

export type ArchiveTopField = (typeof FLIGHT_TOP_FIELDS)[number];

const ALLOWED_FIELDS_BY_MODE: Record<ArchiveFieldMode, ReadonlySet<string>> = {
  scan: new Set(SCAN_TOP_FIELDS),
  clip: new Set(CLIP_TOP_FIELDS),
  flight: new Set(FLIGHT_TOP_FIELDS),
};

export type ArchiveFieldSelection =
  | { kind: 'default' }
  | { kind: 'all' }
  | {
      kind: 'fields';
      fields: ReadonlySet<ArchiveTopField>;
      videoSubfields: ReadonlySet<VideoSubfield>;
    };

export function parseArchiveFields(raw: string, mode: ArchiveFieldMode = 'clip'): ArchiveFieldSelection {
  const tokens = raw.split(',').map((token) => token.trim());
  if (tokens.some((token) => token.length === 0)) {
    throw new Error('expected non-empty field names in --fields');
  }
  if (tokens.includes('all')) {
    if (tokens.length > 1) {
      throw new Error("cannot combine 'all' with other fields in --fields");
    }
    return { kind: 'all' };
  }

  const allowed = ALLOWED_FIELDS_BY_MODE[mode];
  const fields = new Set<ArchiveTopField>();
  const videoSubfields = new Set<VideoSubfield>();

  for (const token of tokens) {
    if (token.startsWith('video.')) {
      const subfield = token.slice('video.'.length);
      if (!VIDEO_SUBFIELD_SET.has(subfield)) {
        throw new Error(`unknown --fields field: ${token}`);
      }
      videoSubfields.add(subfield as VideoSubfield);
      continue;
    }
    if (!allowed.has(token)) {
      throw new Error(`unknown --fields field: ${token}`);
    }
    fields.add(token as ArchiveTopField);
  }

  return { kind: 'fields', fields, videoSubfields };
}

export function resolveArchiveFieldSelection(
  raw: string | undefined,
  json: boolean | undefined,
  mode: ArchiveFieldMode,
): ArchiveFieldSelection {
  if (raw === undefined) return { kind: 'default' };
  if (!json) throw new Error('--fields requires --json');
  return parseArchiveFields(raw, mode);
}

export function fieldsNeedTrack(selection: ArchiveFieldSelection): boolean {
  return selection.kind === 'all' || (selection.kind === 'fields' && selection.fields.has('track'));
}

function projectVideoSubfields(
  video: ScanRecord['video'],
  subfields: ReadonlySet<VideoSubfield> | readonly VideoSubfield[],
): Record<string, unknown> | null {
  if (video === null) return null;
  const projected: Record<string, unknown> = {};
  for (const key of subfields) {
    projected[key] = video[key];
  }
  return projected;
}

type ProjectableRecord = ScanRecord | ArchiveClip | FlightListClip;

function assignField(
  target: Record<string, unknown>,
  source: ProjectableRecord,
  field: ArchiveTopField,
): void {
  const record = source as unknown as Record<string, unknown>;
  if (!Object.hasOwn(record, field)) return;
  const value = record[field];
  if (value !== undefined) target[field] = value;
}

function projectDefaultRecord(record: ProjectableRecord, mode: ArchiveFieldMode): Record<string, unknown> {
  const projected: Record<string, unknown> = {};
  assignField(projected, record, 'path');
  assignField(projected, record, 'mediaType');
  if (mode === 'scan') {
    assignField(projected, record, 'status');
    assignField(projected, record, 'cameraCreationTime');
    if (record.video !== null) {
      projected.video = projectVideoSubfields(record.video, DEFAULT_VIDEO_SUBFIELDS);
    }
    if (record.error !== null) {
      projected.error = record.error;
    }
    return projected;
  }

  const clip = record as ArchiveClip | FlightListClip;
  if (clip.availability !== 'online') {
    projected.availability = clip.availability;
  }
  assignField(projected, clip, 'cameraCreationTime');
  if (clip.tags.length > 0) {
    projected.tags = clip.tags;
  }
  if (clip.video !== null) {
    projected.video = projectVideoSubfields(clip.video, DEFAULT_VIDEO_SUBFIELDS);
  }
  if (mode === 'flight') {
    const flightClip = clip as FlightListClip;
    if (flightClip.splitFromKey !== null) {
      projected.splitFromKey = flightClip.splitFromKey;
    }
  }
  return projected;
}

function projectRecord(
  record: ProjectableRecord,
  selection: ArchiveFieldSelection,
  mode: ArchiveFieldMode,
): unknown {
  if (selection.kind === 'all') return record;
  if (selection.kind === 'default') return projectDefaultRecord(record, mode);

  const projected: Record<string, unknown> = {};
  for (const field of selection.fields) {
    if (field === 'video') {
      projected.video = record.video;
    } else {
      assignField(projected, record, field);
    }
  }
  if (!selection.fields.has('video') && selection.videoSubfields.size > 0) {
    projected.video = projectVideoSubfields(record.video, selection.videoSubfields);
  }
  return projected;
}

export function projectScanRecord(record: ScanRecord, selection: ArchiveFieldSelection): unknown {
  return projectRecord(record, selection, 'scan');
}

export function projectArchiveClip(clip: ArchiveClip, selection: ArchiveFieldSelection): unknown {
  return projectRecord(clip, selection, 'clip');
}

export function projectArchiveFlight(
  flight: ArchiveFlight,
  selection: ArchiveFieldSelection,
): Omit<ArchiveFlight, 'clips'> & { clips: unknown[] } {
  if (selection.kind === 'all') return flight;
  return {
    ...flight,
    clips: flight.clips.map((clip) => projectRecord(clip, selection, 'flight')),
  };
}

export function projectArchiveMatch<T extends { clip: ArchiveClip }>(
  match: T,
  selection: ArchiveFieldSelection,
): Omit<T, 'clip'> & { clip: unknown } {
  if (selection.kind === 'all') return match;
  if (selection.kind === 'default') {
    return {
      ...match,
      clip: { path: match.clip.path },
    };
  }
  return {
    ...match,
    clip: projectRecord(match.clip, selection, 'clip'),
  };
}
