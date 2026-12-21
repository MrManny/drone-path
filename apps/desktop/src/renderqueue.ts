import path from 'node:path';

import { errorMessage } from 'drone-path-core/errors';
import type { RenderConfig } from 'drone-path-engine/config';
import { samePath, uniquePath } from 'drone-path-engine/paths';
import { outputPathFor, processRecording } from 'drone-path-engine/pipeline';
import type { LogFn } from 'drone-path-engine/logging';
import type { PipelineDeps, RecordingSummary } from 'drone-path-engine/pipeline';
import type { CaptureProgress } from 'drone-path-engine/render';
import { videoBaseName } from 'drone-path-engine/recordings';

import { classifyError, codedDesktopError } from '#shared/errors.js';
import type {
  BatchRenderPlan,
  BatchRenderPlanItem,
  RenderQueueItemDto,
  RenderQueueStateDto,
  SidecarTrackFormat,
} from '#shared/ipc.js';
import type { ExportIo, RunExportJobFn } from './exportjob.js';

export interface RenderQueueIo extends ExportIo {
  mkdir(dirPath: string): void;
}

export interface RenderQueueOptions {
  io: RenderQueueIo;
  log?: LogFn;
  onUpdate: (state: RenderQueueStateDto) => void;
  onItemDone?: (outPath: string, sidecarPath: string | null) => void;
  run?: RunExportJobFn;
  deps?: Partial<PipelineDeps>;
}

export interface RenderQueueBatchInput {
  clipPaths: readonly string[];
  outDir: string | null;
  sidecarTrackFormat: SidecarTrackFormat;
  config: RenderConfig;
}

export interface RenderQueue {
  plan(input: RenderQueueBatchInput): BatchRenderPlan;
  start(input: RenderQueueBatchInput): void;
  cancel(): void;
  retryItem(itemId: string): void;
  clearCompleted(): void;
  state(): RenderQueueStateDto;
  running(): boolean;
}

interface InternalQueueItem {
  dto: RenderQueueItemDto;
  config: RenderConfig;
  sidecarTrackFormat: SidecarTrackFormat;
}

const runViaPipeline =
  (deps: Partial<PipelineDeps> | undefined): RunExportJobFn =>
  (videoPath, request, log, workingPath, signal, onCapture) =>
    processRecording(videoPath, request.config, log, workingPath, {
      signal,
      onCapture,
      deps,
    });

function workingVideoPathFor(outPath: string, exists: ExportIo['exists']): string {
  const dir = path.dirname(outPath);
  const stem = `${path.basename(outPath, path.extname(outPath))}.partial`;
  return uniquePath(dir, stem, '.mp4', exists);
}

function workingSidecarPathFor(sidecarPath: string, exists: ExportIo['exists']): string {
  const dir = path.dirname(sidecarPath);
  const ext = path.extname(sidecarPath);
  const stem = `${path.basename(sidecarPath, ext)}.partial`;
  return uniquePath(dir, stem, ext, exists);
}

function removeQuietly(filePath: string | null, remove: ExportIo['remove']): void {
  if (!filePath) return;
  try {
    remove(filePath);
  } catch {
    // best-effort cleanup
  }
}

function resolveItemOutputs(
  clipPath: string,
  outDir: string | null,
  sidecarTrackFormat: SidecarTrackFormat,
  config: RenderConfig,
): BatchRenderPlanItem {
  const resolvedClip = path.resolve(clipPath);
  const effectiveOutDir = outDir ? path.resolve(outDir) : path.dirname(resolvedClip);
  const outPath = outputPathFor(resolvedClip, { ...config, outDir: effectiveOutDir });
  if (samePath(outPath, resolvedClip)) {
    throw codedDesktopError(
      'OUTPUT_OVERWRITES_SOURCE',
      'the output must not overwrite the source recording',
    );
  }
  const sidecarPath =
    sidecarTrackFormat === 'none'
      ? null
      : path.join(effectiveOutDir, `${videoBaseName(resolvedClip)}.${sidecarTrackFormat}`);
  return {
    clipPath: resolvedClip,
    fileName: path.basename(resolvedClip),
    outPath,
    sidecarPath,
  };
}

