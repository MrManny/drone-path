'use client';

import { useCallback, useEffect, useReducer, useRef } from 'react';

import type { ArchiveClipDto } from '../../shared/ipc.js';
import type { RenderConfig } from 'drone-path-engine/config';
import { normalizeDimensions } from 'drone-path-engine/config';
import type { ExportAck } from '../lib/backend.js';
import { appBridge, tryAppBridge } from '../lib/backend.js';
import type { ExportFlowDeps } from '../lib/exportflow.js';
import { cancelExport, chooseAndExport, runDoneAction } from '../lib/exportflow.js';
import type { ExportEvent, ExportState } from '../lib/exportstate.js';
import { exportReducer, initialExportState } from '../lib/exportstate.js';
import { useMountedRef } from './useMountedRef.js';
import { useReplaceConfirm } from './useReplaceConfirm.js';

interface ExportSlot {
  state: ExportState | null;
  clip: ArchiveClipDto | null;
}

type Action =
  | { type: 'open'; width: number; height: number; clip: ArchiveClipDto | null }
  | { type: 'close' }
  | { type: 'event'; event: ExportEvent };

function reduceExport(slot: ExportSlot, action: Action): ExportSlot {
  switch (action.type) {
    case 'open':
      return {
        state: initialExportState(action.width, action.height),
        clip: action.clip,
      };
    case 'close':
      return { state: null, clip: null };
    case 'event':
      return slot.state ? { ...slot, state: exportReducer(slot.state, action.event) } : slot;
  }
}

function flowDeps(clipPath?: string | null): ExportFlowDeps {
  return {
    pickExportOutput: () =>
      clipPath ? appBridge().pickExportOutput(clipPath) : appBridge().pickExportOutput(),
    startExport: (request) =>
      clipPath ? appBridge().startExport(request, clipPath) : appBridge().startExport(request),
    cancelExport: () => appBridge().cancelExport(),
    revealExportOutput: (payload) => appBridge().revealExportOutput(payload),
    openExportOutput: (payload) => appBridge().openExportOutput(payload),
  };
}

export interface ExportController {
  state: ExportState | null;
  targetClip: ArchiveClipDto | null;
  busy: boolean;
  replacePromptPath: string | null;
  open: (settings: RenderConfig, clip?: ArchiveClipDto | null) => void;
  close: () => void;
  reset: () => void;
  dispatch: (event: ExportEvent) => void;
  start: (settings: RenderConfig) => void;
  cancel: () => void;
  answerReplace: (confirmed: boolean) => void;
  runDone: (call: (deps: ExportFlowDeps) => Promise<ExportAck>) => void;
}

export function useExport(
  initial: ExportState | null = null,
  initialClip: ArchiveClipDto | null = null,
  onSettled?: () => void,
): ExportController {
  const [{ state, clip }, dispatchRaw] = useReducer(reduceExport, {
    state: initial,
    clip: initialClip,
  });
  const mountedRef = useMountedRef();
  const sizesRef = useRef<{ width: number; height: number } | null>(null);
  const generationRef = useRef(0);
  const pickingRef = useRef(false);
  const { promptPath: replacePromptPath, confirmReplace, answerReplace } = useReplaceConfirm();

  useEffect(() => {
    const bridge = tryAppBridge();
    if (!bridge) return;
    const offCapture = bridge.onExportCapture?.((progress) =>
      dispatchRaw({ type: 'event', event: { type: 'capture', progress } }),
    );
    const offDone = bridge.onExportDone?.((outcome) => {
      dispatchRaw({ type: 'event', event: { type: 'finish', outcome } });
      onSettled?.();
    });
    return () => {
      offCapture?.();
      offDone?.();
    };
  }, [onSettled]);

  const open = useCallback(
    (settings: RenderConfig, nextClip: ArchiveClipDto | null = null): void => {
      const width = sizesRef.current?.width ?? settings.width;
      const height = sizesRef.current?.height ?? settings.height;
      generationRef.current += 1;
      pickingRef.current = false;
      dispatchRaw({
        type: 'open',
        width,
        height,
        clip: nextClip,
      });
    },
    [],
  );

  const close = useCallback((): void => {
    generationRef.current += 1;
    pickingRef.current = false;
    answerReplace(false);
    dispatchRaw({ type: 'close' });
  }, [answerReplace]);

  const reset = useCallback((): void => {
    sizesRef.current = null;
    generationRef.current += 1;
    pickingRef.current = false;
    answerReplace(false);
    dispatchRaw({ type: 'close' });
  }, [answerReplace]);

  const dispatch = useCallback(
    (event: ExportEvent): void => {
      if (state?.phase === 'form' && (event.type === 'setWidth' || event.type === 'setHeight')) {
        sizesRef.current = normalizeDimensions(
          event.type === 'setWidth' ? event.width : state.form.width,
          event.type === 'setHeight' ? event.height : state.form.height,
        );
      }
      dispatchRaw({ type: 'event', event });
    },
    [state],
  );

  const start = useCallback(
    (settings: RenderConfig): void => {
      if (!state || state.phase !== 'form' || pickingRef.current) return;
      pickingRef.current = true;
      const gen = generationRef.current;
      const isActive = (): boolean => mountedRef.current && generationRef.current === gen;
      void chooseAndExport(
        { ...flowDeps(clip?.path ?? null), confirmReplace },
        { settings, form: state.form },
        (event) => dispatchRaw({ type: 'event', event }),
        isActive,
      ).finally(() => {
        if (generationRef.current === gen) pickingRef.current = false;
      });
    },
    [state, clip, mountedRef, confirmReplace],
  );

  const cancel = useCallback((): void => {
    cancelExport(flowDeps(), (event) => dispatchRaw({ type: 'event', event }));
  }, []);

  const runDone = useCallback((call: (deps: ExportFlowDeps) => Promise<ExportAck>): void => {
    runDoneAction(flowDeps(), call, (event) => dispatchRaw({ type: 'event', event }));
  }, []);

  return {
    state,
    targetClip: clip,
    busy: state?.phase === 'running',
    replacePromptPath,
    open,
    close,
    reset,
    dispatch,
    start,
    cancel,
    answerReplace,
    runDone,
  };
}
