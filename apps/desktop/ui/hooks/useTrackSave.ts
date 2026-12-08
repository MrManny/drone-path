'use client';

import { useCallback, useReducer, useRef } from 'react';

import { classifyError, fromIpcFailure } from '../../shared/errors.js';
import { appBridge } from '../lib/backend.js';
import type { TrackSavePhase } from '../lib/tracksave.js';
import { trackSaveFlow, trackSaveReducer } from '../lib/tracksave.js';
import { useMountedRef } from './useMountedRef.js';
import { useReplaceConfirm } from './useReplaceConfirm.js';

export interface TrackSaveController {
  phase: TrackSavePhase | null;
  busy: boolean;
  replacePromptPath: string | null;
  save: () => void;
  reveal: () => void;
  answerReplace: (confirmed: boolean) => void;
  reset: () => void;
}

export function useTrackSave(options: { onOpen: () => void }): TrackSaveController {
  const { onOpen } = options;
  const [phase, dispatch] = useReducer(trackSaveReducer, null);
  const mountedRef = useMountedRef();
  const sessionRef = useRef(0);
  const savingRef = useRef(false);
  const revealingRef = useRef(false);
  const { promptPath: replacePromptPath, confirmReplace, answerReplace } = useReplaceConfirm();

  const reset = useCallback((): void => {
    sessionRef.current += 1;
    savingRef.current = false;
    revealingRef.current = false;
    answerReplace(false);
    dispatch({ type: 'reset' });
  }, [answerReplace]);

  const save = useCallback((): void => {
    if (savingRef.current) return;
    savingRef.current = true;
    const session = sessionRef.current;
    const isActive = (): boolean => mountedRef.current && sessionRef.current === session;
    void (async () => {
      try {
        const event = await trackSaveFlow(
          {
            pickTrackOutput: () => appBridge().pickTrackOutput(),
            confirmReplace,
            saveTrack: (request) => appBridge().saveTrack(request),
          },
          () => {
            if (!isActive()) return;
            dispatch({ type: 'started' });
            onOpen();
          },
          isActive,
        );
        if (!isActive() || event.type === 'canceled') return;
        dispatch({ type: 'result', event });
        onOpen();
      } finally {
        if (sessionRef.current === session) savingRef.current = false;
      }
    })();
  }, [onOpen, mountedRef, confirmReplace]);

  const reveal = useCallback((): void => {
    if (phase?.kind !== 'done' || revealingRef.current) return;
    revealingRef.current = true;
    const session = sessionRef.current;
    // Every attempt clears the previous failure first, so a successful
    // retry cannot leave a stale error behind.
    dispatch({ type: 'clearError' });
    const done = phase;
    void (async () => {
      try {
        const ack = await appBridge().revealExportOutput({ out: done.path });
        if (!mountedRef.current || sessionRef.current !== session) return;
        if (!ack.ok) {
          dispatch({ type: 'revealFailed', error: fromIpcFailure(ack, 'REVEAL_FAILED') });
        }
      } catch (e) {
        if (!mountedRef.current || sessionRef.current !== session) return;
        dispatch({ type: 'revealFailed', error: classifyError(e, 'BACKEND_ERROR') });
      } finally {
        if (sessionRef.current === session) revealingRef.current = false;
      }
    })();
  }, [phase, mountedRef]);

  return {
    phase,
    busy: phase?.kind === 'saving',
    replacePromptPath,
    save,
    reveal,
    answerReplace,
    reset,
  };
}
