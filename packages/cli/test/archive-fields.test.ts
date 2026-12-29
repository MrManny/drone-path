import { describe, expect, it } from 'vitest';

import type { ArchiveClip, ArchiveFlight, ArchiveSegment, NearHit, PointShotMatch } from 'drone-path-archive/query';
import type { ScanRecord } from 'drone-path-archive/scanner';

import {
  fieldsNeedTrack,
  parseArchiveFields,
  projectArchiveClip,
  projectArchiveFlight,
  projectArchiveMatch,
  projectScanRecord,
  resolveArchiveFieldSelection,
} from '../src/archive-fields.js';
import type { ArchiveFieldMode } from '../src/archive-fields.js';

const sampleVideo: NonNullable<ScanRecord['video']> = {
  fps: { num: 30, den: 1, value: 30, str: '30' },
  frames: 900,
  width: 3840,
  height: 2160,
  durationSec: 30,
};

const sampleScanVideoRecord: ScanRecord = {
  path: '/footage/DJI_0001.MP4',
  mediaType: 'video',
  size: 123456,
  mtimeMs: 1700000000000,
  status: 'ok',
  video: sampleVideo,
  cameraCreationTime: '2026-06-15T10:00:00Z',
  telemetry: {
    source: 'cammeta',
    method: 'dvtm-packets',
    fixCount: 30,
    noLock: 0,
    trackDistanceM: 120.5,
  },
  bbox: { minLat: 46.6, minLon: 14.2, maxLat: 46.61, maxLon: 14.21 },
  track: [[{ lat: 46.6, lon: 14.2, tSec: 0 }, { lat: 46.61, lon: 14.21, tSec: 30 }]],
  error: null,
};

const samplePhotoRecord: ScanRecord = {
  path: '/footage/DJI_0002.JPG',
  mediaType: 'photo',
  size: 54321,
  mtimeMs: 1700000005000,
  status: 'ok',
  video: null,
  photo: {
    altAbs: 612.4,
    altRel: 45.2,
    gimbalYawDeg: 180,
    gimbalPitchDeg: -25,
    gimbalRollDeg: 0,
  },
  cameraCreationTime: '2026-06-15T10:05:00Z',
  telemetry: {
    source: 'xmp',
    method: 'photo-xmp',
    fixCount: 1,
    noLock: 0,
    trackDistanceM: 0,
  },
  bbox: { minLat: 46.6, minLon: 14.2, maxLat: 46.6, maxLon: 14.2 },
  track: [[{ lat: 46.6, lon: 14.2, tSec: 0 }]],
  error: null,
};

const sampleClip: ArchiveClip = {
  ...sampleScanVideoRecord,
  availability: 'online',
  tags: ['Castle', 'Golden hour'],
};

const samplePhotoClip: ArchiveClip = {
  ...samplePhotoRecord,
  availability: 'offline',
  tags: [],
};

describe('parseArchiveFields and resolveArchiveFieldSelection', () => {
  it('defaults to lean selection when --fields is omitted', () => {
    expect(resolveArchiveFieldSelection(undefined, false, 'clip')).toEqual({ kind: 'default' });
    expect(resolveArchiveFieldSelection(undefined, true, 'scan')).toEqual({ kind: 'default' });
  });

  it('rejects --fields without --json in every mode', () => {
    for (const mode of ['scan', 'clip', 'flight'] as const) {
      expect(() => resolveArchiveFieldSelection('path', false, mode)).toThrow('--fields requires --json');
      expect(() => resolveArchiveFieldSelection('all', undefined, mode)).toThrow('--fields requires --json');
    }
  });

  it('parses trimmed comma-separated fields and dotted video.* subfields', () => {
    const selection = parseArchiveFields(' path , video.durationSec , video.fps , tags ');
    expect(selection.kind).toBe('fields');
    if (selection.kind === 'fields') {
      expect([...selection.fields]).toEqual(['path', 'tags']);
      expect([...selection.videoSubfields]).toEqual(['durationSec', 'fps']);
    }
    expect(fieldsNeedTrack(selection)).toBe(false);
  });

  it('detects when track data is required', () => {
    expect(fieldsNeedTrack({ kind: 'default' })).toBe(false);
    expect(fieldsNeedTrack(parseArchiveFields('path,telemetry,video.width'))).toBe(false);
    expect(fieldsNeedTrack(parseArchiveFields('path,track'))).toBe(true);
    expect(fieldsNeedTrack(parseArchiveFields('all'))).toBe(true);
  });

  it.each<[string, ArchiveFieldMode, string]>([
    ['', 'clip', 'expected non-empty field names in --fields'],
    ['   ', 'clip', 'expected non-empty field names in --fields'],
    ['path,', 'clip', 'expected non-empty field names in --fields'],
    [',path', 'clip', 'expected non-empty field names in --fields'],
    ['path,,tags', 'clip', 'expected non-empty field names in --fields'],
    ['all,path', 'clip', "cannot combine 'all' with other fields in --fields"],
    ['path,all', 'scan', "cannot combine 'all' with other fields in --fields"],
    ['unknownField', 'clip', 'unknown --fields field: unknownField'],
    ['video.', 'clip', 'unknown --fields field: video.'],
    ['video.bogus', 'clip', 'unknown --fields field: video.bogus'],
    ['video.rotationDeg', 'clip', 'unknown --fields field: video.rotationDeg'],
    ['.fps', 'clip', 'unknown --fields field: .fps'],
    ['constructor', 'clip', 'unknown --fields field: constructor'],
    ['__proto__', 'clip', 'unknown --fields field: __proto__'],
    ['toString', 'clip', 'unknown --fields field: toString'],
    ['valueOf', 'clip', 'unknown --fields field: valueOf'],
    ['hasOwnProperty', 'clip', 'unknown --fields field: hasOwnProperty'],
    ['video.constructor', 'clip', 'unknown --fields field: video.constructor'],
    ['video.__proto__', 'clip', 'unknown --fields field: video.__proto__'],
    ['video.toString', 'clip', 'unknown --fields field: video.toString'],
    ['availability', 'scan', 'unknown --fields field: availability'],
    ['tags', 'scan', 'unknown --fields field: tags'],
    ['splitFromKey', 'scan', 'unknown --fields field: splitFromKey'],
    ['splitFromKey', 'clip', 'unknown --fields field: splitFromKey'],
  ])('rejects invalid --fields %j in %s mode', (raw, mode, expectedMessage) => {
    expect(() => parseArchiveFields(raw, mode)).toThrow(expectedMessage);
  });
});

