import type { ExportRequest, RenderConfig } from 'drone-path-engine/config';
import { classifyError, fromIpcFailure } from '../../shared/errors.js';
import type { AppErrorCode, StructuredError } from '../../shared/errors.js';
import type { ExportAck, ExportOutputPayload, PickOutputResult } from './backend.js';
import type { ExportEvent, ExportForm } from './exportstate.js';

export interface ExportFlowDeps {
  pickExportOutput(): Promise<PickOutputResult>;
  confirmReplace?: (filePath: string) => Promise<boolean>;
  startExport(request: ExportRequest): Promise<ExportAck>;
  cancelExport(): Promise<ExportAck>;
  revealExportOutput(payload: ExportOutputPayload): Promise<ExportAck>;
  openExportOutput(payload: ExportOutputPayload): Promise<ExportAck>;
}

/** What the form holds when the flow runs; the request derives from it. */
export interface ExportFlowInput {
  settings: RenderConfig;
  form: ExportForm;
}

type EmitExportEvent = (event: ExportEvent) => void;

function buildRequest(input: ExportFlowInput, outPath: string): ExportRequest {
  return {
    outPath,
    config: { ...input.settings, width: input.form.width, height: input.form.height },
  };
}

async function runBridgeAction<T extends ExportAck | PickOutputResult>(
  call: () => Promise<T>,
  onFailure: (error: StructuredError) => ExportEvent,
  emit: EmitExportEvent,
  fallbackCode?: AppErrorCode,
): Promise<T | null> {
  try {
    const ack = await call();
    if (!ack.ok && !ack.canceled) {
      emit(onFailure(fromIpcFailure(ack, fallbackCode ?? 'UNKNOWN')));
    }
    return ack;
  } catch (e) {
    emit(onFailure(classifyError(e, 'BACKEND_ERROR')));
    return null;
  }
}

async function pickDestination(
  deps: ExportFlowDeps,
  emit: EmitExportEvent,
  isMounted: () => boolean,
): Promise<string | null> {
  const picked = await runBridgeAction(
    () => deps.pickExportOutput(),
    (error) => ({ type: 'failed', error }),
    emit,
  );
  if (!picked?.ok || !picked.path) return null;
  if (picked.exists && deps.confirmReplace) {
    const confirmed = await deps.confirmReplace(picked.path);
    if (!confirmed || !isMounted()) return null;
  }
  return picked.path;
}

async function startJob(
  deps: ExportFlowDeps,
  request: ExportRequest,
  emit: EmitExportEvent,
): Promise<void> {
  emit({ type: 'start', request });
  await runBridgeAction(
    () => deps.startExport(request),
    (error) => ({ type: 'startFailed', error }),
    emit,
    'EXPORT_COULD_NOT_START',
  );
}

export async function chooseAndExport(
  deps: ExportFlowDeps,
  input: ExportFlowInput,
  emit: EmitExportEvent,
  isMounted: () => boolean = () => true,
): Promise<void> {
  const safeEmit: EmitExportEvent = (event) => {
    if (isMounted()) emit(event);
  };
  const outPath = await pickDestination(deps, safeEmit, isMounted);
  if (outPath === null || !isMounted()) return;
  await startJob(deps, buildRequest(input, outPath), safeEmit);
}

export function cancelExport(deps: ExportFlowDeps, emit: EmitExportEvent): void {
  emit({ type: 'cancelRequested' });
  void runBridgeAction(
    () => deps.cancelExport(),
    (error) => ({ type: 'cancelFailed', error }),
    emit,
    'EXPORT_COULD_NOT_BE_CANCELED',
  );
}

export function runDoneAction(
  deps: ExportFlowDeps,
  call: (deps: ExportFlowDeps) => Promise<ExportAck>,
  emit: EmitExportEvent,
): void {
  emit({ type: 'clearError' });
  void runBridgeAction(
    () => call(deps),
    (error) => ({ type: 'failed', error }),
    emit,
    'ACTION_FAILED',
  );
}
