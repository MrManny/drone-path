import fs from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { probeVideo } from 'drone-path-core/ffmpeg';
import { loadTelemetrySamples } from 'drone-path-core/telemetry';

import { cleanupTmpDirs, probeFixture, productMetaPacket, SRT_SAMPLE, tmpDir } from '../../../test/fixtures/core.js';
import { camMetaMp4 } from '../../../test/fixtures/mp4-cammeta.js';
import { clipInputChanged, scanArchive } from '../src/indexed-scan.js';
import type { ClipInput } from '../src/indexed-scan.js';
import {
  findShotsAtPoint,
  listArchive,
  listArchiveFlights,
  listArchiveSegments,
  nearArchive,
  updateArchiveClipTags,
} from '../src/query.js';
import { ArchiveStore } from '../src/store.js';

vi.mock('drone-path-core/ffmpeg', { spy: true });
vi.mock('drone-path-core/telemetry', { spy: true });
vi.mock('node:fs/promises', { spy: true });

const probe = vi.mocked(probeVideo);
const meta = probeFixture({ camMeta: null });
const getTools = vi.fn(async () => ({ ffmpeg: 'ffmpeg-unused', ffprobe: 'ffprobe-unused' }));

function setup() {
  const dir = fs.realpathSync(tmpDir());
  const db = path.join(dir, 'db', 'archive.sqlite');
  const root = path.join(dir, 'media');
  const file = path.join(root, 'flight.mp4');
  fs.mkdirSync(root);
  fs.writeFileSync(file, 'video');
  return { db, root, file, options: { db, getTools } };
}

function inspect(db: string) {
  const store = new ArchiveStore(db);
  const raw = new DatabaseSync(db, { readOnly: true });
  try {
    const snapshot = store.snapshot();
    const overviews = new Map(store.listClipOverviews().map((clip) => [clip.key, clip.record.track]));
    const segmentsByClip = new Map<string, ReturnType<ArchiveStore['listSegments']>[number]['segment'][]>();
    for (const { clip, segment } of store.listSegments()) {
      const list = segmentsByClip.get(clip.key) ?? [];
      list.push(segment);
      segmentsByClip.set(clip.key, list);
    }
    const readSamples = raw.prepare(
      'SELECT segment, lat, lon, t_sec AS tSec FROM clip_samples WHERE clip_key = ? ORDER BY segment, sample_index',
    );
    return snapshot.clips.map((clip) => ({
      ...clip,
      overview: overviews.get(clip.key) ?? [],
      samples: readSamples.all(clip.key),
      segments: segmentsByClip.get(clip.key) ?? [],
    }));
  } finally {
    raw.close();
    store.close();
  }
}

beforeEach(() => {
  probe.mockReset().mockResolvedValue(meta);
  getTools.mockClear();
});
afterEach(cleanupTmpDirs);

it('keeps tags after pruning a moved recording and rescanning it under a different root', async () => {
  const { db, root, file, options } = setup();
  await scanArchive([root], options);
  updateArchiveClipTags(db, file, 'add', ['Castle']);
  const newRoot = path.join(path.dirname(root), 'other-drive');
  fs.renameSync(root, newRoot);
  await scanArchive([root], { ...options, prune: true });
  expect(listArchive(db)).toEqual([]);

  await scanArchive([newRoot], options);
  const newFile = path.join(newRoot, path.basename(file));
  expect(listArchive(db, { tags: ['castle'] })).toMatchObject([
    { path: newFile, tags: ['Castle'], availability: 'online' },
  ]);

  fs.renameSync(newFile, path.join(newRoot, 'renamed.mp4'));
  await scanArchive([newRoot], { ...options, prune: true });
  expect(listArchive(db, { tags: ['castle'] })).toEqual([]);
});

