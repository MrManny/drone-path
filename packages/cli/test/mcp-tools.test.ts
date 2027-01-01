import fs from 'node:fs';
import path from 'node:path';

import type { McpServer as SdkMcpServer } from '@modelcontextprotocol/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ARCHIVE_AVAILABILITIES } from 'drone-path-archive/query';
import { ArchiveStore, CLIP_FINGERPRINT_VERSION, archiveClipKey } from 'drone-path-archive/store';
import type { ClipUpdate } from 'drone-path-archive/store';
import { analyzeArchiveSharpness, exportArchiveSharpnessNdjson, getArchiveSharpness } from 'drone-path-archive/sharpness';
import type * as archiveSharpnessModule from 'drone-path-archive/sharpness';
import { extractContactSheet } from 'drone-path-core/contact-sheet';
import type { ContactSheetResult } from 'drone-path-core/contact-sheet';
import type * as contactSheetModule from 'drone-path-core/contact-sheet';
import { DEFAULT_CAMERA_FOV, projectGroundFootprint } from 'drone-path-core/ground-footprint';
import type { GroundCamera } from 'drone-path-core/ground-footprint';
import { DEG_TO_RAD, METERS_PER_DEGREE, normalizeLongitude } from 'drone-path-core/geo';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';
import { extractKeyframes, parseKeyframeSpecs } from 'drone-path-core/keyframes';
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

vi.mock('drone-path-core/contact-sheet', async (importOriginal) => {
  const actual = await importOriginal<typeof contactSheetModule>();
  return {
    ...actual,
    extractContactSheet: vi.fn(),
  };
});

vi.mock('drone-path-core/keyframes', async (importOriginal) => {
  const actual = await importOriginal<typeof keyframesModule>();
  return {
    ...actual,
    extractKeyframes: vi.fn(),
  };
});

// Stores opened by lazy factories stay open for the process lifetime; Windows
// locks open SQLite files, so close them before cleanupTmpDirs() removes dirs.
const trackedStores: ArchiveStore[] = [];

