import fs from 'node:fs';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_CONFIG } from '../src/config.js';
import { planView } from '../src/plan.js';
import { buildSceneData } from '../src/render-page.js';
import { serializeGpx } from 'drone-path-core/track-gpx';
import { buildTrack } from 'drone-path-core/track';
import {
  INITIAL_PREPARE_PROGRESS,
  frameChannelsOf,
  outputPathFor,
  planOutputs,
  prepareSession,
  processRecording,
  recordingPageOpts,
  runBatch,
} from '../src/pipeline.js';
import type { PipelineDeps, PrepareProgress, RecordingSummary } from '../src/pipeline.js';
import type { FfmpegToolPaths } from 'drone-path-core/ffmpeg-tools';
import { tilePaths } from '../src/tilecache.js';
import { stubDeps, testConfig } from '../../../test/fixtures/engine.js';
import {
  cleanupTmpDirs,
  loadedTelemetry,
  probeFixture,
  telemetryFixture,
  tmpDir,
} from '../../../test/fixtures/core.js';

describe('planOutputs', () => {
  const config = { ...DEFAULT_CONFIG, outDir: path.join('out', 'maps') };

  it('keeps unique output names untouched', () => {
    const videos = [path.join('a', 'clip1.mp4'), path.join('b', 'clip2.mp4')];
    const plans = planOutputs(videos, config);
    expect(plans.map((p) => p.out)).toEqual([
      path.join('out', 'maps', 'clip1_map.mp4'),
      path.join('out', 'maps', 'clip2_map.mp4'),
    ]);
    expect(plans[0]).toEqual({
      out: outputPathFor(videos[0], config),
      plain: outputPathFor(videos[0], config),
    });
  });

  it('disambiguates same-basename recordings in a shared out dir', () => {
    const videos = [
      path.join('a', 'clip.mp4'),
      path.join('b', 'clip.mp4'),
      path.join('c', 'clip.mp4'),
    ];
    const plans = planOutputs(videos, config);
    expect(plans.map((p) => p.out)).toEqual([
      path.join('out', 'maps', 'clip_map.mp4'),
      path.join('out', 'maps', 'clip_map-2.mp4'),
      path.join('out', 'maps', 'clip_map-3.mp4'),
    ]);
    expect(new Set(plans.map((p) => p.out)).size).toBe(3);
    expect(plans.map((p) => p.plain)).toEqual(videos.map((v) => outputPathFor(v, config)));
  });

  it('applies the platform case rule to names differing only in case', () => {
    const videos = [path.join('a', 'CLIP.mp4'), path.join('b', 'clip.mp4')];
    const plans = planOutputs(videos, config);
    if (process.platform === 'win32') {
      expect(plans[0].out).toBe(plans[0].plain);
      expect(plans[1].out).not.toBe(plans[1].plain);
    } else {
      expect(plans[0].out).toBe(plans[0].plain);
      expect(plans[1].out).toBe(plans[1].plain);
    }
  });

  it('is deterministic across runs with the same input list', () => {
    const videos = [path.join('a', 'clip.mp4'), path.join('b', 'clip.mp4')];
    expect(planOutputs(videos, config)).toEqual(planOutputs(videos, config));
  });
});

describe('frameChannelsOf', () => {
  it('collects positions and per-frame values into parallel arrays', () => {
    const arrays = frameChannelsOf(telemetryFixture());
    expect(arrays.lat).toEqual([46.6, 46.61, 46.62]);
    expect(arrays.lon).toEqual([14.2, 14.21, 14.22]);
    expect(arrays.alt).toEqual([3.3, 3.4, 3.5]);
    expect(arrays.speed).toEqual([1.2, 1.3, 1.4]);
    expect(arrays.headingDeg).toEqual([90, 91, 92]);
  });

  it('fails fast naming the frame when a position is missing', () => {
    const tel = telemetryFixture({
      frames: [
        { fix: { lat: 46.6, lon: 14.2 }, alt: 3.3, speed: 1.2, headingDeg: 90 },
        { fix: null, alt: 3.4, speed: 1.3, headingDeg: 91 },
      ],
    });
    expect(() => frameChannelsOf(tel)).toThrow('telemetry frame 1 has no GPS position');
  });
});

const VIDEO = path.join('clips', 'flight.mp4');

const PROBE = probeFixture();

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  cleanupTmpDirs();
});

