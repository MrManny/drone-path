import fs from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';
import type { PhotoTelemetry } from 'drone-path-core/photo-telemetry';
import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import type { ArchiveFlightDto } from '../shared/ipc.js';
import { createArchivePosters } from '../src/archiveposters.js';
import { prepareUiSession } from '../src/appsession.js';
import {
  DEFAULT_ARCHIVE_FILTERS,
  countPopoverFilters,
  flightMatchesFilters,
  narrowFlightClips,
} from '../ui/lib/archivefilters.js';
import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';

afterEach(cleanupTmpDirs);

const TOOLS: FfmpegToolPaths = { ffmpeg: '/bin/ffmpeg', ffprobe: '/bin/ffprobe' };

describe('photo thumbnail serving', () => {
  it('downscales the photo once into the poster cache without seeking and never builds a preview', async () => {
    const root = tmpDir();
    const cacheDir = path.join(root, 'posters');
    const photoPath = path.join(root, 'DJI_0001.JPG');
    fs.writeFileSync(photoPath, 'fake-jpeg-bytes');

    const getTools = vi.fn(async () => TOOLS);
    const runFfmpeg = vi.fn(async (_cmd: string, args: readonly string[]) => {
      fs.writeFileSync(args.at(-1)!, 'thumb-bytes');
    });

    const posters = createArchivePosters({ cacheDir, getTools, runFfmpeg });
    const id = posters.register({
      path: photoPath,
      mediaType: 'photo',
      mtimeMs: 1234,
      size: 15,
      durationSec: null,
      availability: 'online',
      seekSec: 3,
    });

    await expect(posters.resolvePreview(id)).resolves.toBeNull();
    expect(runFfmpeg).not.toHaveBeenCalled();

    const cacheFile = path.join(cacheDir, `${id}.jpg`);
    await expect(posters.resolvePoster(id)).resolves.toBe(cacheFile);
    await expect(posters.resolvePoster(id)).resolves.toBe(cacheFile);
    expect(fs.readFileSync(cacheFile, 'utf8')).toBe('thumb-bytes');
    expect(runFfmpeg).toHaveBeenCalledTimes(1);
    const args = runFfmpeg.mock.calls[0][1];
    expect(args).not.toContain('-ss');
    expect(args).toEqual(expect.arrayContaining(['-i', path.resolve(photoPath), '-vf', 'scale=320:-2', '-frames:v', '1']));
  });

  it('returns null for offline photos without a cached thumbnail and without invoking FFmpeg', async () => {
    const root = tmpDir();
    const cacheDir = path.join(root, 'posters');
    const photoPath = path.join(root, 'offline.JPG');

    const getTools = vi.fn(async () => TOOLS);
    const runFfmpeg = vi.fn(async () => {});

    const posters = createArchivePosters({ cacheDir, getTools, runFfmpeg });
    const id = posters.register({
      path: photoPath,
      mediaType: 'photo',
      mtimeMs: 1234,
      size: 15,
      durationSec: null,
      availability: 'offline',
    });

    await expect(posters.resolvePoster(id)).resolves.toBeNull();
    expect(getTools).not.toHaveBeenCalled();
    expect(runFfmpeg).not.toHaveBeenCalled();
  });

  it('returns null when FFmpeg cannot decode the photo', async () => {
    const root = tmpDir();
    const cacheDir = path.join(root, 'posters');
    const photoPath = path.join(root, 'DJI_0002.DNG');
    fs.writeFileSync(photoPath, 'raw-bytes');

    const runFfmpeg = vi.fn(async () => {
      throw new Error('unsupported codec');
    });

    const posters = createArchivePosters({ cacheDir, getTools: async () => TOOLS, runFfmpeg });
    const id = posters.register({
      path: photoPath,
      mediaType: 'photo',
      mtimeMs: 1,
      size: 9,
      durationSec: null,
      availability: 'online',
    });

    await expect(posters.resolvePoster(id)).resolves.toBeNull();
    expect(fs.existsSync(path.join(cacheDir, `${id}.jpg`))).toBe(false);
  });
});