export function createRenderQueue(options: RenderQueueOptions): RenderQueue {
  const { io } = options;
  const log = options.log ?? ((): void => {});
  const run = options.run ?? runViaPipeline(options.deps);

  let items: InternalQueueItem[] = [];
  let activeController: AbortController | null = null;
  let runningFlag = false;
  let cancelingFlag = false;
  let lastOutDir: string | null = null;
  let nextId = 0;

  function snapshot(): RenderQueueStateDto {
    return {
      running: runningFlag,
      canceling: cancelingFlag,
      outDir: lastOutDir,
      items: items.map((entry) => ({ ...entry.dto })),
    };
  }

  function emit(): void {
    options.onUpdate(snapshot());
  }

  function plan(input: RenderQueueBatchInput): BatchRenderPlan {
    if (input.clipPaths.length === 0) {
      throw codedDesktopError('INVALID_REQUEST', 'at least one clip is required to render');
    }
    const planned = input.clipPaths.map((clipPath) =>
      resolveItemOutputs(clipPath, input.outDir, input.sidecarTrackFormat, input.config),
    );
    const existingPaths: string[] = [];
    for (const item of planned) {
      if (io.exists(item.outPath)) existingPaths.push(item.outPath);
      if (item.sidecarPath && io.exists(item.sidecarPath)) existingPaths.push(item.sidecarPath);
    }
    const outDir = path.dirname(planned[0].outPath);
    return { outDir, items: planned, existingPaths };
  }

  async function processOne(entry: InternalQueueItem, controller: AbortController): Promise<void> {
    const { dto, config } = entry;
    dto.status = 'rendering';
    dto.fraction = 0;
    dto.doneFrames = 0;
    dto.totalFrames = undefined;
    dto.error = undefined;
    emit();

    let workingVideo: string | null = null;
    let workingSidecar: string | null = null;
    let summary: RecordingSummary;
    try {
      io.mkdir(path.dirname(dto.outPath));
      workingVideo = workingVideoPathFor(dto.outPath, io.exists);
      workingSidecar = dto.sidecarPath
        ? workingSidecarPathFor(dto.sidecarPath, io.exists)
        : null;

      const itemConfig: RenderConfig = {
        ...config,
        trackOut: workingSidecar,
      };

      const onCapture = (progress: CaptureProgress): void => {
        if (controller.signal.aborted) return;
        const fraction =
          progress.total > 0 ? Math.max(0, Math.min(1, progress.done / progress.total)) : 0;
        dto.fraction = fraction;
        dto.doneFrames = progress.done;
        dto.totalFrames = progress.total;
        emit();
      };

      summary = await run(
        dto.clipPath,
        { outPath: dto.outPath, config: itemConfig },
        log,
        workingVideo,
        controller.signal,
        onCapture,
      );
    } catch (e) {
      removeQuietly(workingVideo, io.remove);
      removeQuietly(workingSidecar, io.remove);
      if (controller.signal.aborted || cancelingFlag) {
        dto.status = 'canceled';
      } else {
        dto.status = 'error';
        dto.error = classifyError(e);
      }
      emit();
      return;
    }

    if (controller.signal.aborted || cancelingFlag) {
      removeQuietly(workingVideo, io.remove);
      removeQuietly(workingSidecar, io.remove);
      dto.status = 'canceled';
      emit();
      return;
    }

    try {
      if (workingSidecar && dto.sidecarPath && io.exists(workingSidecar)) {
        io.rename(workingSidecar, dto.sidecarPath);
      }
      io.rename(workingVideo, dto.outPath);
    } catch (e) {
      removeQuietly(workingSidecar, io.remove);
      dto.status = 'error';
      const hasRecovery = io.exists(workingVideo);
      dto.error = classifyError(
        codedDesktopError(
          'COULD_NOT_REPLACE_OUTPUT',
          hasRecovery
            ? `could not replace ${dto.outPath}: ${errorMessage(e)} (the finished render is at ${workingVideo})`
            : `could not replace ${dto.outPath}: ${errorMessage(e)}`,
          hasRecovery ? { path: workingVideo } : undefined,
          e,
        ),
      );
      emit();
      return;
    }

    dto.status = 'done';
    dto.fraction = 1;
    dto.doneFrames = summary.frames;
    dto.totalFrames = summary.frames;
    log(`rendered: ${dto.outPath}`);
    options.onItemDone?.(dto.outPath, dto.sidecarPath);
    emit();
  }

  async function drain(): Promise<void> {
    if (runningFlag) return;
    runningFlag = true;
    cancelingFlag = false;
    emit();

    try {
      for (const entry of items) {
        if (entry.dto.status !== 'queued') continue;
        if (cancelingFlag) {
          entry.dto.status = 'canceled';
          emit();
          continue;
        }
        const controller = new AbortController();
        activeController = controller;
        await processOne(entry, controller);
        activeController = null;
        if (cancelingFlag) {
          for (const rest of items) {
            if (rest.dto.status === 'queued') rest.dto.status = 'canceled';
          }
          emit();
          break;
        }
      }
    } finally {
      activeController = null;
      runningFlag = false;
      cancelingFlag = false;
      emit();
    }
  }

  return {
    plan,
    start(input: RenderQueueBatchInput): void {
      if (runningFlag) {
        throw codedDesktopError('EXPORT_ALREADY_RUNNING', 'a render is already running');
      }
      const planned = plan(input);
      lastOutDir = planned.outDir;
      items = planned.items.map((item) => {
        nextId += 1;
        return {
          dto: {
            id: `render-${nextId}`,
            clipPath: item.clipPath,
            fileName: item.fileName,
            outPath: item.outPath,
            sidecarPath: item.sidecarPath,
            status: 'queued',
            fraction: 0,
          },
          config: input.config,
          sidecarTrackFormat: input.sidecarTrackFormat,
        };
      });
      void drain().catch((e: unknown) => {
        log(`render queue failed: ${errorMessage(e)}`);
      });
    },
    cancel(): void {
      if (!runningFlag) return;
      cancelingFlag = true;
      for (const entry of items) {
        if (entry.dto.status === 'queued') entry.dto.status = 'canceled';
      }
      activeController?.abort();
      emit();
    },
    retryItem(itemId: string): void {
      const target = items.find((entry) => entry.dto.id === itemId);
      if (!target) {
        throw codedDesktopError('INVALID_REQUEST', `unknown render queue item: ${itemId}`);
      }
      if (target.dto.status !== 'error' && target.dto.status !== 'canceled') return;
      target.dto.status = 'queued';
      target.dto.fraction = 0;
      target.dto.doneFrames = undefined;
      target.dto.totalFrames = undefined;
      target.dto.error = undefined;
      emit();
      if (!runningFlag) {
        void drain().catch((e: unknown) => {
          log(`render queue retry failed: ${errorMessage(e)}`);
        });
      }
    },
    clearCompleted(): void {
      if (runningFlag) return;
      items = [];
      emit();
    },
    state: snapshot,
    running: () => runningFlag,
  };
}