describe('prepareSession', () => {
  it('uses the same five-Hz speed readout in the preview and export at 59.94 fps', async () => {
    const config = testConfig({ hud: { heading: true, speed: true, alt: true } });
    const fps = { num: 60_000, den: 1_001, value: 60_000 / 1_001, str: '60000/1001' };
    const telemetry = telemetryFixture();
    const frames = Array.from({ length: 1_010 }, (_, frame) => ({
      ...telemetry.frames[0],
      speed: frame < 12 ? 0 : frame / 10,
      alt: frame,
    }));
    const deps = stubDeps({
      probe: probeFixture({ fps, frames: frames.length }),
      telemetry: { ...telemetry, frames },
    });
    const prep = await prepareSession(VIDEO, config, () => {}, { deps });
    const opts = recordingPageOpts(prep, config);
    const preview = buildSceneData(opts, 'app://bundle/tiles');
    const pageData = buildSceneData(opts, '');

    expect(preview.speed.slice(0, 25)).toEqual([
      ...Array(12).fill(0), ...Array(12).fill(1.2), 2.4,
    ]);
    // At 16.8 s, the 84th interval begins at frame 1007 rather than 1008.
    expect(preview.speed.slice(1006, 1009)).toEqual([99.6, 100.7, 100.7]);
    expect(preview.alt.slice(11, 14)).toEqual([11, 12, 13]);
    expect(pageData.speed).toEqual(preview.speed);
  });

  it('carries the effective canvas through and lets the planner decimate once', async () => {
    const config = testConfig({ width: 766, height: 500 });
    const prep = await prepareSession(VIDEO, config, () => {}, { deps: stubDeps() });
    expect(prep.width).toBe(766);
    expect(prep.height).toBe(500);
    expect(prep.frames.lat).toHaveLength(3);
    const opts = recordingPageOpts(prep, config);
    expect(opts.decimated.frame[0]).toBe(0);
    expect(opts.decimated.frame[opts.decimated.frame.length - 1]).toBe(2);
    expect(prep.hud).toEqual({ heading: true, alt: false, speed: false });
  });

});

describe('prepareSession progress reports', () => {
  it('reports one step at the start of every stage', async () => {
    const events: PrepareProgress[] = [];
    await prepareSession(VIDEO, testConfig(), () => {}, {
      deps: stubDeps(),
      onProgress: (progress) => events.push(progress),
    });

    expect(events).toEqual([
      INITIAL_PREPARE_PROGRESS,
      { stage: 'telemetry', done: 1, total: 3 },
      { stage: 'plan', done: 2, total: 3 },
    ]);
  });

  it('stops reporting once a stage fails', async () => {
    const events: PrepareProgress[] = [];
    const deps = stubDeps({
      loadTelemetry: async () => {
        throw new Error('telemetry unreadable');
      },
    });
    await expect(
      prepareSession(VIDEO, testConfig(), () => {}, {
        deps,
        onProgress: (progress) => events.push(progress),
      }),
    ).rejects.toThrow('telemetry unreadable');
    expect(events.map((e) => e.stage)).toEqual(['probe', 'telemetry']);
  });
});