describe('prepareUiSession for drone photos', () => {
  it('builds a still-photo UiSession with synced map scene and gimbal cameraView without FFmpeg', async () => {
    const root = tmpDir();
    const photoPath = path.join(root, 'DJI_0042.JPG');
    fs.writeFileSync(photoPath, 'fake-jpeg');

    const telemetry: PhotoTelemetry = {
      source: 'xmp',
      lat: 47.3769,
      lng: 8.5417,
      altAbs: 520,
      altRel: 85.4,
      gimbalYawDeg: 135,
      gimbalPitchDeg: -30,
      gimbalRollDeg: 0,
      flightYawDeg: 130,
      flightPitchDeg: 0,
      flightRollDeg: 0,
      velocity: null,
      createdAt: '2026-05-01T10:00:00Z',
      optics: { focalLengthMm: 6.7, focalLength35mm: 24, digitalZoomRatio: 1 },
      exposure: { shutterTimeSec: 0.001, fNumber: 1.7, iso: 100 },
      dimensions: { width: 4000, height: 3000 },
      make: 'DJI',
      model: 'FC8482',
    };

    const probeVideo = vi.fn();
    const prepared = await prepareUiSession(photoPath, DEFAULT_CONFIG, () => {}, undefined, {
      probeVideo,
      readPhotoTelemetry: async () => telemetry,
    });

    expect(probeVideo).not.toHaveBeenCalled();
    expect(prepared.session.mediaType).toBe('photo');
    expect(prepared.session.durationSec).toBe(0);
    expect(prepared.session.video.width).toBe(4000);
    expect(prepared.session.video.height).toBe(3000);
    expect(prepared.session.scene).not.toBeNull();
    expect(prepared.session.scene?.lat).toEqual([47.3769]);
    expect(prepared.session.scene?.lon).toEqual([8.5417]);
    expect(prepared.session.cameraView).toHaveLength(1);
    expect(prepared.session.maxAltitudeM).toBe(85.4);
    // Regression (#1070): the photo track record comes from core photoTrackRecord(),
    // so exposure fields reach the telemetry document like on the video path.
    expect(prepared.track?.records[0]).toMatchObject({
      tSec: 0,
      lat: 47.3769,
      lng: 8.5417,
      altAbs: 520,
      altRel: 85.4,
      gimbalYawDeg: 135,
      gimbalPitchDeg: -30,
      yawDeg: 130,
      iso: 100,
      shutterTime: 0.001,
    });
  });

  it('opens a photo without a GPS fix in map-free mode while preserving dimensions, date, and altitude', async () => {
    const root = tmpDir();
    const photoPath = path.join(root, 'DJI_0043.JPG');
    fs.writeFileSync(photoPath, 'fake-jpeg');

    const telemetry: PhotoTelemetry = {
      source: 'xmp',
      lat: null,
      lng: null,
      altAbs: 200,
      altRel: 18.5,
      gimbalYawDeg: 45,
      gimbalPitchDeg: -20,
      gimbalRollDeg: 0,
      flightYawDeg: 40,
      flightPitchDeg: 0,
      flightRollDeg: 0,
      velocity: null,
      createdAt: '2026-05-01T10:05:00Z',
      optics: { focalLengthMm: 6.7, focalLength35mm: 24, digitalZoomRatio: 1 },
      exposure: { shutterTimeSec: 0.002, fNumber: 1.7, iso: 100 },
      dimensions: { width: 4000, height: 3000 },
      make: 'DJI',
      model: 'FC8482',
    };

    const prepared = await prepareUiSession(photoPath, DEFAULT_CONFIG, () => {}, undefined, {
      probeVideo: vi.fn(),
      readPhotoTelemetry: async () => telemetry,
    });

    expect(prepared.session.mediaType).toBe('photo');
    expect(prepared.session.scene).toBeNull();
    expect(prepared.session.bbox).toBeNull();
    expect(prepared.session.video.width).toBe(4000);
    expect(prepared.session.video.height).toBe(3000);
    expect(prepared.session.recordingDate).toBe('2026-05-01T10:05:00Z');
    expect(prepared.session.altitude).toEqual([18.5]);
    expect(prepared.session.maxAltitudeM).toBe(18.5);
  });
});

describe('Atlas media-type filtering', () => {
  const videoFlight: ArchiveFlightDto = {
    flightId: 'flight-video',
    clips: [
      {
        path: '/archive/DJI_0001.MP4',
        mediaType: 'video',
        size: 1000,
        mtimeMs: 1000,
        status: 'ok',
        availability: 'online',
        video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 300, width: 1920, height: 1080, durationSec: 10 },
        cameraCreationTime: null,
        telemetry: null,
        bbox: null,
        track: [],
        error: null,
        splitFromKey: null,
      },
    ],
  };

  const photoFlight: ArchiveFlightDto = {
    flightId: 'flight-photo',
    clips: [
      {
        path: '/archive/DJI_0002.JPG',
        mediaType: 'photo',
        size: 500,
        mtimeMs: 2000,
        status: 'ok',
        availability: 'online',
        video: null,
        cameraCreationTime: null,
        telemetry: null,
        bbox: null,
        track: [],
        error: null,
        splitFromKey: null,
      },
    ],
  };

  it('filters mixed flights by mediaType and counts active mediaType filter', () => {
    expect(countPopoverFilters(DEFAULT_ARCHIVE_FILTERS)).toBe(0);
    expect(countPopoverFilters({ ...DEFAULT_ARCHIVE_FILTERS, mediaType: 'photo' })).toBe(1);

    expect(flightMatchesFilters(videoFlight, DEFAULT_ARCHIVE_FILTERS, null, null, null)).toBe(true);
    expect(flightMatchesFilters(photoFlight, DEFAULT_ARCHIVE_FILTERS, null, null, null)).toBe(true);

    const photoOnly = { ...DEFAULT_ARCHIVE_FILTERS, mediaType: 'photo' as const };
    expect(flightMatchesFilters(videoFlight, photoOnly, null, null, null)).toBe(false);
    expect(flightMatchesFilters(photoFlight, photoOnly, null, null, null)).toBe(true);

    const videoOnly = { ...DEFAULT_ARCHIVE_FILTERS, mediaType: 'video' as const };
    expect(flightMatchesFilters(videoFlight, videoOnly, null, null, null)).toBe(true);
    expect(flightMatchesFilters(photoFlight, videoOnly, null, null, null)).toBe(false);
  });

  it('narrows mixed video+photo flights to only photo clips when filtered to photo', () => {
    const mixedFlight: ArchiveFlightDto = {
      flightId: 'flight-mixed',
      clips: [...videoFlight.clips, ...photoFlight.clips],
    };

    const photoOnly = { ...DEFAULT_ARCHIVE_FILTERS, mediaType: 'photo' as const };
    expect(flightMatchesFilters(mixedFlight, photoOnly, null, null, null)).toBe(true);
    const narrowedPhoto = narrowFlightClips(mixedFlight, photoOnly, null);
    expect(narrowedPhoto.clips.map((c) => c.path)).toEqual(['/archive/DJI_0002.JPG']);

    const videoOnly = { ...DEFAULT_ARCHIVE_FILTERS, mediaType: 'video' as const };
    const narrowedVideo = narrowFlightClips(mixedFlight, videoOnly, null);
    expect(narrowedVideo.clips.map((c) => c.path)).toEqual(['/archive/DJI_0001.MP4']);
  });
});
