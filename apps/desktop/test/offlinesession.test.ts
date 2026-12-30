import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { archiveClipKey, withArchiveStore } from 'drone-path-archive/store';
import type { ClipUpdate } from 'drone-path-archive/store';
import { DEFAULT_CONFIG, settingsPatchOf } from 'drone-path-engine/config';
import { createAppSession } from '../src/appsession.js';
import { loadOfflineArchiveSession } from '../src/offlinesession.js';
import { nodeSessionIo } from '../src/shellio.js';
import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';

afterEach(cleanupTmpDirs);

function makeOfflineClipUpdate(clipPath: string, withShots = false): ClipUpdate {
  const track = [
    [
      { tSec: 0, lat: 47.0, lon: 11.0, altM: 40, headingDeg: 90, pitchDeg: -10 },
      { tSec: 5, lat: 47.0005, lon: 11.0005, altM: 55, headingDeg: 90, pitchDeg: -10 },
      { tSec: 10, lat: 47.001, lon: 11.001, altM: 50, headingDeg: 90, pitchDeg: -10 },
    ],
  ];
  return {
    key: archiveClipKey(clipPath),
    availability: 'offline',
    fingerprint: {
      size: 123456,
      mtimeMs: 1700000000000,
      srtSize: null,
      srtMtimeMs: null,
      schemaVersion: 1,
    },
    record: {
      path: clipPath,
      size: 123456,
      mtimeMs: 1700000000000,
      status: 'ok',
      video: {
        width: 3840,
        height: 2160,
        fps: { num: 30, den: 1, value: 30, str: '30' },
        frames: 300,
        durationSec: 10,
      },
      cameraCreationTime: '2026-07-12T10:00:00Z',
      telemetry: {
        source: 'srt',
        method: 'srt-cues',
        fixCount: 3,
        noLock: 0,
        trackDistanceM: 120,
      },
      bbox: { minLat: 47.0, minLon: 11.0, maxLat: 47.001, maxLon: 11.001 },
      track,
      error: null,
    },
    overview: track,
    samples: [],
    segments: withShots
      ? [
          {
            startSec: 1,
            endSec: 8,
            durationSec: 7,
            type: 'orbit',
            smoothness: 0.9,
            exposureStable: true,
            meanSpeedMps: 5,
            meanYawRateDegPerSec: 12,
          },
        ]
      : [],
  };
}