it('reuses unchanged clips and reprobes after video and sidecar changes', async () => {
  const { db, root, file, options } = setup();
  const sidecar = path.join(root, 'flight.SRT');
  const first = await scanArchive([root], options);
  expect(first[0]?.status).toBe('no-telemetry');
  await expect(scanArchive([root], options)).resolves.toEqual(first);
  expect(probe).toHaveBeenCalledTimes(1);
  expect(getTools).toHaveBeenCalledTimes(1);

  fs.appendFileSync(file, ' update');
  await expect(scanArchive([root], options)).resolves.toMatchObject([{ size: 12 }]);
  fs.writeFileSync(sidecar, SRT_SAMPLE);
  await expect(scanArchive([root], options)).resolves.toMatchObject([{ status: 'ok' }]);
  expect(inspect(db)[0]).toMatchObject({
    overview: [[{ tSec: 0 }], [{ tSec: 0.066 }]],
    samples: [{ tSec: 0, segment: 0 }, { tSec: 0.066, segment: 1 }],
  });
  fs.appendFileSync(sidecar, '\n');
  await scanArchive([root], options);
  fs.rmSync(sidecar);
  await expect(scanArchive([root], options)).resolves.toMatchObject([{ status: 'no-telemetry' }]);
  expect(inspect(db)[0]?.samples).toEqual([]);
  expect(probe).toHaveBeenCalledTimes(5);
});

it('omits tracks from reused and reprobed records when requested', async () => {
  const { db, root, file, options } = setup();
  fs.writeFileSync(path.join(root, 'flight.SRT'), SRT_SAMPLE);
  const [first] = await scanArchive([root], options);
  expect(first?.track.length).toBeGreaterThan(0);
  const onRecord = vi.fn();
  await expect(scanArchive([root], { ...options, omitTracks: true, onRecord })).resolves.toEqual([{ ...first, track: [] }]);
  fs.appendFileSync(file, ' update');
  const [reprobed] = await scanArchive([root], { ...options, omitTracks: true, onRecord });
  expect(reprobed).toMatchObject({ status: 'ok', size: 12, track: [] });
  expect(onRecord.mock.calls.map(([record]) => record.track)).toEqual([[], []]);
  expect(inspect(db)[0]?.record.track).toEqual(first?.track);
});

it('backfills flight memberships on query without invalidating existing media fingerprints or samples', async () => {
  const { db, root, file, options } = setup();
  fs.writeFileSync(path.join(root, 'flight.SRT'), SRT_SAMPLE);
  const first = await scanArchive([root], options);
  const before = inspect(db);
  const legacy = new DatabaseSync(db);
  try {
    legacy.exec(`
      DROP TABLE clip_tags; DROP TABLE clip_gaze; DROP TABLE clip_flights;
      ALTER TABLE archive_revision DROP COLUMN index_revision;
      PRAGMA user_version = 1;
    `);
  } finally {
    legacy.close();
  }

  const flights = listArchiveFlights(db);
  expect(flights).toMatchObject([{ flightId: expect.any(String), clips: [{ path: file, splitFromKey: null }] }]);
  await expect(scanArchive([root], options)).resolves.toEqual(first);
  expect(getTools).toHaveBeenCalledTimes(1);
  expect(probe).toHaveBeenCalledTimes(1);
  expect(inspect(db)).toEqual(before);
  expect(listArchiveFlights(db)).toEqual(flights);
});

it('retries cached errors and reuses the record after a successful retry', async () => {
  const { db, root, options } = setup();
  probe.mockRejectedValueOnce(new Error('temporary probe failure'));
  await expect(scanArchive([root], options)).resolves.toMatchObject([{ status: 'error' }]);
  expect(inspect(db)).toMatchObject([{ record: { status: 'error', error: 'temporary probe failure' } }]);

  const recovered = await scanArchive([root], options);
  expect(recovered).toMatchObject([{ status: 'no-telemetry', error: null }]);
  await expect(scanArchive([root], options)).resolves.toEqual(recovered);
  expect(probe).toHaveBeenCalledTimes(2);
});

it('keeps disconnected clips offline, reconnects without probing, and prunes in scope', async () => {
  const { db, root, file, options } = setup();
  const other = path.join(path.dirname(root), 'media-other');
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(other, 'other.mp4'), '');
  const displaced = path.join(path.dirname(root), 'displaced');
  await scanArchive([root, other], options);

  fs.renameSync(root, displaced);
  await expect(scanArchive([root], options)).resolves.toEqual([]);
  expect(inspect(db)).toHaveLength(2);
  expect(inspect(db).find(({ record }) => record.path === file)?.availability).toBe('offline');
  fs.renameSync(displaced, root);
  await expect(scanArchive([root], options)).resolves.toHaveLength(1);
  expect(inspect(db).find(({ record }) => record.path === file)?.availability).toBe('online');
  expect(probe).toHaveBeenCalledTimes(2);

  fs.renameSync(root, displaced);
  await scanArchive([root], { ...options, prune: true });
  await expect(scanArchive([root], { ...options, prune: true })).resolves.toEqual([]);
  expect(inspect(db)).toMatchObject([{ record: { path: path.join(other, 'other.mp4') }, availability: 'online' }]);
});