describe('lean default projections', () => {
  it('projects query clips conditionally omitting online availability, empty tags, and null video', () => {
    expect(projectArchiveClip(sampleClip, { kind: 'default' })).toEqual({
      path: sampleClip.path,
      mediaType: 'video',
      cameraCreationTime: sampleClip.cameraCreationTime,
      tags: ['Castle', 'Golden hour'],
      video: { durationSec: 30 },
    });

    expect(projectArchiveClip(samplePhotoClip, { kind: 'default' })).toEqual({
      path: samplePhotoClip.path,
      mediaType: 'photo',
      availability: 'offline',
      cameraCreationTime: samplePhotoClip.cameraCreationTime,
    });
  });

  it('projects scan records with status and conditional video/error while omitting availability and tags', () => {
    expect(projectScanRecord(sampleScanVideoRecord, { kind: 'default' })).toEqual({
      path: sampleScanVideoRecord.path,
      mediaType: 'video',
      status: 'ok',
      cameraCreationTime: sampleScanVideoRecord.cameraCreationTime,
      video: { durationSec: 30 },
    });

    const failedPhoto: ScanRecord = {
      ...samplePhotoRecord,
      status: 'error',
      error: 'corrupt header',
    };
    expect(projectScanRecord(failedPhoto, { kind: 'default' })).toEqual({
      path: failedPhoto.path,
      mediaType: 'photo',
      status: 'error',
      cameraCreationTime: failedPhoto.cameraCreationTime,
      error: 'corrupt header',
    });
  });

  it('projects grouped flights keeping flightId, optional name, and non-null splitFromKey only', () => {
    const flight: ArchiveFlight = {
      flightId: 'flight-1',
      name: 'Morning flight',
      clips: [
        { ...sampleClip, splitFromKey: null },
        { ...samplePhotoClip, splitFromKey: 'prev.mp4' },
      ],
    };
    expect(projectArchiveFlight(flight, { kind: 'default' })).toEqual({
      flightId: 'flight-1',
      name: 'Morning flight',
      clips: [
        {
          path: sampleClip.path,
          mediaType: 'video',
          cameraCreationTime: sampleClip.cameraCreationTime,
          tags: ['Castle', 'Golden hour'],
          video: { durationSec: 30 },
        },
        {
          path: samplePhotoClip.path,
          mediaType: 'photo',
          availability: 'offline',
          cameraCreationTime: samplePhotoClip.cameraCreationTime,
          splitFromKey: 'prev.mp4',
        },
      ],
    });
  });

  it('preserves top-level match fields for segment, near, and shots-at while collapsing default clip to { path }', () => {
    const segment: ArchiveSegment = {
      type: 'smooth-glide',
      startSec: 2,
      endSec: 12,
      durationSec: 10,
      smoothness: 0.91,
      exposureStable: true,
      meanSpeedMps: 4.2,
      meanYawRateDegPerSec: 0.3,
      clip: sampleClip,
    };
    const nearHit: NearHit = {
      clip: sampleClip,
      tSec: 5,
      distanceM: 0,
      matchType: 'gaze',
      footprint: [{ lat: 46.6, lon: 14.2 }],
    };
    const shot: PointShotMatch = {
      clip: sampleClip,
      clipKey: sampleClip.path,
      availability: 'online',
      startSec: 10,
      endSec: 18,
      durationSec: 8,
      motionType: 'smooth-glide',
      smoothness: 0.92,
      meanCenterDistancePct: 12.5,
      framingStability: 0.97,
      closestSampleTimeSec: 14,
      footprint: [{ lat: 46.6, lon: 14.2 }],
    };

    const minimalClip = { path: sampleClip.path };
    expect(projectArchiveMatch(segment, { kind: 'default' })).toEqual({ ...segment, clip: minimalClip });
    expect(projectArchiveMatch(nearHit, { kind: 'default' })).toEqual({ ...nearHit, clip: minimalClip });
    expect(projectArchiveMatch(shot, { kind: 'default' })).toEqual({ ...shot, clip: minimalClip });
  });
});

