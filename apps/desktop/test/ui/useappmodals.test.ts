// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { StructuredError } from '../../shared/errors.js';
import type { ExportAck, PickOutputResult } from '../../ui/lib/backend.js';
import { useAppModals } from '../../ui/hooks/useAppModals.js';
import { installBridge } from './harness.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete window.dronepath;
});

function installModalsBridge() {
  const listeners: {
    updateReady?: () => void;
    restartFailed?: (failure: StructuredError) => void;
    confirmStopExport?: () => void;
  } = {};
  const bridge = installBridge({
    pickExportOutput: vi.fn(async (): Promise<PickOutputResult> => ({ ok: true, path: '/exports/a.mp4' })),
    startExport: vi.fn(async (): Promise<ExportAck> => ({ ok: true })),
    cancelExport: vi.fn(async (): Promise<ExportAck> => ({ ok: true })),
    pickTrackOutput: vi.fn(async (): Promise<PickOutputResult> => ({ ok: true, path: '/exports/a.json' })),
    saveTrack: vi.fn(async (): Promise<ExportAck> => ({ ok: true })),
    onConfirmStopExport: vi.fn((cb: () => void) => {
      listeners.confirmStopExport = cb;
      return () => {
        listeners.confirmStopExport = undefined;
      };
    }),
    ackStopExport: vi.fn(async (): Promise<void> => {}),
    respondStopExport: vi.fn(async (): Promise<void> => {}),
    onUpdateReady: vi.fn((cb: () => void) => {
      listeners.updateReady = cb;
      return () => {
        listeners.updateReady = undefined;
      };
    }),
    onUpdateRestartFailed: vi.fn((cb: (failure: StructuredError) => void) => {
      listeners.restartFailed = cb;
      return () => {
        listeners.restartFailed = undefined;
      };
    }),
    getUpdateState: vi.fn(async () => ({ ready: false })),
    restartToUpdate: vi.fn(async (): Promise<ExportAck> => ({ ok: true })),
  });
  return {
    bridge,
    emitUpdateReady: () => {
      act(() => {
        listeners.updateReady?.();
      });
    },
    emitRestartFailed: (failure: StructuredError) => {
      act(() => {
        listeners.restartFailed?.(failure);
      });
    },
    emitConfirmStopExport: () => {
      act(() => {
        listeners.confirmStopExport?.();
      });
    },
  };
}