describe('processRecording tile pre-warm', () => {
  function warmRecorder() {
    const warmed: { z: number; x: number; y: number }[][] = [];
    const deps = stubDeps({
      prefetchTiles: async ({ tiles }) => {
        warmed.push(tiles);
        return { downloaded: tiles.length, failed: 0, total: tiles.length };
      },
    });
    return { deps, warmed };
  }

  it('warms the whole planned tile set before the render starts', async () => {
    const { deps, warmed } = warmRecorder();
    const config = testConfig();
    const out = path.join(tmpDir(), 'out.mp4');
    const summary = await processRecording(VIDEO, config, () => {}, out, { deps });

    expect(warmed).toHaveLength(1);
    const tel = telemetryFixture();
    expect(warmed[0]).toEqual(
      planView(tel.bbox, config.width, config.height, config, frameChannelsOf(tel)).tiles,
    );
    expect(summary.tilesDownloaded).toBe(warmed[0].length);
  });

  it('keeps waiting for the tiles before the first rendered frame', async () => {
    let release: () => void = () => {};
    const waiting = new Promise<void>((resolve) => {
      release = resolve;
    });
    const rendered: string[] = [];
    const deps = stubDeps({
      prefetchTiles: async ({ tiles }) => {
        rendered.push('prefetch:start');
        await waiting;
        rendered.push('prefetch:done');
        return { downloaded: tiles.length, failed: 0, total: tiles.length };
      },
      renderVideo: async () => {
        rendered.push('render');
        return { profile: { captureMs: 0, emitMs: 0 } };
      },
    });

    const pending = processRecording(VIDEO, testConfig(), () => {}, path.join(tmpDir(), 'out.mp4'), {
      deps,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(rendered).toEqual(['prefetch:start']);
    release();
    await pending;
    expect(rendered).toEqual(['prefetch:start', 'prefetch:done', 'render']);
  });

  it('counts cached and failed tiles toward the summary', async () => {
    const deps = stubDeps({
      prefetchTiles: async ({ tiles }) => {
        return { downloaded: 1, failed: tiles.length - 1, total: tiles.length };
      },
    });
    const summary = await processRecording(
      VIDEO,
      testConfig(),
      () => {},
      path.join(tmpDir(), 'out.mp4'),
      { deps },
    );
    expect(summary.tilesDownloaded).toBe(1);
  });

  it('fails the render when the tile pre-warm fails', async () => {
    const deps = stubDeps({
      prefetchTiles: async () => {
        throw new Error('tile download exploded');
      },
    });
    await expect(
      processRecording(VIDEO, testConfig(), () => {}, path.join(tmpDir(), 'out.mp4'), { deps }),
    ).rejects.toThrow('tile download exploded');
  });

  it('forwards the abort signal to prefetchTiles and cancels immediately', async () => {
    const controller = new AbortController();
    const deps = stubDeps({
      prefetchTiles: ({ signal }) =>
        new Promise((_resolve, reject) => {
          expect(signal).toBe(controller.signal);
          signal?.addEventListener('abort', () => reject(new Error('tile download canceled')), {
            once: true,
          });
        }),
      renderVideo: async () => {
        throw new Error('renderVideo must not run after pre-warm cancel');
      },
    });

    const pending = processRecording(
      VIDEO,
      testConfig(),
      () => {},
      path.join(tmpDir(), 'out.mp4'),
      { deps, signal: controller.signal },
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    controller.abort();

    await expect(pending).rejects.toThrow('render canceled');
  });
});

describe('processRecording deps overrides', () => {
  it('runs the real prefetch into the run cache when only other deps are overridden', async () => {
    vi.useFakeTimers();
    const stubs = stubDeps();
    const fetchStub = vi.fn(async () => new Response(new Uint8Array([1]), { status: 200 }));
    vi.stubGlobal('fetch', fetchStub);
    const config = testConfig();

    const pending = processRecording(VIDEO, config, () => {}, path.join(tmpDir(), 'out.mp4'), {
      deps: {
        probeVideo: stubs.probeVideo,
        loadTelemetry: stubs.loadTelemetry,
        renderVideo: stubs.renderVideo,
        verifyOutput: stubs.verifyOutput,
      },
    });
    await vi.advanceTimersByTimeAsync(60000);
    const summary = await pending;

    expect(fetchStub).toHaveBeenCalledTimes(summary.tilesDownloaded ?? 0);
    expect(summary.tilesDownloaded).toBeGreaterThan(0);
    const first = planView(telemetryFixture().bbox, config.width, config.height, config).tiles[0];
    expect(fs.existsSync(tilePaths(config.tileCache, config.style, first).file)).toBe(true);
  });

  it.for([undefined, null])(
    'ignores a %s prefetch override and runs the real warm',
    async (nullish) => {
      vi.useFakeTimers();
      const stubs = stubDeps();
      const fetchStub = vi.fn(async () => new Response(new Uint8Array([1]), { status: 200 }));
      vi.stubGlobal('fetch', fetchStub);

      const pending = processRecording(
        VIDEO,
        testConfig(),
        () => {},
        path.join(tmpDir(), 'out.mp4'),
        {
          deps: {
            probeVideo: stubs.probeVideo,
            loadTelemetry: stubs.loadTelemetry,
            renderVideo: stubs.renderVideo,
            verifyOutput: stubs.verifyOutput,
            prefetchTiles: nullish as unknown as PipelineDeps['prefetchTiles'],
          },
        },
      );
      await vi.advanceTimersByTimeAsync(60000);
      const summary = await pending;

      expect(summary.tilesDownloaded).toBeGreaterThan(0);
      expect(fetchStub).toHaveBeenCalledTimes(summary.tilesDownloaded ?? 0);
    },
  );
});

describe('processRecording failure handling', () => {
  it('propagates a probe failure and writes no output', async () => {
    const deps = stubDeps({
      probeVideo: async () => {
        throw new Error('ffprobe exploded');
      },
    });
    const out = path.join(tmpDir(), 'out.mp4');
    await expect(
      processRecording(VIDEO, testConfig(), () => {}, out, { deps }),
    ).rejects.toThrow('ffprobe exploded');
    expect(fs.existsSync(out)).toBe(false);
  });

  it('retries partial output removal on transient EBUSY and preserves the render error if removal fails', async () => {
    const out = path.join(tmpDir(), 'out.mp4');
    const rmSpy = vi.spyOn(fs, 'rmSync').mockImplementation(() => {
      const err = new Error('EBUSY: resource busy or locked') as NodeJS.ErrnoException;
      err.code = 'EBUSY';
      throw err;
    });
    const deps = stubDeps({
      renderVideo: async ({ outPath }) => {
        fs.writeFileSync(outPath, 'partial');
        throw new Error('render exploded');
      },
    });
    const logs: string[] = [];

    try {
      await expect(
        processRecording(VIDEO, testConfig(), (msg) => logs.push(msg), out, { deps }),
      ).rejects.toThrow('render exploded');
      expect(rmSpy).toHaveBeenCalledWith(out, { force: true, maxRetries: 5, retryDelay: 50 });
      expect(logs.some((l) => l.includes('could not remove partial output'))).toBe(true);
    } finally {
      rmSpy.mockRestore();
    }
  });
});

describe('runBatch failure handling', () => {
  it('continues after a failure and still processes the remaining recordings', async () => {
    const deps = stubDeps({
      probeVideo: async (_tools, videoPath) => {
        if (videoPath.endsWith('broken.mp4')) throw new Error('no telemetry in file');
        return PROBE;
      },
    });
    const emitted: RecordingSummary[] = [];
    const result = await runBatch(
      [path.join('clips', 'broken.mp4'), path.join('clips', 'good.mp4')],
      testConfig(),
      () => {},
      (summary) => emitted.push(summary),
      { deps },
    );

    expect(result).toEqual({ ok: 1, skipped: 0, failed: 1 });
    expect(emitted.map((s) => s.status)).toEqual(['error', 'ok']);
    expect(emitted[0]?.error).toBe('no telemetry in file');
    expect(emitted[1]?.video).toBe(path.join('clips', 'good.mp4'));
  });
});

describe('processRecording encoder settings', () => {
  it('passes the encoder choices through to the render', async () => {
    let encode: { codec: string; quality: string; preset: string } | null = null;
    const deps = stubDeps({
      renderVideo: async (opts) => {
        encode = { codec: opts.codec, quality: opts.quality, preset: opts.preset };
        return { profile: { captureMs: 0, emitMs: 0 } };
      },
    });
    const out = path.join(tmpDir(), 'encoded.mp4');
    await processRecording(
      VIDEO,
      testConfig({ codec: 'h265', quality: 'low', preset: 'veryfast' }),
      () => {},
      out,
      { deps },
    );
    expect(encode).toEqual({ codec: 'h265', quality: 'low', preset: 'veryfast' });
  });
});

describe('tool threading', () => {
  it('passes the resolved tools to every tool-using dep', async () => {
    const tools: FfmpegToolPaths = { ffmpeg: '/opt/ff/ffmpeg', ffprobe: '/opt/ff/ffprobe' };
    const seen: [string, FfmpegToolPaths][] = [];
    const deps = stubDeps({
      probeVideo: async (t) => {
        seen.push(['probeVideo', t]);
        return PROBE;
      },
      loadTelemetry: async (_video, spec) => {
        seen.push(['loadTelemetry', spec.tools]);
        return loadedTelemetry({ telemetry: telemetryFixture() });
      },
      renderVideo: async (opts) => {
        seen.push(['renderVideo', opts.tools]);
        return { profile: { captureMs: 0, emitMs: 0 } };
      },
      verifyOutput: async (t) => {
        seen.push(['verifyOutput', t]);
        return { frames: PROBE.frames, fps: PROBE.fps.str, ok: true };
      },
    });
    await processRecording(VIDEO, testConfig(), () => {}, path.join(tmpDir(), 'out.mp4'), {
      deps,
      tools,
    });
    expect(seen).toEqual([
      ['probeVideo', tools],
      ['loadTelemetry', tools],
      ['renderVideo', tools],
      ['verifyOutput', tools],
    ]);
  });

  it('passes the resolved tools to the skip check in runBatch', async () => {
    const tools: FfmpegToolPaths = { ffmpeg: '/opt/ff/ffmpeg', ffprobe: '/opt/ff/ffprobe' };
    const seen: FfmpegToolPaths[] = [];
    const deps = stubDeps({
      outputMatchesSource: async (t) => {
        seen.push(t);
        return true;
      },
    });
    const result = await runBatch([VIDEO], testConfig({ skipExisting: true }), () => {}, () => {}, {
      deps,
      tools,
    });
    expect(result.skipped).toBe(1);
    expect(seen).toEqual([tools]);
  });

  it('reports a failed skip check as an error for that recording without rendering it', async () => {
    let renders = 0;
    const emitted: RecordingSummary[] = [];
    const deps = stubDeps({
      outputMatchesSource: async () => {
        throw new Error('cannot probe source clip.mp4');
      },
      renderVideo: async () => {
        renders++;
        return { profile: { captureMs: 0, emitMs: 0 } };
      },
    });
    const result = await runBatch(
      [VIDEO],
      testConfig({ skipExisting: true }),
      () => {},
      (s) => emitted.push(s),
      { deps },
    );
    expect(result).toEqual({ ok: 0, skipped: 0, failed: 1 });
    expect(renders).toBe(0);
    expect(emitted.map((s) => [s.status, s.error])).toEqual([
      ['error', 'cannot probe source clip.mp4'],
    ]);
  });
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('runBatch skip-existing concurrency', () => {
  it('does not run skip checks when skipExisting is false or videos is empty', async () => {
    let checks = 0;
    const deps = stubDeps({
      outputMatchesSource: async () => {
        checks++;
        return true;
      },
    });
    const nonSkip = await runBatch(
      [path.join('clips', 'a.mp4'), path.join('clips', 'b.mp4')],
      testConfig({ skipExisting: false }),
      () => {},
      () => {},
      { deps },
    );
    const empty = await runBatch(
      [],
      testConfig({ skipExisting: true }),
      () => {},
      () => {},
      { deps },
    );
    expect(checks).toBe(0);
    expect(nonSkip).toEqual({ ok: 2, skipped: 0, failed: 0 });
    expect(empty).toEqual({ ok: 0, skipped: 0, failed: 0 });
  });

  it('bounds skip-check concurrency to 4 across more than 4 recordings', async () => {
    const videos = Array.from({ length: 10 }, (_, i) => path.join('clips', `clip${i}.mp4`));
    const gates = new Map<string, ReturnType<typeof deferred<boolean>>>();
    let inFlight = 0;
    let maxInFlight = 0;

    const deps = stubDeps({
      outputMatchesSource: async (_tools, src) => {
        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        const gate = deferred<boolean>();
        gates.set(src, gate);
        try {
          return await gate.promise;
        } finally {
          inFlight--;
        }
      },
    });

    const pending = runBatch(
      videos,
      testConfig({ skipExisting: true }),
      () => {},
      () => {},
      { deps },
    );

    // Wait for the initial pool of 4 workers to enter outputMatchesSource.
    await vi.waitFor(() => expect(gates.size).toBe(4));
    expect(inFlight).toBe(4);
    expect(maxInFlight).toBe(4);

    // Release checks one by one as new slots open until all 10 complete.
    for (let i = 0; i < videos.length; i++) {
      await vi.waitFor(() => expect(gates.has(videos[i])).toBe(true));
      gates.get(videos[i])!.resolve(true);
    }

    const result = await pending;
    expect(result).toEqual({ ok: 0, skipped: 10, failed: 0 });
    expect(maxInFlight).toBeGreaterThan(1);
    expect(maxInFlight).toBeLessThanOrEqual(4);
  });

  it('preserves deterministic log, collision warning, and emit order when later checks finish first', async () => {
    const videos = [
      path.join('a', 'clip.mp4'),
      path.join('b', 'clip.mp4'),
      path.join('c', 'render.mp4'),
      path.join('d', 'fail.mp4'),
      path.join('e', 'last.mp4'),
    ];
    const gates = new Map<string, ReturnType<typeof deferred<boolean>>>();
    const deps = stubDeps({
      outputMatchesSource: async (_tools, src) => {
        const gate = deferred<boolean>();
        gates.set(src, gate);
        return gate.promise;
      },
    });
    const logs: string[] = [];
    const emitted: RecordingSummary[] = [];

    const pending = runBatch(
      videos,
      testConfig({ skipExisting: true }),
      (msg) => logs.push(msg),
      (summary) => emitted.push(summary),
      { deps },
    );

    await vi.waitFor(() => expect(gates.size).toBe(4));
    // Resolve in reverse order among the first 4, then the 5th once a slot opens.
    gates.get(videos[3])!.reject(new Error('cannot probe source fail.mp4', { cause: { code: 1 } }));
    gates.get(videos[2])!.resolve(false);
    gates.get(videos[1])!.resolve(true);
    gates.get(videos[0])!.resolve(true);
    await vi.waitFor(() => expect(gates.has(videos[4])).toBe(true));
    gates.get(videos[4])!.resolve(true);

    const result = await pending;
    expect(result).toEqual({ ok: 1, skipped: 3, failed: 1 });
    expect(emitted.map((s) => [path.basename(s.video), path.basename(s.out), s.status])).toEqual([
      ['clip.mp4', 'clip_map.mp4', 'skipped'],
      ['clip.mp4', 'clip_map-2.mp4', 'skipped'],
      ['render.mp4', 'render_map.mp4', 'ok'],
      ['fail.mp4', 'fail_map.mp4', 'error'],
      ['last.mp4', 'last_map.mp4', 'skipped'],
    ]);
    expect(logs.filter((l) => l.startsWith('===') || l.startsWith('warning:') || /^(SKIP|OK|ERROR)\s/.test(l))).toEqual([
      '=== clip.mp4 ===',
      expect.stringMatching(/^SKIP\s.*clip_map\.mp4/),
      '=== clip.mp4 ===',
      'warning: output name collision for clip.mp4 - writing clip_map-2.mp4 instead',
      expect.stringMatching(/^SKIP\s.*clip_map-2\.mp4/),
      '=== render.mp4 ===',
      expect.stringMatching(/^OK\s.*render_map\.mp4/),
      '=== fail.mp4 ===',
      'ERROR  fail.mp4: cannot probe source fail.mp4',
      '=== last.mp4 ===',
      expect.stringMatching(/^SKIP\s.*last_map\.mp4/),
    ]);
  });

  it('handles mixed skip, render, and per-clip errors without stopping remaining checks', async () => {
    const videos = Array.from({ length: 6 }, (_, i) => path.join('clips', `v${i}.mp4`));
    const checked: string[] = [];
    const rendered: string[] = [];
    const deps = stubDeps({
      outputMatchesSource: async (_tools, src) => {
        checked.push(path.basename(src));
        if (src.endsWith('v1.mp4')) {
          throw new Error('cannot probe source v1.mp4', { cause: { code: 1 } });
        }
        return src.endsWith('v0.mp4') || src.endsWith('v3.mp4') || src.endsWith('v5.mp4');
      },
      renderVideo: async (opts) => {
        rendered.push(path.basename(opts.outPath));
        return { profile: { captureMs: 0, emitMs: 0 } };
      },
    });
    const emitted: RecordingSummary[] = [];

    const result = await runBatch(
      videos,
      testConfig({ skipExisting: true }),
      () => {},
      (summary) => emitted.push(summary),
      { deps },
    );

    expect(checked).toHaveLength(6);
    expect(rendered).toEqual(['v2_map.mp4', 'v4_map.mp4']);
    expect(result).toEqual({ ok: 2, skipped: 3, failed: 1 });
    expect(emitted.map((s) => s.status)).toEqual([
      'skipped',
      'error',
      'ok',
      'skipped',
      'ok',
      'skipped',
    ]);
  });

  it.for([
    ['ENOENT', Object.assign(new Error('spawn ffprobe ENOENT'), { code: 'ENOENT' })],
    ['EACCES', Object.assign(new Error('spawn ffprobe EACCES'), { code: 'EACCES' })],
    ['non-numeric exit code', Object.assign(new Error('ffprobe killed'), { code: null })],
  ] as const)(
    'stops scheduling new skip checks on fatal %s error without rendering',
    async ([_label, cause]) => {
      const videos = Array.from({ length: 8 }, (_, i) => path.join('clips', `v${i}.mp4`));
      const gates = new Map<string, ReturnType<typeof deferred<boolean>>>();
      let checks = 0;
      let renders = 0;

      const deps = stubDeps({
        outputMatchesSource: async (_tools, src) => {
          checks++;
          const gate = deferred<boolean>();
          gates.set(src, gate);
          return gate.promise;
        },
        renderVideo: async () => {
          renders++;
          return { profile: { captureMs: 0, emitMs: 0 } };
        },
      });
      const emitted: RecordingSummary[] = [];

      const pending = runBatch(
        videos,
        testConfig({ skipExisting: true }),
        () => {},
        (summary) => emitted.push(summary),
        { deps },
      );

      await vi.waitFor(() => expect(gates.size).toBe(4));
      gates.get(videos[0])!.reject(new Error('cannot probe source v0.mp4', { cause }));
      // Let remaining in-flight checks settle cleanly after fatal error.
      gates.get(videos[1])!.reject(new Error('cannot probe source v1.mp4', { cause }));
      gates.get(videos[2])!.resolve(false);
      gates.get(videos[3])!.reject(new Error('cannot probe source v3.mp4', { cause }));

      const result = await pending;
      expect(checks).toBe(4);
      expect(renders).toBe(0);
      expect(result).toEqual({ ok: 0, skipped: 0, failed: 8 });
      expect(emitted.every((s) => s.status === 'error')).toBe(true);
    },
  );

  it('rejects immediately without starting checks when signal is already aborted', async () => {
    let checks = 0;
    const deps = stubDeps({
      outputMatchesSource: async () => {
        checks++;
        return true;
      },
    });
    await expect(
      runBatch(
        [VIDEO],
        testConfig({ skipExisting: true }),
        () => {},
        () => {},
        { deps, signal: AbortSignal.abort() },
      ),
    ).rejects.toThrow('render canceled');
    expect(checks).toBe(0);
  });

  it('stops scheduling new skip checks and cancels when aborted mid-check', async () => {
    const videos = Array.from({ length: 8 }, (_, i) => path.join('clips', `v${i}.mp4`));
    const controller = new AbortController();
    let checks = 0;
    let renders = 0;

    const deps = stubDeps({
      outputMatchesSource: async () => {
        checks++;
        return new Promise<boolean>(() => {});
      },
      renderVideo: async () => {
        renders++;
        return { profile: { captureMs: 0, emitMs: 0 } };
      },
    });

    const pending = runBatch(
      videos,
      testConfig({ skipExisting: true }),
      () => {},
      () => {},
      { deps, signal: controller.signal },
    );

    await vi.waitFor(() => expect(checks).toBe(4));
    controller.abort();

    await expect(pending).rejects.toThrow('render canceled');
    expect(checks).toBe(4);
    expect(renders).toBe(0);
  });
});

describe('processRecording full-recording render', () => {
  function renderDeps() {
    const calls: { render?: { frames: number }; verify?: number } = {};
    const deps = stubDeps({
      probe: probeFixture({ frames: 40 }),
      renderVideo: async (opts) => {
        calls.render = { frames: opts.frames };
        return { profile: { captureMs: 0, emitMs: 0 } };
      },
      verifyOutput: async (_tools, _outPath, expected) => {
        calls.verify = expected;
        return { frames: expected, fps: '30', ok: true };
      },
    });
    return { deps, calls };
  }

  it('renders the full recording and verifies its frame count', async () => {
    const { deps, calls } = renderDeps();
    const out = path.join(tmpDir(), 'full.mp4');
    const summary = await processRecording(VIDEO, testConfig(), () => {}, out, { deps });
    expect(calls.render).toEqual({ frames: 40 });
    expect(calls.verify).toBe(40);
    expect(summary.frames).toBe(40);
    expect(summary).not.toHaveProperty('frameRange');
  });

  it('refuses to start when the signal is already aborted', async () => {
    const { deps, calls } = renderDeps();
    const controller = new AbortController();
    controller.abort();
    await expect(
      processRecording(VIDEO, testConfig(), () => {}, path.join(tmpDir(), 'x.mp4'), {
        deps,
        signal: controller.signal,
      }),
    ).rejects.toThrow('render canceled');
    expect(calls.render).toBeUndefined();
  });
});

describe('recording summary mapping', () => {
  it('maps the telemetry summary fields explicitly into the flat --json shape', async () => {
    const summary = await processRecording(VIDEO, testConfig(), () => {}, undefined, {
      deps: stubDeps(),
    });

    expect(summary).toMatchObject({
      source: 'srt',
      method: 'srt-cues',
      headingMode: 'cog',
      fixes: 3,
      noLock: 2,
      trackDistanceM: 42,
      introFrames: 0,
      outroFrames: 0,
    });

    const jsonKeys = Object.keys(
      JSON.parse(JSON.stringify(summary)) as Record<string, unknown>,
    ).sort();
    expect(jsonKeys).toEqual(
      [
        'bbox',
        'elapsedSec',
        'fixes',
        'fps',
        'frames',
        'headingMode',
        'height',
        'hud',
        'introFrames',
        'method',
        'noLock',
        'out',
        'outroFrames',
        'source',
        'status',
        'style',
        'tilesDownloaded',
        'trackDistanceM',
        'verified',
        'video',
        'view',
        'width',
        'zoom',
        'zoomFixed',
        'zoomOut',
      ].sort(),
    );
  });
});

describe('--track-out export', () => {
  function exportDeps() {
    return stubDeps({
      loaded: loadedTelemetry({
        telemetry: telemetryFixture(),
        frameValues: [
          { lat: 46.6, lng: 14.2, altRel: 3.3 },
          { altRel: 3.4 },
          { lat: 46.62, lng: 14.22, altRel: 3.5 },
        ],
        trackValues: [
          { lat: 46.6, lng: 14.2, altRel: 3.3, tSec: 0 },
          { altRel: 3.4, tSec: 1 / 30 },
          { lat: 46.62, lng: 14.22, altRel: 3.5, tSec: 2 / 30 },
        ],
        protoFile: 'dvtm_NEO2.proto v02.00.07',
        gimbalDevice: { id: 0, type: 1, subType: 3, name: 'gimbal', frequency: 200 },
      }),
    });
  }

  it('writes one document per recording to the given file', async () => {
    const dir = tmpDir();
    const file = path.join(dir, 'telemetry.json');
    await processRecording(
      VIDEO,
      testConfig({ trackOut: file }),
      () => {},
      path.join(dir, 'out.mp4'),
      { deps: exportDeps() },
    );

    const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    expect(doc).toEqual({
      schemaVersion: 1,
      protoFile: 'dvtm_NEO2.proto v02.00.07',
      source: 'srt',
      headingMode: 'cog',
      frameCount: 3,
      gimbalDevice: { id: 0, type: 1, subType: 3, name: 'gimbal', frequency: 200 },
      frames: [
        {
          frame: 0,
          lat: 46.6,
          lng: 14.2,
          altRel: 3.3,
          headingDeg: 90,
          headingSource: 'cog',
        },
        { frame: 1, altRel: 3.4, headingDeg: 91, headingSource: 'cog' },
        {
          frame: 2,
          lat: 46.62,
          lng: 14.22,
          altRel: 3.5,
          headingDeg: 92,
          headingSource: 'cog',
        },
      ],
    });
  });

  it('writes byte-identical documents on rerun', async () => {
    const dir = tmpDir();
    const file = path.join(dir, 'telemetry.json');
    const config = testConfig({ trackOut: file });
    await processRecording(VIDEO, config, () => {}, path.join(dir, 'out.mp4'), {
      deps: exportDeps(),
    });
    const first = fs.readFileSync(file);
    await processRecording(VIDEO, config, () => {}, path.join(dir, 'out.mp4'), {
      deps: exportDeps(),
    });
    expect(fs.readFileSync(file)).toEqual(first);
  });

  it('writes all frames of the recording to the telemetry document', async () => {
    const dir = tmpDir();
    const file = path.join(dir, 'telemetry.json');
    await processRecording(
      VIDEO,
      testConfig({ trackOut: file }),
      () => {},
      path.join(dir, 'out.mp4'),
      { deps: exportDeps() },
    );

    const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      frameCount: number;
      frames: unknown[];
    };
    expect(doc.frameCount).toBe(3);
    expect(doc.frames).toHaveLength(3);
  });

  it('writes a GPX track whose segments break at telemetry gaps', async () => {
    const dir = tmpDir();
    const file = path.join(dir, 'track.gpx');
    await processRecording(
      VIDEO,
      testConfig({ trackOut: file }),
      () => {},
      path.join(dir, 'out.mp4'),
      { deps: exportDeps() },
    );

    const gpx = fs.readFileSync(file, 'utf8');
    expect(gpx).toBe(
      serializeGpx(buildTrack([
        { lat: 46.6, lng: 14.2, altRel: 3.3 },
        { altRel: 3.4 },
        { lat: 46.62, lng: 14.22, altRel: 3.5 },
      ])),
    );
    expect(gpx.match(/<trkseg>/g)).toHaveLength(2);
  });

  it('writes no document for a recording the run skips', async () => {
    const dir = tmpDir();
    const file = path.join(dir, 'telemetry.json');
    const deps = stubDeps({ outputMatchesSource: async () => true });
    const result = await runBatch(
      [VIDEO],
      testConfig({ trackOut: file, skipExisting: true }),
      () => {},
      () => {},
      { deps },
    );
    expect(result.skipped).toBe(1);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('rejects a multi-recording run instead of overwriting the document', async () => {
    const dir = tmpDir();
    const file = path.join(dir, 'telemetry.json');
    await expect(
      runBatch(
        [VIDEO, path.join('clips', 'other.mp4')],
        testConfig({ trackOut: file }),
        () => {},
        () => {},
        { deps: stubDeps() },
      ),
    ).rejects.toThrow('--track-out writes one file per run');
    expect(fs.existsSync(file)).toBe(false);
  });

  it('rejects a multi-recording run for every track format', async () => {
    const dir = tmpDir();
    await expect(
      runBatch(
        [VIDEO, path.join('clips', 'other.mp4')],
        testConfig({ trackOut: path.join(dir, 'track.kmz') }),
        () => {},
        () => {},
        { deps: stubDeps() },
      ),
    ).rejects.toThrow('--track-out writes one file per run');
  });
});
