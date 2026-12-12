import fs from 'node:fs';
import path from 'node:path';

import { afterEach, expect, it, vi } from 'vitest';

import { scanArchive } from 'drone-path-archive/indexed-scan';
import { listArchive } from 'drone-path-archive/query';
import { analyzeArchiveSharpness } from 'drone-path-archive/sharpness';
import { archiveClipKey, withArchiveStore } from 'drone-path-archive/store';
import { requireFfmpegTools } from 'drone-path-core/ffmpeg';

import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';
import { main } from '../src/cli.js';

vi.mock('drone-path-archive/indexed-scan');
vi.mock('drone-path-archive/sharpness');
vi.mock('drone-path-core/ffmpeg', { spy: true });

afterEach(() => vi.restoreAllMocks());
afterEach(cleanupTmpDirs);

it('adds and removes multiple tags on an indexed offline clip through the CLI', async () => {
  const dir = fs.realpathSync(tmpDir());
  const db = path.join(dir, 'archive.sqlite');
  const clip = path.join(dir, 'clip.mp4');
  withArchiveStore(db, (store) => store.commit(0, [{
    key: archiveClipKey(clip), availability: 'offline',
    fingerprint: { size: 1, mtimeMs: 1, srtSize: null, srtMtimeMs: null, schemaVersion: 1 },
    record: {
      path: clip, size: 1, mtimeMs: 1, status: 'no-telemetry', video: null,
      cameraCreationTime: null, telemetry: null, bbox: null, track: [], error: null,
    },
    overview: [], samples: [],
  }], [], [], []));
  await main(['node', 'drone-path', 'archive', 'tag', 'add', clip, ' Castle , Golden hour', '--archive-db', db]);
  expect(listArchive(db, { tags: ['castle,golden hour'] })).toMatchObject([
    { path: clip, tags: ['Castle', 'Golden hour'] },
  ]);
  await main(['node', 'drone-path', 'archive', 'tag', 'remove', clip, 'CASTLE', 'golden hour', '--archive-db', db]);
  expect(listArchive(db)).toMatchObject([{ path: clip, tags: [] }]);
});

it.each([
  ['🚁'.repeat(65), 'expected a tag of at most 64 characters'],
  ['Castle\t', 'expected a tag with only printable characters'],
  ['Castle,', 'expected a nonempty tag'],
])('rejects invalid tags in writes and filters', async (tag, message) => {
  const dir = fs.realpathSync(tmpDir());
  const db = path.join(dir, 'archive.sqlite');
  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const priorExit = process.exitCode;
  try {
    for (const args of [['tag', 'add', path.join(dir, 'clip.mp4'), tag], ['list', '--tag', tag]]) {
      stderr.mockClear();
      process.exitCode = 0;
      await main(['node', 'drone-path', 'archive', ...args, '--archive-db', db]);
      expect(process.exitCode).toBe(1);
      expect(stderr).toHaveBeenCalledWith(`[drone-path] ERROR: ${message}\n`);
    }
  } finally {
    process.exitCode = priorExit;
  }
});

it('routes archive scan to the scanner and sends only NDJSON to stdout', async () => {
  const record = {
    path: 'test.mp4', status: 'no-telemetry' as const, size: 10, mtimeMs: 1,
    video: null, cameraCreationTime: null, telemetry: null, bbox: null, track: [], error: null,
  };
  vi.mocked(requireFfmpegTools).mockResolvedValue();
  vi.mocked(scanArchive).mockImplementation(async (_dirs, options) => {
    options.onRecord?.(record);
    return [record];
  });
  const output = vi.spyOn(fs, 'writeSync').mockReturnValue(0);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const before = process.listenerCount('SIGINT');

  await main([
    'node', 'drone-path', 'archive', 'scan', 'dir1', 'dir2',
    '--recurse', '--prune', '--archive-db', 'test.sqlite', '--json',
  ]);

  expect(scanArchive).toHaveBeenCalledWith(['dir1', 'dir2'], expect.objectContaining({
    db: path.resolve('test.sqlite'), recurse: true, prune: true,
  }));
  expect(requireFfmpegTools).not.toHaveBeenCalled();
  expect(output.mock.calls).toEqual([[1, JSON.stringify(record) + '\n']]);
  expect(error.mock.calls).toEqual([
    ['[drone-path] no-telemetry: test.mp4\n'],
    ['[drone-path] scanned 1 recording(s)\n'],
  ]);
  expect(process.listenerCount('SIGINT')).toBe(before);
});

it('routes archive analyze-sharpness with options and writes JSON summary to stdout', async () => {
  const analysisResult = {
    clip: {
      path: 'clip.mp4', status: 'ok' as const, availability: 'online' as const, size: 100, mtimeMs: 1, tags: [],
      video: null, cameraCreationTime: null, telemetry: null, bbox: null, track: [], error: null,
    },
    clipKey: 'clip.mp4',
    cached: false,
    run: {
      runId: 1,
      clipKey: 'clip.mp4',
      fingerprintKey: '{"size":100,"mtimeMs":1}',
      method: 'ffmpeg-blurdetect',
      version: '1',
      settings: { mode: 'every-frame' as const, stride: 1, analysisWidth: 480, minEdgeCoverage: 0.01 },
      sampleCount: 10,
      analyzedAtMs: 1234,
    },
  };
  vi.mocked(analyzeArchiveSharpness).mockResolvedValue(analysisResult);
  const output = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
  const error = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const before = process.listenerCount('SIGINT');

  await main([
    'node', 'drone-path', 'archive', 'analyze-sharpness', 'clip.mp4',
    '--mode', 'every-frame', '--analysis-width', '480', '--min-edge-coverage', '0.01',
    '--force', '--archive-db', 'test.sqlite', '--json',
  ]);

  expect(analyzeArchiveSharpness).toHaveBeenCalledWith(
    path.resolve('test.sqlite'),
    'clip.mp4',
    expect.objectContaining({
      mode: 'every-frame',
      analysisWidth: 480,
      minEdgeCoverage: 0.01,
      force: true,
    }),
  );
  expect(output.mock.calls).toEqual([[JSON.stringify(analysisResult) + '\n']]);
  expect(error.mock.calls).toEqual([
    ['[drone-path] stored 10 sharpness sample(s) for clip.mp4\n'],
  ]);
  expect(process.listenerCount('SIGINT')).toBe(before);
});

it.each(['', '0x1', '1.5'])('rejects --min-edge-coverage %j before analyzing', async (ratio) => {
  const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
  const priorExit = process.exitCode;
  try {
    process.exitCode = 0;
    await main(['node', 'drone-path', 'archive', 'analyze-sharpness', 'clip.mp4', '--min-edge-coverage', ratio]);
    expect(process.exitCode).toBe(1);
    expect(stderr).toHaveBeenCalledWith('[drone-path] ERROR: expected a number between 0 and 1\n');
    expect(analyzeArchiveSharpness).not.toHaveBeenCalled();
  } finally {
    process.exitCode = priorExit;
  }
});