describe('--fields custom selection and all', () => {
  it('emits explicitly requested fields unconditionally even when null, empty, or online', () => {
    const clipSel = parseArchiveFields('availability,tags,video,error');
    expect(projectArchiveClip(
      { ...samplePhotoClip, availability: 'online', tags: [] },
      clipSel,
    )).toEqual({
      availability: 'online',
      tags: [],
      video: null,
      error: null,
    });

    const flight: ArchiveFlight = {
      flightId: 'f1',
      clips: [{ ...sampleClip, splitFromKey: null }],
    };
    expect(projectArchiveFlight(flight, parseArchiveFields('path,splitFromKey', 'flight'))).toEqual({
      flightId: 'f1',
      clips: [{ path: sampleClip.path, splitFromKey: null }],
    });
  });

  it('selects dotted video.* subfields without bare video and handles video: null', () => {
    const selection = parseArchiveFields('path,video.fps,video.frames');
    expect(projectArchiveClip(sampleClip, selection)).toEqual({
      path: sampleClip.path,
      video: { fps: sampleVideo.fps, frames: 900 },
    });
    expect(projectArchiveClip(samplePhotoClip, selection)).toEqual({
      path: samplePhotoClip.path,
      video: null,
    });
  });

  it('emits full video when bare video is requested alongside video.* subfields', () => {
    const selection = parseArchiveFields('path,video,video.fps');
    expect(projectArchiveClip(sampleClip, selection)).toEqual({
      path: sampleClip.path,
      video: sampleVideo,
    });
  });

  it('selects requested top-level fields per mode and omits undefined optional fields', () => {
    const scanSel = parseArchiveFields('path,status,size,mtimeMs,telemetry,bbox,photo,error', 'scan');
    expect(projectScanRecord(samplePhotoRecord, scanSel)).toEqual({
      path: samplePhotoRecord.path,
      status: 'ok',
      size: 54321,
      mtimeMs: 1700000005000,
      telemetry: samplePhotoRecord.telemetry,
      bbox: samplePhotoRecord.bbox,
      photo: samplePhotoRecord.photo,
      error: null,
    });
    expect(projectScanRecord(sampleScanVideoRecord, scanSel)).not.toHaveProperty('photo');

    const shot: PointShotMatch = {
      clip: sampleClip,
      clipKey: sampleClip.path,
      availability: 'online',
      startSec: 1,
      endSec: 5,
      durationSec: 4,
      motionType: 'orbit',
      smoothness: 0.9,
      meanCenterDistancePct: 10,
      framingStability: 0.95,
      closestSampleTimeSec: 3,
      footprint: [{ lat: 46.6, lon: 14.2 }],
    };
    expect(projectArchiveMatch(shot, parseArchiveFields('path,tags,video.width'))).toEqual({
      ...shot,
      clip: { path: sampleClip.path, tags: ['Castle', 'Golden hour'], video: { width: 3840 } },
    });
    expect(projectArchiveMatch(shot, parseArchiveFields('all'))).toBe(shot);
  });

  it('returns unmodified records when --fields all is selected', () => {
    const allSel = parseArchiveFields('all');
    expect(projectScanRecord(sampleScanVideoRecord, allSel)).toBe(sampleScanVideoRecord);
    expect(projectArchiveClip(sampleClip, allSel)).toBe(sampleClip);
    const flight: ArchiveFlight = { flightId: 'f1', clips: [{ ...sampleClip, splitFromKey: null }] };
    expect(projectArchiveFlight(flight, parseArchiveFields('all', 'flight'))).toBe(flight);
  });
});
