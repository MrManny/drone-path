import fs from 'node:fs';
import path from 'node:path';

import type { McpServer as SdkMcpServer } from '@modelcontextprotocol/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ArchiveStore, CLIP_FINGERPRINT_VERSION, archiveClipKey } from 'drone-path-archive/store';
import type { ClipUpdate } from 'drone-path-archive/store';
import { analyzeArchiveSharpness, exportArchiveSharpnessNdjson, getArchiveSharpness } from 'drone-path-archive/sharpness';
import type * as archiveSharpnessModule from 'drone-path-archive/sharpness';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';
import { extractKeyframes } from 'drone-path-core/keyframes';
import type { ExtractedKeyframe } from 'drone-path-core/keyframes';
import type * as keyframesModule from 'drone-path-core/keyframes';
import { runBatch } from 'drone-path-engine/pipeline';
import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';

import { MAX_MCP_PAGE_LIMIT, registerMcpTools, summarizeToolResult } from '../src/mcp-tools.js';

vi.mock('drone-path-archive/sharpness', async (importOriginal) => {
  const actual = await importOriginal<typeof archiveSharpnessModule>();
  return {
    ...actual,
    analyzeArchiveSharpness: vi.fn(),
    getArchiveSharpness: vi.fn(),
    exportArchiveSharpnessNdjson: vi.fn(),
  };
});

vi.mock('drone-path-core/keyframes', async (importOriginal) => {
  const actual = await importOriginal<typeof keyframesModule>();
  return {
    ...actual,
    extractKeyframes: vi.fn(),
  };
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  cleanupTmpDirs();
});

type RegisteredTool = {
  config: {
    description: string;
    inputSchema: { parse: (val: unknown) => unknown };
    annotations?: Record<string, unknown>;
  };
  handler: (args: Record<string, unknown>) => Promise<{
    content: Array<{ type: string; text: string }>;
    structuredContent?: Record<string, unknown>;
    isError?: boolean;
  }>;
};