it('fingerprints and existence-checks clips concurrently while keeping file order', async () => {
  const { db, root, file, options } = setup();
  const files = Array.from({ length: 40 }, (_, index) => path.join(root, `clip-${String(index).padStart(2, '0')}.mp4`));
  for (const clip of files) fs.writeFileSync(clip, 'video');
  const all = [file, ...files].sort();
  await scanArchive([root], options);

  const { stat: realStat } = await vi.importActual<{ stat: typeof stat }>('node:fs/promises');
  let active = 0;
  let peak = 0;
  vi.mocked(stat).mockImplementation(async (...args) => {
    peak = Math.max(peak, ++active);
    try {
      await new Promise((resolve) => setTimeout(resolve, 1));
      return await realStat(...args);
    } finally {
      active--;
    }
  });
  try {
    const onRecord = vi.fn();
    const rescan = await scanArchive([root], { ...options, onRecord });
    expect(rescan.map(({ path: clip }) => clip)).toEqual(all);
    expect(onRecord.mock.calls.map(([record]) => record.path)).toEqual(all);
    expect(peak).toBeGreaterThan(1);

    peak = 0;
    const displaced = path.join(path.dirname(root), 'displaced');
    fs.renameSync(root, displaced);
    await expect(scanArchive([root], options)).resolves.toEqual([]);
    expect(peak).toBeGreaterThan(1);
    expect(inspect(db).map(({ availability }) => availability)).toEqual(all.map(() => 'offline'));
  } finally {
    vi.mocked(stat).mockRestore();
  }
  expect(probe).toHaveBeenCalledTimes(all.length);
});

it('does not prune nested clips when scanning only the top level', async () => {
  const { db, root, options } = setup();
  const nested = path.join(root, 'nested');
  fs.mkdirSync(nested);
  const child = path.join(nested, 'child.mp4');
  fs.writeFileSync(child, '');
  await scanArchive([root], { ...options, recurse: true });
  fs.rmSync(child);
  await scanArchive([root], { ...options, prune: true });
  expect(inspect(db)).toHaveLength(2);
  await scanArchive([root], { ...options, prune: true, recurse: true });
  expect(inspect(db)).toHaveLength(1);
});

it('leaves the prior index intact when footage changes during a probe', async () => {
  const { db, root, file, options } = setup();
  await scanArchive([root], options);
  fs.appendFileSync(file, ' changed');
  probe.mockImplementationOnce(async () => {
    fs.appendFileSync(file, ' again');
    return meta;
  });
  await expect(scanArchive([root], options)).rejects.toThrow('recording changed during scan');
  expect(inspect(db)).toMatchObject([{ record: { size: 5 } }]);
});

it('rechecks the directory when a sidecar appears during a probe', async () => {
  const { db, root, options } = setup();
  probe.mockImplementationOnce(async () => {
    fs.writeFileSync(path.join(root, 'flight.SRT'), SRT_SAMPLE);
    return meta;
  });
  await expect(scanArchive([root], options)).rejects.toThrow('recording changed during scan');
  expect(inspect(db)).toEqual([]);
  await expect(scanArchive([root], options)).resolves.toMatchObject([{ status: 'ok', telemetry: { source: 'srt' } }]);
});

it('rejects a stale concurrent scan and leaves the newer result intact', async () => {
  const { db, root, options } = setup();
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  probe.mockImplementationOnce(async () => {
    started.resolve();
    await release.promise;
    return probeFixture({ creationTime: 'older', camMeta: null });
  }).mockResolvedValueOnce(probeFixture({ creationTime: 'newer', camMeta: null }));

  const stale = scanArchive([root], options);
  const verified = expect(stale).rejects.toThrow('archive index changed during scan');
  await started.promise;
  try {
    await scanArchive([root], options);
  } finally {
    release.resolve();
  }
  await verified;
  expect(inspect(db)).toMatchObject([{ record: { cameraCreationTime: 'newer' } }]);
});