describe('loadOfflineArchiveSession and NLE/still session operations (#878)', () => {
  it('reconstructs an offline UiSession from cached SQLite telemetry, shots, and sharpness', () => {
    const dir = tmpDir();
    const dbPath = path.join(dir, 'archive.sqlite');
    const clipPath = path.join(dir, 'offline-drive', 'DJI_0042.MP4');
    withArchiveStore(dbPath, (store) => {
      store.commit(0, [makeOfflineClipUpdate(clipPath, true)], [], [], []);
      store.saveSharpnessRun({
        clipKey: archiveClipKey(clipPath),
        fingerprintKey: 'fp-1',
        method: 'laplacian',
        version: '1',
        settingsJson: '{}',
        analyzedAtMs: 1700000005000,
        samples: [
          { frameIndex: 0, tSec: 0, sharpnessScore: 0.5, edgeCoverage: 0.2 },
          { frameIndex: 150, tSec: 5, sharpnessScore: 1.0, edgeCoverage: 0.4 },
        ],
      });
    });

    const prepared = loadOfflineArchiveSession(clipPath, DEFAULT_CONFIG, { dbPath });
    expect(prepared).not.toBeNull();
    expect(prepared?.session.offline).toBe(true);
    expect(prepared?.session.video.src).toBe('');
    expect(prepared?.session.fileName).toBe('DJI_0042.MP4');
    expect(prepared?.session.scene).not.toBeNull();
    expect(prepared?.session.shots).toHaveLength(1);
    expect(prepared?.session.sharpness).toHaveLength(2);
    expect(prepared?.session.trackDistanceM).toBe(120);
  });

  it('exports DaVinci Resolve CSV and Final Cut Pro FCPXML markers from an offline session and blocks still capture', async () => {
    const dir = tmpDir();
    const dbPath = path.join(dir, 'archive.sqlite');
    const clipPath = path.join(dir, 'offline-drive', 'DJI_0042.MP4');
    withArchiveStore(dbPath, (store) => {
      store.commit(0, [makeOfflineClipUpdate(clipPath, false)], [], [], []);
    });

    const session = createAppSession({
      config: DEFAULT_CONFIG,
      io: nodeSessionIo,
      pickFile: async () => null,
      loadOfflineSession: (videoPath, config) =>
        loadOfflineArchiveSession(videoPath, config, { dbPath }),
    });

    const opened = await session.openFile(clipPath, { settings: settingsPatchOf(DEFAULT_CONFIG) });
    expect(opened).toEqual({ ok: true });
    expect(session.getSession()?.offline).toBe(true);

    const csvPath = path.join(dir, 'markers.csv');
    session.saveNleMarkers?.({
      outPath: csvPath,
      format: 'csv',
      markers: [{ startSec: 1, endSec: 6, label: 'Orbit', color: 'Blue' }],
    });
    const csv = fs.readFileSync(csvPath, 'utf8');
    expect(csv).toContain('Orbit');
    expect(csv).toContain('#,Clip Name,In,Out,Duration,Marker Color,Marker Name,Notes');

    const fcpxmlPath = path.join(dir, 'markers.fcpxml');
    session.saveNleMarkers?.({
      outPath: fcpxmlPath,
      format: 'fcpxml',
      markers: [{ startSec: 1, endSec: 6, label: 'Orbit', color: 'Blue' }],
    });
    const xml = fs.readFileSync(fcpxmlPath, 'utf8');
    expect(xml).toContain('<fcpxml');
    expect(xml).toContain('Orbit');

    await expect(
      session.saveStillFrame?.(path.join(dir, 'still.png'), 2),
    ).rejects.toThrow(/offline/i);
  });
});

describe('loadOfflineArchiveSession for photos', () => {
  function makeOfflinePhotoUpdate(photoPath: string): ClipUpdate {
    const track = [[{ tSec: 0, lat: 47.3769, lon: 8.5417, altM: 520, headingDeg: 135, pitchDeg: -30 }]];
    return {
      key: archiveClipKey(photoPath),
      availability: 'offline',
      fingerprint: { size: 1000, mtimeMs: 1700000000000, srtSize: null, srtMtimeMs: null, schemaVersion: 1 },
      record: {
        path: photoPath,
        mediaType: 'photo',
        size: 1000,
        mtimeMs: 1700000000000,
        status: 'ok',
        video: null,
        photo: { altAbs: 520, altRel: 85.4, gimbalYawDeg: 135, gimbalPitchDeg: -30, gimbalRollDeg: 2 },
        cameraCreationTime: '2026-05-01T10:00:00Z',
        telemetry: { source: 'xmp', method: 'photo-xmp', fixCount: 1, noLock: 0, trackDistanceM: 0 },
        bbox: { minLat: 47.3769, minLon: 8.5417, maxLat: 47.3769, maxLon: 8.5417 },
        track,
        error: null,
      },
      overview: track,
      samples: [],
      segments: [],
    };
  }

  it('carries the archived photo metadata, including gimbal roll, onto the track record', () => {
    const dir = tmpDir();
    const dbPath = path.join(dir, 'archive.sqlite');
    const photoPath = path.join(dir, 'offline-drive', 'DJI_0042.JPG');
    withArchiveStore(dbPath, (store) => {
      store.commit(0, [makeOfflinePhotoUpdate(photoPath)], [], [], []);
    });

    const prepared = loadOfflineArchiveSession(photoPath, DEFAULT_CONFIG, { dbPath });
    expect(prepared?.telemetry).toBeNull();
    expect(prepared?.track?.records).toEqual([
      {
        tSec: 0,
        lat: 47.3769,
        lng: 8.5417,
        altAbs: 520,
        altRel: 85.4,
        gimbalYawDeg: 135,
        gimbalPitchDeg: -30,
        gimbalRollDeg: 2,
      },
    ]);
  });
});
