'use client';

import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';

import { classifyError, fromIpcFailure } from '../../shared/errors.js';
import type { StructuredError } from '../../shared/errors.js';
import { appBridge, tryAppBridge } from '../lib/backend.js';
import type { DialogEvent, DialogId } from '../lib/dialogstate.js';
import { isPlayerDialog } from '../lib/dialogstate.js';
import type { UpdateEvent, UpdateState } from '../lib/updatestate.js';
import { INITIAL_UPDATE, updateReducer } from '../lib/updatestate.js';
import type { Dialogs } from './useDialogs.js';
import { useDialogs } from './useDialogs.js';
import { useLatestRef } from './useLatestRef.js';
import type { TrackSaveController } from './useTrackSave.js';
import { useTrackSave } from './useTrackSave.js';

export interface AppModals {
  dialogs: Dialogs;
  trackSave: TrackSaveController;
  update: UpdateState;
  stopExportPrompt: boolean;
  openTrackSave: () => void;
  restartUpdate: () => void;
  answerStopExport: (stop: boolean) => void;
  resetForRecording: () => void;
}

export function useAppModals(): AppModals {
  const [stopExportPrompt, setStopExportPrompt] = useState(false);
  const [update, dispatchUpdate] = useReducer(updateReducer, INITIAL_UPDATE);
  // Mirrors the reducer synchronously so same-tick notifications see the
  // transition before React commits it.
  const updateRef = useRef<UpdateState>(INITIAL_UPDATE);
  const rawDispatchRef = useRef<(event: DialogEvent) => void>(() => {});
  const activeRef = useRef<DialogId>('closed');

  const onTrackSaveOpen = useCallback(() => {
    rawDispatchRef.current({ type: 'openTrackSave' });
  }, []);

  const trackSave = useTrackSave({ onOpen: onTrackSaveOpen });
  const trackSaveSave = trackSave.save;
  const trackSaveReset = trackSave.reset;

  const isBusy = (active: DialogId): boolean =>
    (active === 'track-save' && trackSave.busy) ||
    (active === 'update' && update.phase === 'restarting');

  const rawDialogs = useDialogs(isBusy);
  const rawDispatchDialog = rawDialogs.dispatchDialog;

  const isBusyRef = useLatestRef(isBusy);
  useLayoutEffect(() => {
    rawDispatchRef.current = rawDispatchDialog;
    activeRef.current = rawDialogs.active;
  });

  const transitionUpdate = useCallback((event: UpdateEvent): boolean => {
    const next = updateReducer(updateRef.current, event);
    if (next === updateRef.current) return false;
    updateRef.current = next;
    dispatchUpdate(event);
    return true;
  }, []);

  const notifyUpdateReady = useCallback((): void => {
    transitionUpdate({ type: 'ready' });
  }, [transitionUpdate]);

  const handleRestartFailed = useCallback(
    (failure: StructuredError): void => {
      transitionUpdate({ type: 'restartFailed', failure });
    },
    [transitionUpdate],
  );

  useEffect(() => {
    const bridge = tryAppBridge();
    if (!bridge) return;
    const offReady = bridge.onUpdateReady?.(notifyUpdateReady);
    const offFailed = bridge.onUpdateRestartFailed?.(handleRestartFailed);
    const offConfirmStop = bridge.onConfirmStopExport?.(() => setStopExportPrompt(true));
    void bridge
      .getUpdateState?.()
      .then((state) => {
        if (state.ready) notifyUpdateReady();
      })
      .catch(() => {});
    return () => {
      offReady?.();
      offFailed?.();
      offConfirmStop?.();
    };
  }, [notifyUpdateReady, handleRestartFailed]);

  useEffect(() => {
    if (!stopExportPrompt) return;
    void tryAppBridge()?.ackStopExport?.()?.catch(() => {});
  }, [stopExportPrompt]);

  const answerStopExport = useCallback((stop: boolean): void => {
    setStopExportPrompt(false);
    void tryAppBridge()?.respondStopExport?.(stop)?.catch(() => {});
  }, []);

  const dispatchDialog = useCallback(
    (event: DialogEvent): void => {
      const active = activeRef.current;
      const busy = isBusyRef.current(active);
      if (event.type === 'close') {
        if (busy) return;
        if (active === 'update') transitionUpdate({ type: 'dismiss' });
        if (active === 'track-save') trackSaveReset();
        rawDispatchDialog(event);
        return;
      }
      if (event.type === 'resetPlayerDialogs') {
        if (!isPlayerDialog(active)) return;
        rawDispatchDialog(event);
        return;
      }
      if (event.type === 'openUpdate') {
        if (active === 'closed' && transitionUpdate({ type: 'prompt' })) rawDispatchDialog(event);
        return;
      }
      if (busy || active === 'update') return;
      if (active === 'track-save' && event.type !== 'openTrackSave') trackSaveReset();
      rawDispatchDialog(event);
    },
    [rawDispatchDialog, trackSaveReset, transitionUpdate, isBusyRef],
  );

  const openTrackSave = useCallback((): void => {
    const active = activeRef.current;
    if (isBusyRef.current(active) || active === 'update') return;
    trackSaveSave();
  }, [trackSaveSave, isBusyRef]);

  const restartUpdate = useCallback((): void => {
    if (!transitionUpdate({ type: 'restart' })) return;
    try {
      void appBridge()
        .restartToUpdate()
        .then((ack) => {
          if (!ack.ok) handleRestartFailed(fromIpcFailure(ack, 'UPDATE_RESTART_FAILED'));
        })
        .catch((e) => handleRestartFailed(classifyError(e, 'BACKEND_ERROR')));
    } catch (e) {
      handleRestartFailed(classifyError(e, 'UNKNOWN'));
    }
  }, [transitionUpdate, handleRestartFailed]);

  const resetForRecording = useCallback((): void => {
    trackSaveReset();
    dispatchDialog({ type: 'resetPlayerDialogs' });
  }, [trackSaveReset, dispatchDialog]);

  const dialogs = useMemo<Dialogs>(
    () => ({
      active: rawDialogs.active,
      modalOpen: rawDialogs.modalOpen,
      dismissible: rawDialogs.dismissible,
      dispatchDialog,
    }),
    [rawDialogs.active, rawDialogs.modalOpen, rawDialogs.dismissible, dispatchDialog],
  );

  return {
    dialogs,
    trackSave,
    update,
    stopExportPrompt,
    openTrackSave,
    restartUpdate,
    answerStopExport,
    resetForRecording,
  };
}