function trackStore(store: ArchiveStore): ArchiveStore {
  trackedStores.push(store);
  return store;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  for (const store of trackedStores.splice(0)) store.close();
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

  const archiveDb = path.join(allowedRoot, 'archive.sqlite');
  let archiveStore: ArchiveStore | undefined;
  registerMcpTools(fakeServer, {
    archiveDb,
    archiveStore: () => (archiveStore ??= trackStore(new ArchiveStore(archiveDb))),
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

  it('supports string and object range inputs and requires exactly one of at or range', async () => {
    const root = tmpDir();
    const realRoot = fs.realpathSync(root);
    const videoPath = path.join(root, 'clip.mp4');
    fs.writeFileSync(videoPath, 'mp4');
    const tools = createToolRegistry(root);
    const tool = tools.get('clip_extract_keyframes')!;
    const schema = tool.config.inputSchema;
    const extractSpy = vi.mocked(extractKeyframes).mockResolvedValue([]);

    await tool.handler({ videoPath, range: '0-2s@0.5' });
    expect(extractSpy).toHaveBeenNthCalledWith(
      1,
      path.join(realRoot, 'clip.mp4'),
      expect.objectContaining({ range: { startSec: 0, endSec: 2, stepSec: 0.5 } }),
    );

    const objRange = { startSec: 1, endSec: 3, stepSec: 1 };
    expect(() => schema.parse({ videoPath, range: objRange })).not.toThrow();
    await tool.handler({ videoPath, range: objRange });
    expect(extractSpy).toHaveBeenNthCalledWith(
      2,
      path.join(realRoot, 'clip.mp4'),
      expect.objectContaining({ range: objRange }),
    );

    expect(() => schema.parse({ videoPath })).toThrow();
    expect(() => schema.parse({ videoPath, at: '1.0', range: '0-2@1' })).toThrow();
    expect(() =>
      schema.parse({ videoPath, range: { startSec: 3, endSec: 1, stepSec: 1 } }),
    ).toThrow();
    expect(() =>
      schema.parse({ videoPath, range: { startSec: 0, endSec: 2, stepSec: 0 } }),
    ).toThrow();
    expect(() =>
      schema.parse({ videoPath, range: { startSec: 0, endSec: 2, stepSec: 1, extra: true } }),
    ).toThrow();

    const bothErr = await tool.handler({ videoPath, at: '1.0', range: '0-2@1' });
    expect(bothErr.isError).toBe(true);
    expect(bothErr.content[0]?.text).toContain('specify either at or range');

    const neitherErr = await tool.handler({ videoPath });
    expect(neitherErr.isError).toBe(true);
    expect(neitherErr.content[0]?.text).toContain('specify either at or range');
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

describe('clip extraction overwrite policy', () => {
  it('refuses existing keyframe files unless DRONE_PATH_MCP_ALLOW_OVERWRITE is set', async () => {
    const root = tmpDir();
    const videoPath = path.join(root, 'clip.mp4');
    const existing = path.join(root, 'clip_f30_1000ms.jpg');
    fs.writeFileSync(videoPath, 'mp4');
    fs.writeFileSync(existing, 'jpeg');
    const tools = createToolRegistry(root);
    const extractSpy = vi.mocked(extractKeyframes).mockResolvedValue([]);

    await tools.get('clip_extract_keyframes')!.handler({ videoPath, at: '1.0' });
    const validateOutPath = extractSpy.mock.calls[0][1].validateOutPath!;
    expect(() => validateOutPath(existing)).toThrow(
      'refusing to overwrite existing keyframe output file',
    );
    expect(() => validateOutPath(path.join(root, 'fresh.jpg'))).not.toThrow();

    vi.stubEnv('DRONE_PATH_MCP_ALLOW_OVERWRITE', '1');
    expect(() => validateOutPath(existing)).not.toThrow();
  });

  it('refuses an existing contact sheet before extracting unless DRONE_PATH_MCP_ALLOW_OVERWRITE is set', async () => {
    const root = tmpDir();
    const videoPath = path.join(root, 'clip.mp4');
    const outPath = path.join(root, 'sheet.jpg');
    fs.writeFileSync(videoPath, 'mp4');
    fs.writeFileSync(outPath, 'jpeg');
    const tools = createToolRegistry(root);
    const tool = tools.get('clip_extract_contact_sheet')!;
    const extractSpy = vi.mocked(extractContactSheet);

    const refused = await tool.handler({ videoPath, outPath });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]?.text).toContain(
      'refusing to overwrite existing contact sheet output file',
    );
    expect(extractSpy).not.toHaveBeenCalled();

    vi.stubEnv('DRONE_PATH_MCP_ALLOW_OVERWRITE', 'true');
    extractSpy.mockResolvedValueOnce({} as ContactSheetResult);
    const allowed = await tool.handler({ videoPath, outPath });
    expect(allowed.isError).toBeFalsy();
    expect(extractSpy).toHaveBeenCalledWith(
      fs.realpathSync(videoPath),
      expect.objectContaining({ outPath: fs.realpathSync(outPath) }),
    );
  });
});

describe('clip_extract_contact_sheet MCP tool', () => {
  it('forwards options, enforces allowed roots, and returns structured metadata', async () => {
    const root = tmpDir();
    const realRoot = fs.realpathSync(root);
    const videoPath = path.join(root, 'clip.mp4');
    const outPath = path.join(root, 'sheets', 'overview.jpg');
    fs.writeFileSync(videoPath, 'mp4');
    const tools = createToolRegistry(root);
    const tool = tools.get('clip_extract_contact_sheet');
    expect(tool).toBeDefined();

    const expected: ContactSheetResult = {
      videoPath: path.join(realRoot, 'clip.mp4'),
      path: path.join(realRoot, 'sheets', 'overview.jpg'),
      width: 640,
      height: 360,
      cols: 2,
      rows: 2,
      fromSec: 2,
      toSec: 10,
      tiles: [
        { index: 0, row: 0, col: 0, tSec: 3, frame: 90 },
        { index: 1, row: 0, col: 1, tSec: 5, frame: 150 },
        { index: 2, row: 1, col: 0, tSec: 7, frame: 210 },
        { index: 3, row: 1, col: 1, tSec: 9, frame: 270 },
      ],
    };
    const extractSpy = vi.mocked(extractContactSheet).mockResolvedValueOnce(expected);

    const response = await tool!.handler({
      videoPath,
      fromSec: 2,
      toSec: 10,
      cols: 2,
      rows: 2,
      tileWidth: 320,
      timestamps: false,
      outPath,
    });

    expect(extractSpy).toHaveBeenCalledWith(
      path.join(realRoot, 'clip.mp4'),
      expect.objectContaining({
        fromSec: 2,
        toSec: 10,
        cols: 2,
        rows: 2,
        tileWidth: 320,
        timestamps: false,
        outPath: path.join(realRoot, 'sheets', 'overview.jpg'),
        validateOutPath: expect.any(Function),
      }),
    );
    expect(response.structuredContent).toEqual(expected);

    // Default output path validation rejects symlinks pointing outside allowed roots.
    const outsideDir = tmpDir();
    const outsideFile = path.join(outsideDir, 'escaped.jpg');
    fs.writeFileSync(outsideFile, 'secret');
    const defaultLink = path.join(realRoot, 'clip_sheet.jpg');
    fs.symlinkSync(outsideFile, defaultLink);
    const validateOutPath = extractSpy.mock.calls[0][1].validateOutPath!;
    expect(() => validateOutPath(defaultLink)).toThrow(/outside allowed roots/);
  });

  it('forwards includeTelemetry and rejects invalid grid, telemetry, or timestamp parameters in inputSchema', async () => {
    const root = tmpDir();
    const realRoot = fs.realpathSync(root);
    const videoPath = path.join(root, 'clip.mp4');
    fs.writeFileSync(videoPath, 'mp4');
    const tools = createToolRegistry(root);
    const tool = tools.get('clip_extract_contact_sheet')!;
    const schema = tool.config.inputSchema;

    const extractSpy = vi.mocked(extractContactSheet).mockResolvedValueOnce({
      videoPath: path.join(realRoot, 'clip.mp4'),
      path: path.join(realRoot, 'clip_sheet.jpg'),
      width: 960,
      height: 540,
      cols: 2,
      rows: 1,
      fromSec: 0,
      toSec: 10,
      tiles: [
        { index: 0, row: 0, col: 0, tSec: 2.5, frame: 75, telemetry: null },
        { index: 1, row: 0, col: 1, tSec: 7.5, frame: 225, telemetry: null },
      ],
    });

    const response = await tool.handler({ videoPath, cols: 2, rows: 1, includeTelemetry: true });
    expect(extractSpy).toHaveBeenCalledWith(
      path.join(realRoot, 'clip.mp4'),
      expect.objectContaining({ includeTelemetry: true }),
    );
    expect((response.structuredContent?.tiles as Array<{ telemetry?: unknown }>)[0]).toHaveProperty(
      'telemetry',
      null,
    );

    expect(() =>
      schema.parse({ videoPath: path.join(root, 'clip.mp4'), cols: 0 }),
    ).toThrow();
    expect(() =>
      schema.parse({ videoPath: path.join(root, 'clip.mp4'), rows: 21 }),
    ).toThrow();
    expect(() =>
      schema.parse({ videoPath: path.join(root, 'clip.mp4'), tileWidth: 0 }),
    ).toThrow();
    expect(() =>
      schema.parse({ videoPath: path.join(root, 'clip.mp4'), timestamps: 'no' }),
    ).toThrow();
    expect(() =>
      schema.parse({ videoPath: path.join(root, 'clip.mp4'), includeTelemetry: 'yes' }),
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
      clipPath: path.join(realRoot, 'clip.mp4'),
      availability: 'online',
      tags: ['Castle'],
      cached: false,
      run: {
        runId: 1,
        clipPath: path.join(realRoot, 'clip.mp4'),
        fingerprintKey: '{"size":3,"mtimeMs":1}',
        method: 'ffmpeg-blurdetect',
        version: '1',
        settings: { mode: 'sampled', stride: 30, analysisWidth: 640, minEdgeCoverage: 0.002 },
        sampleCount: 3,
        analyzedAtMs: 1000,
      },
    });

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
      clipPath: path.join(realRoot, 'offline.mp4'),
      availability: 'offline',
      tags: ['Castle'],
      analyzed: true,
      run: {
        runId: 1,
        clipPath: path.join(realRoot, 'offline.mp4'),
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
      clipPath: path.join(realRoot, 'offline.mp4'),
      tags: ['Castle'],
      outPath: path.join(realRoot, 'nested', 'timeline-new.ndjson'),
      format: 'ndjson',
      count: 2,
    });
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

  it.for(['archive_scan', 'archive_list_clips', 'archive_list_flights', 'archive_find_shots_at_point', 'archive_list_segments'])(
    'bounds limit and offset in the %s input schema',
    (name) => {
      const { inputSchema } = createToolRegistry(tmpDir()).get(name)!.config;
      const base = name === 'archive_scan'
        ? { dirs: ['footage'] }
        : name === 'archive_find_shots_at_point'
          ? { lat: 46.7, lon: 14.4 }
          : {};
      expect(() => inputSchema.parse({ ...base, limit: MAX_MCP_PAGE_LIMIT, offset: 0 })).not.toThrow();
      expect(() => inputSchema.parse({ ...base, limit: 0 })).toThrow();
      expect(() => inputSchema.parse({ ...base, limit: MAX_MCP_PAGE_LIMIT + 1 })).toThrow();
      expect(() => inputSchema.parse({ ...base, offset: -1 })).toThrow();
      expect(() => inputSchema.parse({ ...base, page: 1 })).toThrow();
    },
  );
});

describe('archive_find_shots_at_point MCP tool', () => {
  const pier = { lat: 46.7554, lon: 14.4532 };

  function cameraForTarget(x: number, y: number, altitudeM = 100): GroundCamera {
    const halfW = Math.tan((DEFAULT_CAMERA_FOV.horizontalDeg * DEG_TO_RAD) / 2);
    const halfH = Math.tan((DEFAULT_CAMERA_FOV.verticalDeg * DEG_TO_RAD) / 2);
    const eastM = -x * halfW * altitudeM;
    const northM = -y * halfH * altitudeM;
    return {
      lat: pier.lat + northM / METERS_PER_DEGREE,
      lon: normalizeLongitude(pier.lon + eastM / (METERS_PER_DEGREE * Math.cos(pier.lat * DEG_TO_RAD))),
      altitudeM,
      pitchDeg: -90,
      yawDeg: 0,
      rollDeg: 0,
    };
  }

  function gazeSample(tSec: number, x: number, y = 0) {
    const camera = cameraForTarget(x, y);
    return { tSec, polygon: projectGroundFootprint(camera)!, camera };
  }

  function shotClip(
    clipPath: string,
    availability: 'online' | 'offline',
    gaze: ReturnType<typeof gazeSample>[],
    segment: { type: 'smooth-glide' | 'orbit'; startSec: number; endSec: number; smoothness: number },
  ): ClipUpdate {
    return {
      key: archiveClipKey(clipPath),
      availability,
      samples: [
        { lat: pier.lat, lon: pier.lon, tSec: segment.startSec, segment: 0 },
        { lat: pier.lat, lon: pier.lon, tSec: segment.endSec, segment: 0 },
      ],
      overview: [[{ lat: pier.lat, lon: pier.lon, tSec: segment.startSec }]],
      fingerprint: { size: 3, mtimeMs: 1, srtSize: null, srtMtimeMs: null, schemaVersion: CLIP_FINGERPRINT_VERSION },
      record: {
        path: clipPath,
        size: 3,
        mtimeMs: 1,
        status: 'ok',
        video: { fps: { num: 30, den: 1, value: 30, str: '30' }, frames: 1200, width: 3840, height: 2160, durationSec: 40 },
        cameraCreationTime: '2026-05-25T09:00:00Z',
        telemetry: { source: 'cammeta', method: 'dvtm-packets', fixCount: 2, noLock: 0, trackDistanceM: 100 },
        bbox: { minLat: pier.lat - 0.001, minLon: pier.lon - 0.001, maxLat: pier.lat + 0.001, maxLon: pier.lon + 0.001 },
        track: [[{ lat: pier.lat, lon: pier.lon, tSec: segment.startSec }, { lat: pier.lat, lon: pier.lon, tSec: segment.endSec }]],
        error: null,
      },
      segments: [{
        type: segment.type,
        startSec: segment.startSec,
        endSec: segment.endSec,
        durationSec: segment.endSec - segment.startSec,
        smoothness: segment.smoothness,
        exposureStable: true,
        meanSpeedMps: 4,
        meanYawRateDegPerSec: segment.type === 'orbit' ? 12 : 0.2,
      }],
      gaze,
    };
  }

  function seedShotArchive() {
    const root = fs.realpathSync(tmpDir());
    const outside = fs.realpathSync(tmpDir());
    const escapeLink = path.join(root, 'escape-link');
    fs.symlinkSync(outside, escapeLink, process.platform === 'win32' ? 'junction' : 'dir');

    const onlineClip = path.join(root, 'orbit.mp4');
    const offlineInRoot = path.join(root, 'missing-drive', 'pier.mp4');
    const outsideOnline = path.join(outside, 'outside-online.mp4');
    const outsideOffline = path.join(outside, 'outside-offline.mp4');
    const escapedOffline = path.join(escapeLink, 'escaped-offline.mp4');

    fs.writeFileSync(onlineClip, 'mp4');
    fs.writeFileSync(outsideOnline, 'mp4');

    const store = new ArchiveStore(path.join(root, 'archive.sqlite'));
    try {
      store.commit(0, [
        shotClip(
          offlineInRoot,
          'offline',
          [
            ...[10, 11, 12, 13].map((t) => gazeSample(t, 0.4)),
            gazeSample(20, 2.5),
            ...[30, 31, 32, 33, 34, 35, 36].map((t) => gazeSample(t, -0.1)),
          ],
          { type: 'smooth-glide', startSec: 0, endSec: 40, smoothness: 0.92 },
        ),
        shotClip(
          onlineClip,
          'online',
          [0, 1, 2, 3, 4].map((t) => gazeSample(t, 0.2)),
          { type: 'orbit', startSec: 0, endSec: 12, smoothness: 0.97 },
        ),
        // Out-of-root clips have longer duration, higher smoothness, and 0% center distance
        // so any failure to enforce --allow-root before counting/paging would show up immediately.
        shotClip(
          outsideOnline,
          'online',
          [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((t) => gazeSample(t, 0)),
          { type: 'smooth-glide', startSec: 0, endSec: 15, smoothness: 0.99 },
        ),
        shotClip(
          outsideOffline,
          'offline',
          [0, 1, 2, 3, 4, 5, 6, 7, 8].map((t) => gazeSample(t, 0)),
          { type: 'orbit', startSec: 0, endSec: 12, smoothness: 0.99 },
        ),
        shotClip(
          escapedOffline,
          'offline',
          [0, 1, 2, 3, 4, 5, 6, 7].map((t) => gazeSample(t, 0)),
          { type: 'orbit', startSec: 0, endSec: 12, smoothness: 0.99 },
        ),
      ], [], [], []);
      store.updateClipTags(archiveClipKey(offlineInRoot), 'add', ['Pier', 'Golden hour']);
      store.updateClipTags(archiveClipKey(onlineClip), 'add', ['Pier']);
      store.updateClipTags(archiveClipKey(outsideOnline), 'add', ['Pier']);
      store.updateClipTags(archiveClipKey(outsideOffline), 'add', ['Pier']);
      store.updateClipTags(archiveClipKey(escapedOffline), 'add', ['Pier']);
    } finally {
      store.close();
    }

    return { root, onlineClip, offlineInRoot, tools: createToolRegistry(root) };
  }

  it('enforces --allow-root for online and offline clips before counting and pagination, and omits tracks', async () => {
    const { offlineInRoot, onlineClip, tools } = seedShotArchive();
    const tool = tools.get('archive_find_shots_at_point')!;

    const empty = await tool.handler({ lat: 0, lon: 0 });
    expect(empty.isError).toBeUndefined();
    expect(empty.structuredContent).toEqual({
      total: 0, count: 0, limit: 100, offset: 0, truncated: false, shots: [],
    });

    const page1 = await tool.handler({
      lat: pier.lat,
      lon: pier.lon,
      sortBy: 'closest-to-center',
      limit: 2,
      offset: 0,
    });
    expect(page1.isError).toBeUndefined();
    expect(page1.structuredContent).toMatchObject({
      total: 3, count: 2, limit: 2, offset: 0, truncated: true,
    });
    const shots1 = page1.structuredContent?.['shots'] as Array<Record<string, unknown>>;
    expect(shots1.map((s) => ({
      path: (s['clip'] as Record<string, unknown>)['path'],
      availability: s['availability'],
      startSec: s['startSec'],
      endSec: s['endSec'],
      durationSec: s['durationSec'],
      motionType: s['motionType'],
      meanCenterDistancePct: s['meanCenterDistancePct'],
      closestSampleTimeSec: s['closestSampleTimeSec'],
    }))).toEqual([
      {
        path: offlineInRoot,
        availability: 'offline',
        startSec: 30,
        endSec: 36,
        durationSec: 6,
        motionType: 'smooth-glide',
        meanCenterDistancePct: 10,
        closestSampleTimeSec: 30,
      },
      {
        path: onlineClip,
        availability: 'online',
        startSec: 0,
        endSec: 4,
        durationSec: 4,
        motionType: 'orbit',
        meanCenterDistancePct: 20,
        closestSampleTimeSec: 0,
      },
    ]);
    for (const shot of shots1) {
      expect(shot['clip']).not.toHaveProperty('track');
      expect(parseKeyframeSpecs(String(shot['closestSampleTimeSec']))).toEqual([
        { kind: 'time', tSec: shot['closestSampleTimeSec'] as number },
      ]);
    }

    const page2 = await tool.handler({
      lat: pier.lat,
      lon: pier.lon,
      sortBy: 'closest-to-center',
      limit: 2,
      offset: 2,
    });
    expect(page2.structuredContent).toMatchObject({
      total: 3, count: 1, limit: 2, offset: 2, truncated: false,
    });
    const shots2 = page2.structuredContent?.['shots'] as Array<Record<string, unknown>>;
    expect(shots2.map((s) => [(s['clip'] as Record<string, unknown>)['path'], s['startSec']])).toEqual([
      [offlineInRoot, 10],
    ]);

    const pastEnd = await tool.handler({ lat: pier.lat, lon: pier.lon, offset: 10 });
    expect(pastEnd.structuredContent).toMatchObject({
      total: 3, count: 0, limit: 100, offset: 10, truncated: false, shots: [],
    });
  });

  it('supports shared filters and sort orders across allowed records', async () => {
    const { offlineInRoot, onlineClip, tools } = seedShotArchive();
    const tool = tools.get('archive_find_shots_at_point')!;

    const bySmoothness = await tool.handler({ lat: pier.lat, lon: pier.lon, sortBy: 'smoothness' });
    const smoothShots = bySmoothness.structuredContent?.['shots'] as Array<Record<string, unknown>>;
    expect(smoothShots.map((s) => [(s['clip'] as Record<string, unknown>)['path'], s['startSec']])).toEqual([
      [onlineClip, 0],
      [offlineInRoot, 10],
      [offlineInRoot, 30],
    ]);

    const filtered = await tool.handler({
      lat: pier.lat,
      lon: pier.lon,
      minDurationSec: 5,
      segmentType: 'smooth-glide',
      minSmoothness: 0.9,
      availability: 'offline',
      tags: ['golden hour'],
    });
    expect(filtered.structuredContent).toMatchObject({ total: 1, count: 1, truncated: false });
    const filteredShots = filtered.structuredContent?.['shots'] as Array<Record<string, unknown>>;
    expect(filteredShots.map((s) => [(s['clip'] as Record<string, unknown>)['path'], s['durationSec']])).toEqual([
      [offlineInRoot, 6],
    ]);

    const onlineOnly = await tool.handler({ lat: pier.lat, lon: pier.lon, availability: 'online' });
    const onlineShots = onlineOnly.structuredContent?.['shots'] as Array<Record<string, unknown>>;
    expect(onlineShots.map((s) => (s['clip'] as Record<string, unknown>)['path'])).toEqual([onlineClip]);
  });

  it('validates input arguments cleanly', async () => {
    const { tools } = seedShotArchive();
    const tool = tools.get('archive_find_shots_at_point')!;
    const { inputSchema } = tool.config;

    expect(() => inputSchema.parse({ lat: 46.7, lon: 14.4, minDurationSec: -1 })).toThrow();
    expect(() => inputSchema.parse({ lat: 46.7, lon: 14.4, minSmoothness: 1.5 })).toThrow();
    expect(() => inputSchema.parse({ lat: 46.7, lon: 14.4, sortBy: 'fastest' })).toThrow();
    expect(() => inputSchema.parse({ lat: 46.7, lon: 14.4, segmentType: 'pan' })).toThrow();
    expect(() => inputSchema.parse({ lat: 46.7, lon: 14.4, availability: 'deleted' })).toThrow();

    const poleResult = await tool.handler({ lat: 90, lon: 0 });
    expect(poleResult.isError).toBe(true);
    expect(poleResult.content[0]?.text).toContain('expected valid latitude and longitude');
  });

  it.for(ARCHIVE_AVAILABILITIES)('accepts each availability value in the list and shots-at-point schemas', (availability) => {
    const { tools } = seedShotArchive();
    const listSchema = tools.get('archive_list_clips')!.config.inputSchema;
    const shotsSchema = tools.get('archive_find_shots_at_point')!.config.inputSchema;
    expect(listSchema.parse({ availability })).toMatchObject({ availability });
    expect(shotsSchema.parse({ lat: 46.7, lon: 14.4, availability })).toMatchObject({ availability });
  });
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

  it('reports marker range boundary issues from the shared shape fields in declaration order', () => {
    const root = fs.realpathSync(tmpDir());
    const { inputSchema } = createToolRegistry(root).get('export_markers')!.config;
    type SchemaIssue = { path: Array<string | number>; message: string };
    let issues: SchemaIssue[] | undefined;
    try {
      inputSchema.parse({
        outputPath: path.join(root, 'markers.csv'),
        ranges: [{ clipPath: 'a.mp4', startSec: -1, endSec: -2, label: '' }],
      });
    } catch (error) {
      issues = (error as { issues: SchemaIssue[] }).issues;
    }
    expect(issues?.map(({ path: issuePath, message }) => [issuePath, message])).toEqual([
      [['ranges', 0, 'startSec'], 'Too small: expected number to be >=0'],
      [['ranges', 0, 'endSec'], 'Too small: expected number to be >=0'],
      [['ranges', 0, 'label'], 'Too small: expected string to have >=1 characters'],
    ]);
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
      archiveStore: () => trackStore(new ArchiveStore(path.join(root, 'archive.sqlite'))),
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

  it('forwards valid hudScale values and rejects out-of-range or non-numeric values', async () => {
    const root = tmpDir();
    const videoPath = path.join(root, 'clip.mp4');
    fs.writeFileSync(videoPath, 'mp4');
    const render = vi.fn<typeof runBatch>().mockResolvedValue({ ok: 1, skipped: 0, failed: 0 });
    const tool = createToolRegistry(root, render).get('render_map_video')!;

    for (const hudScale of [0.5, 1, 1.5, 2.5]) {
      const parsed = tool.config.inputSchema.parse({ inputs: [videoPath], hudScale });
      const res = await tool.handler(parsed as { inputs: string[]; hudScale: number });
      expect(res.isError).toBeUndefined();
      expect(render.mock.calls.at(-1)?.[1].hudScale).toBe(hudScale);
    }

    for (const bad of [0, 0.4, 2.6, Number.NaN, Number.POSITIVE_INFINITY, 'big']) {
      expect(() => tool.config.inputSchema.parse({ inputs: [videoPath], hudScale: bad })).toThrow();
    }
  });

  it('forwards valid hudPosition values and rejects invalid values', async () => {
    const root = tmpDir();
    const videoPath = path.join(root, 'clip.mp4');
    fs.writeFileSync(videoPath, 'stub');
    const render = vi.fn<typeof runBatch>().mockResolvedValue({ ok: 1, skipped: 0, failed: 0 });
    const tool = createToolRegistry(root, render).get('render_map_video')!;

    for (const hudPosition of [
      'top-left',
      'top-center',
      'top-right',
      'bottom-left',
      'bottom-center',
      'bottom-right',
    ] as const) {
      const parsed = tool.config.inputSchema.parse({ inputs: [videoPath], hudPosition });
      const res = await tool.handler(parsed as { inputs: string[]; hudPosition: typeof hudPosition });
      expect(res.isError).toBeUndefined();
      expect(render.mock.calls.at(-1)?.[1].hudPosition).toBe(hudPosition);
    }

    for (const bad of ['center', 'middle', 123]) {
      expect(() => tool.config.inputSchema.parse({ inputs: [videoPath], hudPosition: bad })).toThrow();
    }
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
    archive_find_shots_at_point: {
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
    clip_extract_contact_sheet: {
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

function buildSyntheticDjiJpeg(xmpXml?: string): Buffer {
  const soi = Buffer.from([0xff, 0xd8]);
  const eoi = Buffer.from([0xff, 0xd9]);
  if (!xmpXml) return Buffer.concat([soi, eoi]);
  const header = Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'ascii');
  const body = Buffer.from(xmpXml, 'utf8');
  const payload = Buffer.concat([header, body]);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(payload.length + 2, 0);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1]), length, payload]);
  return Buffer.concat([soi, app1, eoi]);
}

describe('MCP photo support', () => {
  it('reads DJI XMP photo telemetry in clip_get_telemetry without invoking FFmpeg', async () => {
    const root = tmpDir();
    const photoPath = path.join(root, 'DJI_0001.JPG');
    const xmp = `<x:xmpmeta xmlns:x="adobe:ns:meta/">
      <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
        <rdf:Description
          xmlns:drone-dji="http://www.dji.com/drone-dji/1.0/"
          xmlns:xmp="http://ns.adobe.com/xap/1.0/"
          drone-dji:GpsLatitude="+46.620000"
          drone-dji:GpsLongitude="+14.310000"
          drone-dji:AbsoluteAltitude="+520.5"
          drone-dji:RelativeAltitude="+45.0"
          drone-dji:GimbalYawDegree="-120.5"
          drone-dji:GimbalPitchDegree="-35.0"
          drone-dji:FlightYawDegree="88.0"
          xmp:CreateDate="2026-07-15T10:20:30+02:00"
        />
      </rdf:RDF>
    </x:xmpmeta>`;
    fs.writeFileSync(photoPath, buildSyntheticDjiJpeg(xmp));

    const getTools = vi.fn(async () => ({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' }));
    const tools = createToolRegistry(root, runBatch, getTools);
    const tool = tools.get('clip_get_telemetry')!;
    const res = await tool.handler({ videoPath: photoPath });

    expect(res.isError).toBeUndefined();
    expect(getTools).not.toHaveBeenCalled();
    expect(res.structuredContent).toMatchObject({
      videoPath: fs.realpathSync(photoPath),
      mediaType: 'photo',
      status: 'ok',
      video: null,
      segments: [],
      totalTrackRecords: 1,
      telemetry: {
        source: 'xmp',
        method: 'photo-xmp',
        fixCount: 1,
      },
    });
    expect(res.structuredContent?.samples).toEqual([{
      tSec: 0,
      lat: 46.62,
      lon: 14.31,
      altRelM: 45,
      altAbsM: 520.5,
      yawDeg: 88,
      gimbalYawDeg: -120.5,
      gimbalPitchDeg: -35,
      iso: null,
      shutterTime: null,
    }]);
  });

  it('returns no-gps status in clip_get_telemetry for a DJI photo with (0, 0) coordinates', async () => {
    const root = tmpDir();
    const photoPath = path.join(root, 'NO_LOCK.JPG');
    const xmp = `<x:xmpmeta xmlns:x="adobe:ns:meta/">
      <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
        <rdf:Description
          xmlns:drone-dji="http://www.dji.com/drone-dji/1.0/"
          xmlns:xmp="http://ns.adobe.com/xap/1.0/"
          drone-dji:GpsLatitude="0"
          drone-dji:GpsLongitude="0"
          drone-dji:RelativeAltitude="+25.0"
          drone-dji:GimbalPitchDegree="-30.0"
          xmp:CreateDate="2026-07-15T10:20:30+02:00"
        />
      </rdf:RDF>
    </x:xmpmeta>`;
    fs.writeFileSync(photoPath, buildSyntheticDjiJpeg(xmp));

    const getTools = vi.fn(async () => ({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' }));
    const tools = createToolRegistry(root, runBatch, getTools);
    const tool = tools.get('clip_get_telemetry')!;
    const res = await tool.handler({ videoPath: photoPath });

    expect(res.isError).toBeUndefined();
    expect(getTools).not.toHaveBeenCalled();
    expect(res.structuredContent).toMatchObject({
      mediaType: 'photo',
      status: 'no-gps',
      photo: { creationTime: '2026-07-15T10:20:30+02:00' },
      telemetry: {
        source: 'xmp',
        method: 'photo-xmp',
        fixCount: 0,
        noLock: 1,
        bbox: null,
      },
      totalTrackRecords: 1,
    });
  });

  it('returns no-telemetry status in clip_get_telemetry for a JPEG without GPS', async () => {
    const root = tmpDir();
    const photoPath = path.join(root, 'plain.jpg');
    fs.writeFileSync(photoPath, buildSyntheticDjiJpeg());

    const getTools = vi.fn(async () => ({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' }));
    const tools = createToolRegistry(root, runBatch, getTools);
    const tool = tools.get('clip_get_telemetry')!;
    const res = await tool.handler({ videoPath: photoPath });

    expect(res.isError).toBeUndefined();
    expect(getTools).not.toHaveBeenCalled();
    expect(res.structuredContent).toMatchObject({
      mediaType: 'photo',
      status: 'no-telemetry',
      telemetry: null,
      segments: [],
      totalTrackRecords: 0,
      samples: [],
    });
  });

  it('fails fast on video-only MCP tools invoked on photos', async () => {
    const root = tmpDir();
    const photoPath = path.join(root, 'DJI_0002.JPG');
    fs.writeFileSync(photoPath, buildSyntheticDjiJpeg());
    const getTools = vi.fn(async () => ({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' }));
    const tools = createToolRegistry(root, runBatch, getTools);

    const kf = await tools.get('clip_extract_keyframes')!.handler({ videoPath: photoPath, at: '0' });
    expect(kf.isError).toBe(true);
    expect(kf.content[0].text).toContain('clip_extract_keyframes only supports video recordings');

    const cs = await tools.get('clip_extract_contact_sheet')!.handler({ videoPath: photoPath });
    expect(cs.isError).toBe(true);
    expect(cs.content[0].text).toContain('clip_extract_contact_sheet only supports video recordings');

    const render = await tools.get('render_map_video')!.handler({ inputs: [photoPath] });
    expect(render.isError).toBe(true);
    expect(render.content[0].text).toContain('render_map_video only supports video recordings');

    const segs = await tools.get('archive_list_segments')!.handler({ mediaType: 'photo' });
    expect(segs.isError).toBe(true);
    expect(segs.content[0].text).toContain('archive_list_segments only supports video recordings');

    for (const name of ['archive_list_clips', 'archive_list_flights']) {
      const listed = await tools.get(name)!.handler({ mediaType: 'photo', segmentType: 'orbit' });
      expect(listed.isError).toBe(true);
      expect(listed.content[0].text).toContain('shot segment filters only apply to video recordings');
    }

    const markersByFilter = await tools.get('export_markers')!.handler({
      outputPath: path.join(root, 'markers.csv'),
      filters: { mediaType: 'photo' },
    });
    expect(markersByFilter.isError).toBe(true);
    expect(markersByFilter.content[0].text).toContain('export_markers only supports video recordings');

    const markersByRange = await tools.get('export_markers')!.handler({
      outputPath: path.join(root, 'markers.csv'),
      ranges: [{ clipPath: photoPath, startSec: 0, endSec: 1, label: 'shot' }],
    });
    expect(markersByRange.isError).toBe(true);
    expect(markersByRange.content[0].text).toContain('export_markers only supports video recordings');

    expect(getTools).not.toHaveBeenCalled();
  });

  it('filters photos and videos by mediaType in archive_list_clips and archive_find_at_point', async () => {
    const root = tmpDir();
    const videoPath = path.join(root, 'DJI_0001.MP4');
    const photoPath = path.join(root, 'DJI_0002.JPG');
    fs.writeFileSync(videoPath, 'mp4');
    fs.writeFileSync(photoPath, 'jpg');

    const archiveDb = path.join(root, 'archive.sqlite');
    const store = new ArchiveStore(archiveDb);
    const makeUpdate = (file: string, mediaType: 'video' | 'photo'): ClipUpdate => ({
      key: archiveClipKey(file),
      availability: 'online',
      samples: [{ tSec: 0, lat: 46.6, lon: 14.3, segment: 0 }],
      overview: [[{ tSec: 0, lat: 46.6, lon: 14.3 }]],
      fingerprint: { size: 10, mtimeMs: 1000, srtSize: null, srtMtimeMs: null, schemaVersion: CLIP_FINGERPRINT_VERSION },
      record: {
        path: file,
        mediaType,
        size: 10,
        mtimeMs: 1000,
        status: 'ok',
        video: null,
        cameraCreationTime: '2026-07-15T10:00:00Z',
        telemetry: {
          source: mediaType === 'photo' ? 'xmp' : 'cammeta',
          method: mediaType === 'photo' ? 'photo-xmp' : 'dvtm-packets',
          fixCount: 1,
          noLock: 0,
          trackDistanceM: 0,
        },
        bbox: { minLat: 46.6, minLon: 14.3, maxLat: 46.6, maxLon: 14.3 },
        track: [[{ tSec: 0, lat: 46.6, lon: 14.3 }]],
        error: null,
      },
      gaze: [],
      segments: [],
    });
    store.commit(0, [makeUpdate(videoPath, 'video'), makeUpdate(photoPath, 'photo')], [], [], []);
    store.close();

    const tools = createToolRegistry(root);
    const listTool = tools.get('archive_list_clips')!;
    const flightsTool = tools.get('archive_list_flights')!;
    const nearTool = tools.get('archive_find_at_point')!;

    const allClips = await listTool.handler({ mediaType: 'all' });
    expect(allClips.isError).toBeUndefined();
    expect(allClips.structuredContent?.total).toBe(2);

    const photosOnly = await listTool.handler({ mediaType: 'photo' });
    expect(photosOnly.isError).toBeUndefined();
    expect(photosOnly.structuredContent?.total).toBe(1);
    expect((photosOnly.structuredContent?.clips as { mediaType?: string }[])[0].mediaType).toBe('photo');

    const photoFlights = await flightsTool.handler({ mediaType: 'photo' });
    expect(photoFlights.isError).toBeUndefined();
    expect(photoFlights.structuredContent?.total).toBe(1);
    const flights = photoFlights.structuredContent?.flights as { clips: { mediaType?: string }[] }[];
    expect(flights[0].clips).toHaveLength(1);
    expect(flights[0].clips[0].mediaType).toBe('photo');

    const videosOnly = await listTool.handler({ mediaType: 'video' });
    expect(videosOnly.isError).toBeUndefined();
    expect(videosOnly.structuredContent?.total).toBe(1);
    expect((videosOnly.structuredContent?.clips as { mediaType?: string }[])[0].mediaType).toBe('video');

    const nearPhotos = await nearTool.handler({ lat: 46.6, lon: 14.3, radiusM: 500, mediaType: 'photo' });
    expect(nearPhotos.isError).toBeUndefined();
    expect(nearPhotos.structuredContent?.count).toBe(1);
    expect((nearPhotos.structuredContent?.hits as { clip: { mediaType?: string } }[])[0].clip.mediaType).toBe('photo');
  });
});