function createToolRegistry(
  allowedRoot: string,
  render = runBatch,
  getTools: () => Promise<FfmpegToolPaths> = async () => ({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' }),
): Map<string, RegisteredTool> {
  const tools = new Map<string, RegisteredTool>();
  const fakeServer = {
    registerTool(
      name: string,
      config: RegisteredTool['config'],
      handler: RegisteredTool['handler'],
    ) {
      tools.set(name, { config, handler });
    },
  } as unknown as SdkMcpServer;

  registerMcpTools(fakeServer, {
    archiveDb: path.join(allowedRoot, 'archive.sqlite'),
    allowedRoots: [allowedRoot],
    getTools,
    runBatch: render,
    log: () => {},
  });
  return tools;
}

describe('clip_extract_keyframes MCP tool', () => {
  it('omits sharpness by default and forwards sharpness: true when requested', async () => {
    const root = tmpDir();
    const videoPath = path.join(root, 'clip.mp4');
    fs.writeFileSync(videoPath, 'mp4');
    const tools = createToolRegistry(root);
    const tool = tools.get('clip_extract_keyframes');
    expect(tool).toBeDefined();

    const baseFrame: ExtractedKeyframe = {
      path: path.join(root, 'clip_f30_1000ms.jpg'),
      tSec: 1,
      frame: 30,
      width: 640,
      height: 360,
      telemetry: null,
    };
    const scoredFrame: ExtractedKeyframe = {
      ...baseFrame,
      sharpness: {
        sharpnessScore: 66.67,
        edgeCoverage: 0.05,
        analyzer: { method: 'ffmpeg-blurdetect', version: '1' },
      },
    };

    const extractSpy = vi.mocked(extractKeyframes);
    extractSpy.mockResolvedValueOnce([baseFrame]).mockResolvedValueOnce([scoredFrame]);

    const withoutSharpness = await tool!.handler({ videoPath, at: '1.0' });
    expect(extractSpy).toHaveBeenNthCalledWith(
      1,
      fs.realpathSync(videoPath),
      expect.objectContaining({
        at: [{ kind: 'time', tSec: 1 }],
        sharpness: undefined,
      }),
    );
    expect(withoutSharpness.structuredContent).toEqual({
      videoPath: fs.realpathSync(videoPath),
      outDir: fs.realpathSync(root),
      count: 1,
      keyframes: [baseFrame],
    });

    const withSharpness = await tool!.handler({
      videoPath,
      at: ['1.0'],
      maxWidth: 640,
      sharpness: true,
    });
    expect(extractSpy).toHaveBeenNthCalledWith(
      2,
      fs.realpathSync(videoPath),
      expect.objectContaining({
        at: [{ kind: 'time', tSec: 1 }],
        maxWidth: 640,
        sharpness: true,
      }),
    );
    expect(withSharpness.structuredContent).toEqual({
      videoPath: fs.realpathSync(videoPath),
      outDir: fs.realpathSync(root),
      count: 1,
      keyframes: [scoredFrame],
    });
  });

  it('rejects non-boolean sharpness arguments in inputSchema', () => {
    const root = tmpDir();
    const tools = createToolRegistry(root);
    const schema = tools.get('clip_extract_keyframes')!.config.inputSchema;
    expect(() =>
      schema.parse({ videoPath: path.join(root, 'clip.mp4'), at: '1.0', sharpness: 'yes' }),
    ).toThrow();
  });
});

describe('archive sharpness MCP tools', () => {
  it('routes archive_analyze_sharpness inside allowed roots and rejects archiveDb as videoPath', async () => {
    const root = tmpDir();
    const realRoot = fs.realpathSync(root);
    const videoPath = path.join(root, 'clip.mp4');
    fs.writeFileSync(videoPath, 'mp4');
    const archiveDb = path.join(realRoot, 'archive.sqlite');
    const tools = createToolRegistry(root);
    const analyzeTool = tools.get('archive_analyze_sharpness')!;

    vi.mocked(analyzeArchiveSharpness).mockResolvedValue({
      clip: {
        path: path.join(realRoot, 'clip.mp4'),
        status: 'ok',
        availability: 'online',
        tags: ['Castle'],
        size: 3,
        mtimeMs: 1,
        video: null,
        cameraCreationTime: null,
        telemetry: null,
        bbox: null,
        track: [],
        error: null,
      },
      clipKey: path.join(realRoot, 'clip.mp4').toLowerCase(),
      cached: false,
      run: {
        runId: 1,
        clipKey: path.join(realRoot, 'clip.mp4').toLowerCase(),
        fingerprintKey: '{"size":3,"mtimeMs":1}',
        method: 'ffmpeg-blurdetect',
        version: '1',
        settings: { mode: 'sampled', stride: 30, analysisWidth: 640, minEdgeCoverage: 0.002 },
        sampleCount: 3,
        analyzedAtMs: 1000,
      },
    });

    const ok = await analyzeTool.handler({ videoPath, mode: 'sampled', force: true });
    expect(ok.isError).toBeUndefined();
    expect(analyzeArchiveSharpness).toHaveBeenCalledWith(
      archiveDb,
      fs.realpathSync(videoPath),
      expect.objectContaining({
        mode: 'sampled',
        force: true,
        assertAllowedPath: expect.any(Function),
      }),
    );
    const passedOpts = vi.mocked(analyzeArchiveSharpness).mock.calls[0]?.[2];
    expect(() => passedOpts?.assertAllowedPath?.(path.join(root, '..', 'outside.SRT'))).toThrow(
      'path is outside allowed roots',
    );
    expect(ok.structuredContent).toEqual({
      clipPath: 'clip.mp4',
      availability: 'online',
      tags: ['Castle'],
      cached: false,
      run: {
        runId: 1,
        clipPath: 'clip.mp4',
        fingerprintKey: '{"size":3,"mtimeMs":1}',
        method: 'ffmpeg-blurdetect',
        version: '1',
        settings: { mode: 'sampled', stride: 30, analysisWidth: 640, minEdgeCoverage: 0.002 },
        sampleCount: 3,
        analyzedAtMs: 1000,
      },
    });
    expect(JSON.stringify(ok.structuredContent)).not.toContain(realRoot);

    const dbReject = await analyzeTool.handler({ videoPath: archiveDb });
    expect(dbReject.isError).toBe(true);
    expect(dbReject.content[0]?.text).toMatch(/archive database/);
  });

  it('routes archive_get_sharpness for bounded queries and enforces overwrite protection on outPath', async () => {
    const root = tmpDir();
    const realRoot = fs.realpathSync(root);
    const videoPath = path.join(root, 'offline.mp4');
    const outPath = path.join(root, 'timeline.ndjson');
    const archiveDb = path.join(realRoot, 'archive.sqlite');
    const tools = createToolRegistry(root);
    const getTool = tools.get('archive_get_sharpness')!;

    const timeline = {
      clipPath: path.join(realRoot, 'offline.mp4'),
      clipKey: path.join(realRoot, 'offline.mp4').toLowerCase(),
      availability: 'offline' as const,
      tags: ['Castle'],
      analyzed: true,
      run: {
        runId: 1,
        clipKey: path.join(realRoot, 'offline.mp4').toLowerCase(),
        fingerprintKey: '{"size":3,"mtimeMs":1}',
        method: 'ffmpeg-blurdetect',
        version: '1',
        settings: { mode: 'sampled' as const, stride: 30, analysisWidth: 640, minEdgeCoverage: 0.002 },
        sampleCount: 2,
        analyzedAtMs: 1000,
      },
      totalSamples: 2,
      limit: 50,
      offset: 0,
      truncated: false,
      samples: [{ frameIndex: 0, tSec: 0, sharpnessScore: 50, edgeCoverage: 0.01 }],
    };
    vi.mocked(getArchiveSharpness).mockReturnValue(timeline);

    const queried = await getTool.handler({ videoPath, startSec: 0, endSec: 2, limit: 50 });
    expect(queried.isError).toBeUndefined();
    expect(queried.structuredContent).toEqual({
      clipPath: 'offline.mp4',
      availability: 'offline',
      tags: ['Castle'],
      analyzed: true,
      run: {
        runId: 1,
        clipPath: 'offline.mp4',
        fingerprintKey: '{"size":3,"mtimeMs":1}',
        method: 'ffmpeg-blurdetect',
        version: '1',
        settings: { mode: 'sampled', stride: 30, analysisWidth: 640, minEdgeCoverage: 0.002 },
        sampleCount: 2,
        analyzedAtMs: 1000,
      },
      totalSamples: 2,
      limit: 50,
      offset: 0,
      truncated: false,
      samples: [{ frameIndex: 0, tSec: 0, sharpnessScore: 50, edgeCoverage: 0.01 }],
    });
    expect(JSON.stringify(queried.structuredContent)).not.toContain(realRoot);
    expect(getArchiveSharpness).toHaveBeenCalledWith(
      archiveDb,
      path.join(realRoot, 'offline.mp4'),
      { mode: undefined, startSec: 0, endSec: 2, limit: 50, offset: undefined },
    );

    const dbOutReject = await getTool.handler({ videoPath, outPath: archiveDb });
    expect(dbOutReject.isError).toBe(true);
    expect(dbOutReject.content[0]?.text).toMatch(/archive database/);

    fs.writeFileSync(outPath, 'existing');
    const overwriteBlocked = await getTool.handler({ videoPath, outPath });
    expect(overwriteBlocked.isError).toBe(true);
    expect(overwriteBlocked.content[0]?.text).toMatch(/refusing to overwrite/);

    // Even with DRONE_PATH_MCP_ALLOW_OVERWRITE=1, MCP archive_get_sharpness stays create-only.
    vi.stubEnv('DRONE_PATH_MCP_ALLOW_OVERWRITE', '1');
    const overwriteStillBlocked = await getTool.handler({ videoPath, outPath });
    expect(overwriteStillBlocked.isError).toBe(true);
    expect(overwriteStillBlocked.content[0]?.text).toMatch(/refusing to overwrite/);

    const newOutPath = path.join(root, 'nested', 'timeline-new.ndjson');
    vi.mocked(exportArchiveSharpnessNdjson).mockReturnValue({
      clipPath: timeline.clipPath,
      clipKey: timeline.clipKey,
      availability: 'offline',
      tags: ['Castle'],
      run: timeline.run,
      count: 2,
      ndjson: '{"frameIndex":0}\n{"frameIndex":30}\n',
    });
    const exportOk = await getTool.handler({ videoPath, outPath: newOutPath });
    expect(exportOk.isError).toBeUndefined();
    expect(exportArchiveSharpnessNdjson).toHaveBeenLastCalledWith(
      archiveDb,
      path.join(realRoot, 'offline.mp4'),
      expect.objectContaining({ outPath: path.join(realRoot, 'nested', 'timeline-new.ndjson'), overwrite: false }),
    );
    expect(exportOk.structuredContent).toMatchObject({
      clipPath: 'offline.mp4',
      tags: ['Castle'],
      outPath: 'nested/timeline-new.ndjson',
      format: 'ndjson',
      count: 2,
    });
    expect(JSON.stringify(exportOk.structuredContent)).not.toContain(realRoot);
  });
});

describe('archive list MCP tools', () => {
  const track = Array.from({ length: 400 }, (_, i) => ({ lat: 46.6 + i * 1e-5, lon: 14.2, tSec: i }));

  function trackedClip(clipPath: string, day: number): ClipUpdate {
    return {
      key: archiveClipKey(clipPath), availability: 'online',
      samples: track.map((pt) => ({ ...pt, segment: 0 })), overview: [track.slice(0, 2)],
      fingerprint: { size: 3, mtimeMs: 1, srtSize: null, srtMtimeMs: null, schemaVersion: CLIP_FINGERPRINT_VERSION },
      record: {
        path: clipPath, size: 3, mtimeMs: 1, status: 'ok',
        video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 300, width: 3840, height: 2160, durationSec: 10 },
        cameraCreationTime: `2026-05-0${day}T09:00:00`,
        telemetry: { source: 'srt', method: 'srt-cues', fixCount: 400, noLock: 0, trackDistanceM: 50 },
        bbox: { minLat: 46.6, minLon: 14.2, maxLat: 46.604, maxLon: 14.2 }, track: [track], error: null,
      },
      segments: [0, 1].map((i) => ({
        type: 'hover', startSec: i * 5, endSec: i * 5 + 4, durationSec: 4, smoothness: day / 10 + i / 100,
        exposureStable: true, meanSpeedMps: 0.5, meanYawRateDegPerSec: 0,
      })),
    };
  }

  function seededRegistry(): { root: string; tools: Map<string, RegisteredTool> } {
    const root = fs.realpathSync(tmpDir());
    const store = new ArchiveStore(path.join(root, 'archive.sqlite'));
    try {
      store.commit(0, [
        trackedClip(path.join(root, 'a.mp4'), 1),
        trackedClip(path.join(root, 'b.mp4'), 2),
        trackedClip(path.join(root, 'c.mp4'), 3),
        trackedClip(path.join(tmpDir(), 'outside.mp4'), 4),
      ], [], [], []);
    } finally {
      store.close();
    }
    return { root, tools: createToolRegistry(root) };
  }

  it('pages archive_list_clips over allowed clips and omits tracks', async () => {
    const { root, tools } = seededRegistry();
    const listClips = tools.get('archive_list_clips')!;

    const all = await listClips.handler({});
    expect(all.structuredContent).toMatchObject({ total: 3, count: 3, limit: 100, offset: 0, truncated: false });

    const page = await listClips.handler({ limit: 1, offset: 1 });
    expect(page.structuredContent).toMatchObject({ total: 3, count: 1, limit: 1, offset: 1, truncated: true });
    const clips = page.structuredContent?.['clips'] as Array<Record<string, unknown>>;
    expect(clips.map((clip) => clip['path'])).toEqual([path.join(root, 'b.mp4')]);
    expect(clips[0]).not.toHaveProperty('track');
    expect(clips[0]).toMatchObject({ availability: 'online', bbox: { minLat: 46.6 } });
    expect(page.content).toEqual([{ type: 'text', text: summarizeToolResult(page.structuredContent!) }]);
    expect(page.content[0]?.text).toBe(
      'total: 3, count: 1, limit: 1, offset: 1, truncated: true, clips: [1 items] (full result in structuredContent)',
    );

    const past = await listClips.handler({ offset: 5 });
    expect(past.structuredContent).toMatchObject({ total: 3, count: 0, truncated: false, clips: [] });
  });

  it('pages archive_list_flights by flight and omits clip tracks', async () => {
    const { root, tools } = seededRegistry();
    const result = await tools.get('archive_list_flights')!.handler({ limit: 2 });

    expect(result.structuredContent).toMatchObject({ total: 3, count: 2, limit: 2, offset: 0, truncated: true });
    const flights = result.structuredContent?.['flights'] as Array<{ clips: Array<Record<string, unknown>> }>;
    expect(flights.flatMap((flight) => flight.clips.map((clip) => clip['path'])))
      .toEqual([path.join(root, 'a.mp4'), path.join(root, 'b.mp4')]);
    for (const clip of flights.flatMap((flight) => flight.clips)) expect(clip).not.toHaveProperty('track');
  });

  it('pages archive_list_segments over allowed clips and omits clip tracks', async () => {
    const { root, tools } = seededRegistry();
    const listSegments = tools.get('archive_list_segments')!;

    const all = await listSegments.handler({});
    expect(all.structuredContent).toMatchObject({ total: 6, count: 6, limit: 100, offset: 0, truncated: false });

    const page = await listSegments.handler({ limit: 2, offset: 1 });
    expect(page.structuredContent).toMatchObject({ total: 6, count: 2, limit: 2, offset: 1, truncated: true });
    const segments = page.structuredContent?.['segments'] as Array<{ startSec: number; clip: Record<string, unknown> }>;
    expect(segments.map((seg) => [seg.clip['path'], seg.startSec])).toEqual([
      [path.join(root, 'c.mp4'), 0],
      [path.join(root, 'b.mp4'), 5],
    ]);
    for (const seg of segments) {
      expect(seg.clip).not.toHaveProperty('track');
      expect(seg.clip).toMatchObject({ availability: 'online', tags: [], bbox: { minLat: 46.6 } });
    }
  });

  it('omits clip tracks from archive_find_at_point hits', async () => {
    const { root, tools } = seededRegistry();
    const result = await tools.get('archive_find_at_point')!.handler({ lat: 46.601, lon: 14.2, radiusM: 25 });

    expect(result.structuredContent).toMatchObject({ count: 3 });
    const hits = result.structuredContent?.['hits'] as Array<{ matchType: string; clip: Record<string, unknown> }>;
    expect(hits.map((hit) => hit.clip['path']).sort()).toEqual(['a.mp4', 'b.mp4', 'c.mp4'].map((f) => path.join(root, f)));
    for (const hit of hits) {
      expect(hit.matchType).toBe('track');
      expect(hit.clip).not.toHaveProperty('track');
      expect(hit.clip).toMatchObject({ availability: 'online', tags: [] });
    }
  });

  it.for(['archive_scan', 'archive_list_clips', 'archive_list_flights', 'archive_list_segments'])(
    'bounds limit and offset in the %s input schema',
    (name) => {
      const { inputSchema } = createToolRegistry(tmpDir()).get(name)!.config;
      const base = name === 'archive_scan' ? { dirs: ['footage'] } : {};
      expect(() => inputSchema.parse({ ...base, limit: MAX_MCP_PAGE_LIMIT, offset: 0 })).not.toThrow();
      expect(() => inputSchema.parse({ ...base, limit: 0 })).toThrow();
      expect(() => inputSchema.parse({ ...base, limit: MAX_MCP_PAGE_LIMIT + 1 })).toThrow();
      expect(() => inputSchema.parse({ ...base, offset: -1 })).toThrow();
      expect(() => inputSchema.parse({ ...base, page: 1 })).toThrow();
    },
  );
});

describe('summarizeToolResult', () => {
  it('reports scalars and small objects inline and replaces arrays and large objects with placeholders', () => {
    expect(summarizeToolResult({
      count: 2, outDir: null, statuses: { ok: 2 }, records: [{}, {}], run: { note: 'x'.repeat(300) },
    })).toBe(
      'count: 2, outDir: null, statuses: {"ok":2}, records: [2 items], run: {…} (full result in structuredContent)',
    );
  });
});

describe('export_markers MCP tool', () => {
  const fps = { num: 30000, den: 1001, value: 30000 / 1001, str: '30000/1001' };

  function indexedClip(clipPath: string, durationSec: number | null): ClipUpdate {
    return {
      key: archiveClipKey(clipPath), availability: 'online', samples: [], overview: [],
      fingerprint: { size: 3, mtimeMs: 1, srtSize: null, srtMtimeMs: null, schemaVersion: CLIP_FINGERPRINT_VERSION },
      record: {
        path: clipPath, size: 3, mtimeMs: 1, status: 'no-telemetry',
        video: { fps, frames: 300, width: 3840, height: 2160, durationSec },
        cameraCreationTime: null, telemetry: null, bbox: null, track: [], error: null,
      },
    };
  }

  it('fills missing duration and fps from the indexed clips matching the requested paths', async () => {
    const root = fs.realpathSync(tmpDir());
    fs.mkdirSync(path.join(root, 'media'));
    fs.symlinkSync(path.join(root, 'media'), path.join(root, 'link'), 'junction');
    const canonicalClip = path.join(root, 'a.mp4');
    const aliasedClip = path.join(root, 'link', 'b.mp4');
    for (const file of [canonicalClip, aliasedClip]) fs.writeFileSync(file, 'mp4');
    const store = new ArchiveStore(path.join(root, 'archive.sqlite'));
    try {
      store.commit(0, [
        indexedClip(canonicalClip, 10),
        indexedClip(aliasedClip, 20),
        indexedClip(path.join(root, 'other.mp4'), 30),
      ], [], [], []);
    } finally {
      store.close();
    }
    const getTools = vi.fn();
    const exportTool = createToolRegistry(root, runBatch, getTools).get('export_markers')!;
    const range = { startSec: 1, endSec: 2, label: 'hero' };

    const lookedUp = await exportTool.handler({
      outputPath: path.join(root, 'looked-up.csv'),
      ranges: [
        { ...range, clipPath: canonicalClip },
        { ...range, clipPath: path.join(root, 'link', '..', 'a.mp4'), fps: 25 },
        { ...range, clipPath: aliasedClip },
      ],
    });
    const explicit = await exportTool.handler({
      outputPath: path.join(root, 'explicit.csv'),
      ranges: [
        { ...range, clipPath: canonicalClip, durationSec: 10, fps },
        { ...range, clipPath: canonicalClip, durationSec: 10, fps: 25 },
        { ...range, clipPath: aliasedClip, durationSec: 20, fps },
      ],
    });

    expect(lookedUp.isError).toBeUndefined();
    expect(explicit.isError).toBeUndefined();
    expect(getTools).not.toHaveBeenCalled();
    expect(fs.readFileSync(path.join(root, 'looked-up.csv'), 'utf8'))
      .toBe(fs.readFileSync(path.join(root, 'explicit.csv'), 'utf8'));
  });

  it('rejects ranges outside the allowed roots even when the archive indexes them', async () => {
    const root = fs.realpathSync(tmpDir());
    const outside = path.join(fs.realpathSync(tmpDir()), 'outside.mp4');
    fs.writeFileSync(outside, 'mp4');
    const store = new ArchiveStore(path.join(root, 'archive.sqlite'));
    try {
      store.commit(0, [indexedClip(outside, 10)], [], [], []);
    } finally {
      store.close();
    }

    const result = await createToolRegistry(root).get('export_markers')!.handler({
      outputPath: path.join(root, 'markers.csv'),
      ranges: [{ clipPath: outside, startSec: 1, endSec: 2, label: 'hero' }],
    });

    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain('path is outside allowed roots');
    expect(fs.existsSync(path.join(root, 'markers.csv'))).toBe(false);
  });

  it('applies the overwrite policy to filtered exports that drop segments outside the allowed roots', async () => {
    const root = fs.realpathSync(tmpDir());
    const insideClip = path.join(root, 'inside.mp4');
    const outsideClip = path.join(fs.realpathSync(tmpDir()), 'outside.mp4');
    const segment = {
      type: 'orbit' as const, startSec: 1, endSec: 2, durationSec: 1, smoothness: 0.5,
      exposureStable: true, meanSpeedMps: 3, meanYawRateDegPerSec: 12,
    };
    const store = new ArchiveStore(path.join(root, 'archive.sqlite'));
    try {
      store.commit(0, [
        { ...indexedClip(insideClip, 10), segments: [segment] },
        { ...indexedClip(outsideClip, 10), segments: [segment] },
      ], [], [], []);
    } finally {
      store.close();
    }
    const exportTool = createToolRegistry(root).get('export_markers')!;
    const outputPath = path.join(root, 'markers.csv');
    fs.writeFileSync(outputPath, 'keep-me');

    const refused = await exportTool.handler({ outputPath, filters: {} });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toContain('refusing to overwrite existing marker output file');
    expect(fs.readFileSync(outputPath, 'utf8')).toBe('keep-me');

    vi.stubEnv('DRONE_PATH_MCP_ALLOW_OVERWRITE', '1');
    try {
      const allowed = await exportTool.handler({ outputPath, filters: {} });
      expect(allowed.isError).toBeUndefined();
      expect(allowed.structuredContent).toMatchObject({ count: 1 });
    } finally {
      vi.unstubAllEnvs();
    }
    const csv = fs.readFileSync(outputPath, 'utf8');
    expect(csv).toContain('inside.mp4');
    expect(csv).not.toContain('outside.mp4');
  });

  it('falls back to probing when the indexed clip has no usable duration', async () => {
    const root = fs.realpathSync(tmpDir());
    const clipPath = path.join(root, 'a.mp4');
    fs.writeFileSync(clipPath, 'mp4');
    const store = new ArchiveStore(path.join(root, 'archive.sqlite'));
    try {
      store.commit(0, [indexedClip(clipPath, null)], [], [], []);
    } finally {
      store.close();
    }
    const tools = new Map<string, RegisteredTool>();
    const getTools = vi.fn(async () => { throw new Error('no ffprobe in unit tests'); });
    registerMcpTools({
      registerTool: (name: string, config: RegisteredTool['config'], handler: RegisteredTool['handler']) => {
        tools.set(name, { config, handler });
      },
    } as unknown as SdkMcpServer, {
      archiveDb: path.join(root, 'archive.sqlite'),
      allowedRoots: [root],
      getTools,
      runBatch,
      log: () => {},
    });

    const result = await tools.get('export_markers')!.handler({
      outputPath: path.join(root, 'markers.csv'),
      ranges: [{ clipPath, startSec: 1, endSec: 2, label: 'hero' }],
    });

    expect(result.isError).toBe(true);
    expect(getTools).toHaveBeenCalledOnce();
  });
});

describe('render_map_video MCP tool', () => {
  it('accepts legacy zoom arguments and returns a warning without applying them', async () => {
    const root = tmpDir();
    const videoPath = path.join(root, 'clip.mp4');
    fs.writeFileSync(videoPath, 'mp4');
    const render = vi.fn<typeof runBatch>().mockResolvedValue({ ok: 1, skipped: 0, failed: 0 });
    const tool = createToolRegistry(root, render).get('render_map_video')!;
    const active = { inputs: [videoPath], view: 'overview' };
    const legacy = { ...active, introSec: 0, outroSec: 4 };
    const warning = await tool.handler(tool.config.inputSchema.parse(legacy) as typeof legacy);
    const normal = await tool.handler(tool.config.inputSchema.parse(active) as typeof active);

    expect(warning.isError).toBeUndefined();
    expect(warning.structuredContent).toMatchObject({
      ok: 1,
      warnings: [expect.stringContaining('introSec is ignored'), expect.stringContaining('outroSec is ignored')],
    });
    expect(normal.structuredContent).not.toHaveProperty('warnings');
    expect(render).toHaveBeenCalledTimes(2);
    const [legacyConfig, normalConfig] = render.mock.calls.map(([, config]) => config);
    expect(legacyConfig).toEqual(normalConfig);
    expect(legacyConfig).not.toHaveProperty('introSec');
    expect(legacyConfig).not.toHaveProperty('outroSec');
  });
});

describe('MCP tool annotations', () => {
  const EXPECTED_ANNOTATIONS = {
    archive_scan: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    archive_list_clips: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    archive_list_flights: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    archive_find_at_point: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    archive_list_segments: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    archive_tag_clip: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    archive_untag_clip: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    archive_analyze_sharpness: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    },
    archive_get_sharpness: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    clip_get_telemetry: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    clip_extract_keyframes: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    export_markers: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    render_map_video: {
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: true,
      openWorldHint: true,
    },
  } as const;

  it('declares all four explicit boolean hints on every registered MCP tool', () => {
    const tools = createToolRegistry(tmpDir());
    const actual = Object.fromEntries(
      [...tools.entries()].map(([name, tool]) => [name, tool.config.annotations]),
    );
    expect(actual).toEqual(EXPECTED_ANNOTATIONS);
  });
});