it('leaves the index intact if a running scan is canceled', async () => {
  const { db, root, file, options } = setup();
  await scanArchive([root], options);
  fs.appendFileSync(file, ' changed');
  const controller = new AbortController();
  const reason = new Error('scan interrupted');
  probe.mockImplementationOnce(async () => {
    controller.abort(reason);
    return meta;
  });
  await expect(scanArchive([root], { ...options, signal: controller.signal })).rejects.toBe(reason);
  expect(inspect(db)).toMatchObject([{ record: { size: 5 } }]);
});

it.each([true, false])('backfills migrated DVTM once even with usable gaze = %s', async (withAngle) => {
  const { db, root, file, options } = setup();
  const point = { lat: 46, lon: 14 };
  const packet = productMetaPacket(point.lat, point.lon, {
    relAltMm: 50000, ...(withAngle ? { faiDeciDeg: 0, gimbal: { pitch: -900 } } : {}),
  });
  fs.writeFileSync(file, camMetaMp4('ordinary', [packet, packet, packet]).file);
  probe.mockResolvedValue(probeFixture({ camMeta: { index: 1, trackId: 3 } }));
  await scanArchive([root], options);
  const legacy = new DatabaseSync(db);
  try {
    legacy.exec(`
      DROP TABLE clip_tags; DROP TABLE clip_gaze;
      ALTER TABLE archive_revision DROP COLUMN index_revision;
      PRAGMA user_version = 2;
    `);
  } finally {
    legacy.close();
  }
  const matches = () => nearArchive(db, point, { radiusM: 10, includeGaze: true }).filter(({ matchType }) => matchType === 'gaze');
  expect(matches()).toEqual([]);
  expect(probe).toHaveBeenCalledTimes(1);

  const disconnected = root + '-disconnected';
  fs.renameSync(root, disconnected);
  await scanArchive([root], options);
  expect(inspect(db)[0]).toMatchObject({ availability: 'offline', gazePending: true });
  fs.renameSync(disconnected, root);

  probe.mockRejectedValueOnce(new Error('temporary sharing violation'));
  expect(await scanArchive([root], options)).toMatchObject([{ status: 'error' }]);
  expect(inspect(db)[0]).toMatchObject({ availability: 'online', gazePending: true, record: { status: 'ok' } });
  expect(await scanArchive([root], options)).toMatchObject([{ status: 'ok' }]);
  expect(matches()).toHaveLength(withAngle ? 1 : 0);
  if (withAngle) expect(matches()[0]?.tSec).toBe(0);
  expect(inspect(db)[0]).toMatchObject({ gazePending: false });

  await scanArchive([root], options);
  expect(probe).toHaveBeenCalledTimes(3);
});

it('keeps schema 8 polygons usable while offline and backfills camera pose once on rescan', async () => {
  const { db, root, file, options } = setup();
  const point = { lat: 46, lon: 14 };
  fs.writeFileSync(file, 'dvtm-video');
  probe.mockResolvedValue(probeFixture({
    camMeta: { index: 1, trackId: 3 },
    fps: { num: 30, den: 1, value: 30, str: '30' },
    frames: 90,
    durationSec: 3,
  }));
  const trackValues = [0, 1, 2].map((tSec) => ({
    tSec,
    lat: point.lat,
    lng: point.lon,
    altRel: 50,
    gimbalPitchDeg: -90,
    gimbalYawDeg: 0,
    gimbalRollDeg: 0,
  }));
  const loadSpy = vi.mocked(loadTelemetrySamples).mockResolvedValue({
    samples: [],
    source: 'cammeta',
    method: 'dvtm-packets',
    noLock: 0,
    frameValues: [],
    trackValues,
    protoFile: null,
    gimbalDevice: null,
  });
  try {
    await scanArchive([root], options);
    expect(findShotsAtPoint(db, point)).toMatchObject([{
      startSec: 0,
      endSec: 2,
      meanCenterDistancePct: 0,
      framingStability: 1,
      closestSampleTimeSec: 0,
    }]);

    // Downgrade to schema 8 and strip `camera` from stored gaze samples, simulating a pre-v9 index.
    const legacy = new DatabaseSync(db);
    try {
      const row = legacy.prepare('SELECT samples_json FROM clip_gaze').get() as { samples_json: string };
      const withoutCamera = (JSON.parse(row.samples_json) as { tSec: number; polygon: unknown }[])
        .map(({ tSec, polygon }) => ({ tSec, polygon }));
      legacy.prepare('UPDATE clip_gaze SET samples_json = ?').run(JSON.stringify(withoutCamera));
      legacy.exec('ALTER TABLE clip_gaze DROP COLUMN camera_indexed; PRAGMA user_version = 8');
    } finally {
      legacy.close();
    }

    // While drive is disconnected, the clip goes offline and still reports the range without framing estimates.
    const disconnected = root + '-disconnected';
    fs.renameSync(root, disconnected);
    await scanArchive([root], options);
    expect(findShotsAtPoint(db, point)).toMatchObject([{
      availability: 'offline',
      startSec: 0,
      endSec: 2,
      meanCenterDistancePct: null,
      framingStability: null,
      closestSampleTimeSec: null,
    }]);
    expect(probe).toHaveBeenCalledTimes(1);

    // Reconnecting and rescanning backfills camera poses once, then reuses the cache.
    fs.renameSync(disconnected, root);
    await scanArchive([root], options);
    expect(probe).toHaveBeenCalledTimes(2);
    expect(findShotsAtPoint(db, point)).toMatchObject([{
      availability: 'online',
      startSec: 0,
      endSec: 2,
      meanCenterDistancePct: 0,
      framingStability: 1,
      closestSampleTimeSec: 0,
    }]);
    await scanArchive([root], options);
    expect(probe).toHaveBeenCalledTimes(2);
  } finally {
    loadSpy.mockRestore();
  }
});