describe('useAppModals', () => {
  it('records readiness while Help is open and opens the update dialog only on request', () => {
    const { emitUpdateReady } = installModalsBridge();
    const { result } = renderHook(() => useAppModals());

    act(() => {
      result.current.dialogs.dispatchDialog({ type: 'openHelp' });
    });
    emitUpdateReady();
    expect(result.current.dialogs.active).toBe('help');
    expect(result.current.update.phase).toBe('ready');

    act(() => {
      result.current.dialogs.dispatchDialog({ type: 'openUpdate' });
    });
    expect(result.current.dialogs.active).toBe('help');
    expect(result.current.update.phase).toBe('ready');

    act(() => {
      result.current.dialogs.dispatchDialog({ type: 'close' });
    });
    expect(result.current.dialogs.active).toBe('closed');

    act(() => {
      result.current.dialogs.dispatchDialog({ type: 'openUpdate' });
    });
    expect(result.current.dialogs.active).toBe('update');
    expect(result.current.update.phase).toBe('prompted');

    act(() => {
      result.current.dialogs.dispatchDialog({ type: 'close' });
    });
    expect(result.current.dialogs.active).toBe('closed');
    expect(result.current.dialogs.modalOpen).toBe(false);
    expect(result.current.update.phase).toBe('ready');
  });

  it('derives update busy state directly from update.phase without runStarted/runFinished', async () => {
    const { bridge, emitUpdateReady, emitRestartFailed } = installModalsBridge();
    bridge.restartToUpdate.mockReturnValueOnce(new Promise<ExportAck>(() => {}));
    const { result } = renderHook(() => useAppModals());

    emitUpdateReady();
    act(() => {
      result.current.dialogs.dispatchDialog({ type: 'openUpdate' });
    });
    expect(result.current.dialogs.active).toBe('update');
    expect(result.current.dialogs.dismissible).toBe(true);

    act(() => {
      result.current.restartUpdate();
    });
    expect(result.current.update.phase).toBe('restarting');
    expect(result.current.dialogs.dismissible).toBe(false);

    act(() => {
      result.current.dialogs.dispatchDialog({ type: 'close' });
    });
    expect(result.current.dialogs.active).toBe('update');

    emitRestartFailed({ code: 'UPDATE_RESTART_FAILED', detail: 'restart boom' });
    expect(result.current.update.phase).toBe('prompted');
    expect(result.current.update.failure).toEqual({
      code: 'UPDATE_RESTART_FAILED',
      detail: 'restart boom',
    });
    expect(result.current.dialogs.dismissible).toBe(true);
  });

  it('guards same-tick duplicate update notifications through the reducer', () => {
    const { bridge, emitRestartFailed } = installModalsBridge();
    const { result } = renderHook(() => useAppModals());
    const notify = bridge.onUpdateReady.mock.calls[0][0];

    act(() => {
      notify();
      notify();
    });
    expect(result.current.dialogs.active).toBe('closed');
    expect(result.current.update.phase).toBe('ready');

    emitRestartFailed({ code: 'UPDATE_RESTART_FAILED', detail: 'stale' });
    expect(result.current.update).toEqual({ phase: 'ready', failure: null });

    act(() => {
      result.current.dialogs.dispatchDialog({ type: 'openUpdate' });
    });
    act(() => {
      result.current.dialogs.dispatchDialog({ type: 'close' });
    });
    act(() => {
      notify();
    });
    expect(result.current.dialogs.active).toBe('closed');
    expect(result.current.update.phase).toBe('ready');
  });

  it('resets player-owned export and track-save state on recording switch (#392)', async () => {
    let resolveSave: (ack: ExportAck) => void = () => {};
    const { bridge } = installModalsBridge();
    bridge.saveTrack.mockImplementationOnce(
      () =>
        new Promise<ExportAck>((resolve) => {
          resolveSave = resolve;
        }),
    );
    const { result } = renderHook(() => useAppModals());

    act(() => {
      result.current.openTrackSave();
    });
    await waitFor(() => expect(result.current.dialogs.active).toBe('track-save'));
    expect(result.current.dialogs.dismissible).toBe(false);

    act(() => {
      result.current.resetForRecording();
    });
    expect(result.current.dialogs.active).toBe('closed');
    expect(result.current.dialogs.modalOpen).toBe(false);
    expect(result.current.trackSave.phase).toBeNull();

    await act(async () => {
      resolveSave({ ok: true });
    });
    expect(result.current.dialogs.modalOpen).toBe(false);
  });

  it('keeps update readiness passive when resetting player dialogs and preserves non-player dialogs', async () => {
    const { emitUpdateReady } = installModalsBridge();
    const { result } = renderHook(() => useAppModals());

    act(() => {
      result.current.openTrackSave();
    });
    await waitFor(() => expect(result.current.dialogs.active).toBe('track-save'));
    emitUpdateReady();
    expect(result.current.update.phase).toBe('ready');

    act(() => {
      result.current.resetForRecording();
    });
    expect(result.current.dialogs.active).toBe('closed');
    expect(result.current.update.phase).toBe('ready');
    expect(result.current.trackSave.phase).toBeNull();

    // Opening player modals is blocked while the update prompt is active.
    act(() => {
      result.current.dialogs.dispatchDialog({ type: 'openUpdate' });
    });
    act(() => {
      result.current.openTrackSave();
    });
    expect(result.current.dialogs.active).toBe('update');

    act(() => {
      result.current.dialogs.dispatchDialog({ type: 'close' });
    });
    act(() => {
      result.current.dialogs.dispatchDialog({ type: 'openSettings' });
    });
    act(() => {
      result.current.resetForRecording();
    });
    expect(result.current.dialogs.active).toBe('settings');
  });

  it('blocks dialog switches while track-save is busy and allows switching once settled', async () => {
    let resolveSave: (ack: ExportAck) => void = () => {};
    const { bridge } = installModalsBridge();
    bridge.saveTrack.mockImplementationOnce(
      () =>
        new Promise<ExportAck>((resolve) => {
          resolveSave = resolve;
        }),
    );
    const { result } = renderHook(() => useAppModals());

    act(() => {
      result.current.openTrackSave();
    });
    await waitFor(() => expect(result.current.dialogs.active).toBe('track-save'));

    // Cannot switch to settings while track-save is still saving.
    act(() => {
      result.current.dialogs.dispatchDialog({ type: 'openSettings' });
    });
    expect(result.current.dialogs.active).toBe('track-save');

    await act(async () => {
      resolveSave({ ok: true });
    });
    expect(result.current.dialogs.dismissible).toBe(true);
    act(() => {
      result.current.dialogs.dispatchDialog({ type: 'openSettings' });
    });
    expect(result.current.dialogs.active).toBe('settings');
    expect(result.current.trackSave.phase).toBeNull();
  });

  it('tracks the in-app stop-export confirmation prompt and answers through IPC', () => {
    const { bridge, emitConfirmStopExport } = installModalsBridge();
    const { result } = renderHook(() => useAppModals());

    expect(result.current.stopExportPrompt).toBe(false);
    emitConfirmStopExport();
    expect(result.current.stopExportPrompt).toBe(true);
    expect(bridge.ackStopExport).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.answerStopExport(false);
    });
    expect(result.current.stopExportPrompt).toBe(false);
    expect(bridge.respondStopExport).toHaveBeenLastCalledWith(false);

    emitConfirmStopExport();
    act(() => {
      result.current.answerStopExport(true);
    });
    expect(result.current.stopExportPrompt).toBe(false);
    expect(bridge.respondStopExport).toHaveBeenLastCalledWith(true);
  });
});
