import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import type { RecordingSummary } from 'drone-path-engine/pipeline';
import { cleanupTmpDirs, tmpDir } from '../../../test/fixtures/core.js';
import type { RenderQueueStateDto } from '../shared/ipc.js';
import { createRenderQueue } from '../src/renderqueue.js';
import type { RenderQueueIo } from '../src/renderqueue.js';

afterEach(cleanupTmpDirs);

const fsIo: RenderQueueIo = {
  exists: (p) => fs.existsSync(p),
  remove: (p) => fs.rmSync(p, { force: true }),
  rename: (from, to) => fs.renameSync(from, to),
  mkdir: (d) => fs.mkdirSync(d, { recursive: true }),
};

function makeSummary(video: string, out: string, frames = 120): RecordingSummary {
  return {
    video,
    out,
    status: 'ok',
    frames,
    fps: '30',
    width: 1080,
    height: 1080,
    elapsedSec: 1,
  };
}

function waitForSettled(
  getState: () => RenderQueueStateDto,
  updates: RenderQueueStateDto[],
): Promise<RenderQueueStateDto> {
  return new Promise((resolve) => {
    const check = () => {
      const current = getState();
      if (!current.running && updates.length > 0) {
        resolve(current);
        return;
      }
      setTimeout(check, 5);
    };
    check();
  });
}

describe('createRenderQueue', () => {
  it('renders a clip with a .gpx sidecar track atomically', async () => {
    const dir = tmpDir();
    const clip = path.join(dir, 'DJI_0001.MP4');
    fs.writeFileSync(clip, 'source');
    const outDir = path.join(dir, 'exports');

    const updates: RenderQueueStateDto[] = [];
    const doneCalls: { outPath: string; sidecarPath: string | null }[] = [];

    const queue = createRenderQueue({
      io: fsIo,
      onUpdate: (s) => updates.push(s),
      onItemDone: (outPath, sidecarPath) => doneCalls.push({ outPath, sidecarPath }),
      run: async (videoPath, req, _log, workingVideo, _signal, onCapture) => {
        onCapture?.({ done: 60, total: 120 });
        fs.writeFileSync(workingVideo, 'rendered-mp4');
        if (req.config.trackOut) {
          fs.writeFileSync(req.config.trackOut, '<gpx/>');
        }
        return makeSummary(videoPath, workingVideo, 120);
      },
    });

    const plan = queue.plan({
      clipPaths: [clip],
      outDir,
      sidecarTrackFormat: 'gpx',
      config: DEFAULT_CONFIG,
    });
    expect(plan.existingPaths).toEqual([]);
    expect(plan.items[0].sidecarPath).toBe(path.join(outDir, 'DJI_0001.gpx'));

    queue.start({
      clipPaths: [clip],
      outDir,
      sidecarTrackFormat: 'gpx',
      config: DEFAULT_CONFIG,
    });

    const final = await waitForSettled(() => queue.state(), updates);
    expect(final.items).toHaveLength(1);
    expect(final.items[0].status).toBe('done');
    expect(final.items[0].fraction).toBe(1);
    expect(fs.readFileSync(final.items[0].outPath, 'utf8')).toBe('rendered-mp4');
    expect(fs.readFileSync(final.items[0].sidecarPath!, 'utf8')).toBe('<gpx/>');
    expect(doneCalls).toHaveLength(1);
    expect(fs.readdirSync(outDir).some((f) => f.includes('.partial'))).toBe(false);
  });

  it('cancels a flight batch cleanly and removes partial outputs', async () => {
    const dir = tmpDir();
    const clip1 = path.join(dir, 'DJI_0001.MP4');
    const clip2 = path.join(dir, 'DJI_0002.MP4');
    fs.writeFileSync(clip1, 's1');
    fs.writeFileSync(clip2, 's2');
    const outDir = path.join(dir, 'out');

    const updates: RenderQueueStateDto[] = [];
    let releaseFirst!: () => void;
    const firstStarted = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });

    const queue = createRenderQueue({
      io: fsIo,
      onUpdate: (s) => updates.push(s),
      run: async (_videoPath, req, _log, workingVideo, signal) => {
        fs.writeFileSync(workingVideo, 'partial-video');
        if (req.config.trackOut) fs.writeFileSync(req.config.trackOut, 'partial-gpx');
        releaseFirst();
        await new Promise<void>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        });
        return makeSummary(_videoPath, workingVideo);
      },
    });

    queue.start({
      clipPaths: [clip1, clip2],
      outDir,
      sidecarTrackFormat: 'gpx',
      config: DEFAULT_CONFIG,
    });

    await firstStarted;
    queue.cancel();

    const final = await waitForSettled(() => queue.state(), updates);
    expect(final.items.map((item) => item.status)).toEqual(['canceled', 'canceled']);
    expect(fs.readdirSync(outDir)).toEqual([]);
  });

  it('recovers from a failed item via retryItem', async () => {
    const dir = tmpDir();
    const clip = path.join(dir, 'DJI_0003.MP4');
    fs.writeFileSync(clip, 's3');
    const outDir = path.join(dir, 'out');

    const updates: RenderQueueStateDto[] = [];
    let attempt = 0;

    const queue = createRenderQueue({
      io: fsIo,
      onUpdate: (s) => updates.push(s),
      run: async (videoPath, _req, _log, workingVideo) => {
        attempt += 1;
        if (attempt === 1) {
          fs.writeFileSync(workingVideo, 'broken');
          throw new Error('encoder failed');
        }
        fs.writeFileSync(workingVideo, 'good-mp4');
        return makeSummary(videoPath, workingVideo);
      },
    });

    queue.start({
      clipPaths: [clip],
      outDir,
      sidecarTrackFormat: 'none',
      config: DEFAULT_CONFIG,
    });

    const failed = await waitForSettled(() => queue.state(), updates);
    expect(failed.items[0].status).toBe('error');
    expect(failed.items[0].error).toBeDefined();
    expect(fs.readdirSync(outDir)).toEqual([]);

    queue.retryItem(failed.items[0].id);
    const recovered = await waitForSettled(() => queue.state(), updates);
    expect(recovered.items[0].status).toBe('done');
    expect(fs.readFileSync(recovered.items[0].outPath, 'utf8')).toBe('good-mp4');

    const onClear = vi.fn();
    queue.clearCompleted();
    expect(queue.state().items).toEqual([]);
    expect(onClear).not.toHaveBeenCalled();
  });
});