it('persists kinematic shot segments during scan and backfills migrated segments once', async () => {
  const { db, root, file, options } = setup();
  const srtLines = [0, 1, 2, 3, 4].map((sec) => {
    const lat = (46.6 + sec * 0.00004).toFixed(6);
    return `${sec + 1}\n00:00:0${sec},000 --> 00:00:0${sec + 1},000\n` +
      `[iso: 100] [shutter: 1/200.0] [ct: 5500] [latitude: ${lat}] [longitude: 14.260000] [rel_alt: 25.000 abs_alt: 325.000]\n`;
  }).join('\n');
  fs.writeFileSync(path.join(root, 'flight.SRT'), srtLines);
  probe.mockResolvedValue(probeFixture({ camMeta: null, durationSec: 5, frames: 150 }));

  await scanArchive([root], options);
  const initialSegments = listArchiveSegments(db, { segmentType: 'smooth-glide' });
  expect(initialSegments).toHaveLength(1);
  expect(initialSegments[0]).toMatchObject({
    clip: { path: file },
    type: 'smooth-glide',
    startSec: 0,
    endSec: 4,
    exposureStable: true,
  });
  expect(inspect(db)[0]).toMatchObject({ segmentsPending: false });

  // Rescanning unchanged clip does not reprobe
  await scanArchive([root], options);
  expect(probe).toHaveBeenCalledTimes(1);

  // Simulate an upgraded DB whose segments have not been indexed yet
  const legacy = new DatabaseSync(db);
  try {
    legacy.exec('DELETE FROM segments; UPDATE clips SET segments_indexed = 0');
  } finally {
    legacy.close();
  }
  expect(listArchiveSegments(db)).toEqual([]);
  await scanArchive([root], options);
  expect(probe).toHaveBeenCalledTimes(2);
  expect(listArchiveSegments(db, { segmentType: 'smooth-glide' })).toHaveLength(1);

  await scanArchive([root], options);
  expect(probe).toHaveBeenCalledTimes(2);
});

describe('clipInputChanged', () => {
  const scanned: ClipInput = {
    sidecar: '/media/flight.srt',
    fingerprint: { size: 5, mtimeMs: 1000, srtSize: 3, srtMtimeMs: 900, schemaVersion: 1 },
  };

  it('accepts an identical re-inspection', () => {
    expect(clipInputChanged(scanned, structuredClone(scanned))).toBe(false);
  });

  it.for<[string, ClipInput | null]>([
    ['the recording vanished', null],
    ['the sidecar was swapped', { ...scanned, sidecar: '/media/other.srt' }],
    ['the sidecar appeared or went away', { ...scanned, sidecar: null }],
    ['the video size changed', { ...scanned, fingerprint: { ...scanned.fingerprint, size: 6 } }],
    ['the sidecar mtime changed', { ...scanned, fingerprint: { ...scanned.fingerprint, srtMtimeMs: 901 } }],
  ])('reports a change when %s', ([, current]) => {
    expect(clipInputChanged(scanned, current)).toBe(true);
  });
});
