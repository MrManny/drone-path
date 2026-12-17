// @vitest-environment jsdom
import { useState } from 'react';

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ArchiveClipDto, ExportOutcome, UiSession } from '../../shared/ipc.js';
import { DEFAULT_CONFIG } from 'drone-path-engine/config';
import type { EncodeSettings, ExportRequest, RenderConfig } from 'drone-path-engine/config';
import type { CaptureProgress } from 'drone-path-engine/render';
import type { ExportOutputPayload } from '../../ui/lib/backend.js';
import { initialExportState } from '../../ui/lib/exportstate.js';
import { useExport } from '../../ui/hooks/useExport.js';
import { ExportModal } from '../../ui/components/ExportModal.js';

vi.mock('../../ui/components/ExportPreview.js', () => ({
  ExportPreview: ({
    config,
    size,
    frame,
    note,
    summary,
    previewSession,
  }: {
    config: RenderConfig;
    size: { width: number; height: number };
    frame: number;
    note?: boolean;
    summary?: boolean;
    previewSession?: UiSession | null;
  }) => (
    <div
      data-testid="export-preview"
      data-preview-file={previewSession?.fileName ?? ''}
      data-codec={config.codec}
      data-size={`${size.width}x${size.height}`}
      data-frame={frame}
      data-note={note ? '1' : '0'}
      data-summary={summary === false ? '0' : '1'}
    />
  ),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  delete (window as { dronepath?: unknown }).dronepath;
});

const SESSION = {
  video: { src: 'app://bundle/media/video', fps: 30, frames: 300, width: 1280, height: 720 },
  durationSec: 10,
} as unknown as UiSession;

const SETTINGS: RenderConfig = { ...DEFAULT_CONFIG, width: 768, height: 768 };

const SUMMARY = {
  video: '/v.mp4',
  out: '/exports/a.mp4',
  status: 'ok' as const,
  elapsedSec: 4,
  frames: 120,
  fps: '30000/1001',
  width: 1280,
  height: 720,
};

type Phase = 'form' | 'running' | 'done';
type Outcome = 'error' | 'canceled';
type Scenario = Phase | Outcome;

const FOOTERS: Record<Phase, string[]> = {
  form: ['Cancel', 'Start export'],
  running: ['Cancel export'],
  done: ['Open map video', 'Reveal in folder'],
};

// A settled run returns to the form, so its actions — retry among them —
// stay one click away (#282).
const OUTCOME_FOOTERS: Record<Outcome, string[]> = {
  error: ['Cancel', 'Start export'],
  canceled: ['Cancel', 'Start export'],
};

function installBridge(overrides: Partial<Record<string, unknown>> = {}) {
  const listeners: {
    capture?: (progress: CaptureProgress) => void;
    done?: (outcome: ExportOutcome) => void;
  } = {};
  const bridge = {
    pickExportOutput: vi.fn(async () => ({ ok: true, path: '/exports/a.mp4' })),
    startExport: vi.fn(async (_request: ExportRequest) => ({ ok: true })),
    cancelExport: vi.fn(async () => ({ ok: true })),
    revealExportOutput: vi.fn(async (_payload: ExportOutputPayload) => ({ ok: true })),
    openExportOutput: vi.fn(async (_payload: ExportOutputPayload) => ({ ok: true })),
    onExportCapture: vi.fn((cb: (progress: CaptureProgress) => void) => {
      listeners.capture = cb;
      return () => {};
    }),
    onExportDone: vi.fn((cb: (outcome: ExportOutcome) => void) => {
      listeners.done = cb;
      return () => {};
    }),
    ...overrides,
  };
  (window as { dronepath?: unknown }).dronepath = bridge;
  return {
    bridge,
    emitCapture: (progress: CaptureProgress) => {
      act(() => {
        listeners.capture?.(progress);
      });
    },
    emitDone: (outcome: ExportOutcome) => {
      act(() => {
        listeners.done?.(outcome);
      });
    },
  };
}

function Harness({
  onEncoderChange,
  settings = SETTINGS,
  initialSizes,
  onCloseCalled,
}: {
  onEncoderChange?: (patch: Partial<EncodeSettings>) => void;
  settings?: RenderConfig;
  initialSizes?: { width: number; height: number } | null;
  onCloseCalled?: () => void;
}) {
  const [open, setOpen] = useState(true);
  const exportFlow = useExport(
    initialExportState(
      initialSizes?.width ?? settings.width,
      initialSizes?.height ?? settings.height,
    ),
  );
  if (!open || !exportFlow.state) return null;
  const dismissible = !exportFlow.busy;
  return (
    <ExportModal
      session={SESSION}
      settings={settings}
      state={exportFlow.state}
      dismissible={dismissible}
      onDispatch={exportFlow.dispatch}
      onStart={() => exportFlow.start(settings)}
      onCancel={exportFlow.cancel}
      onRunDone={exportFlow.runDone}
      onEncoderChange={onEncoderChange ?? (() => {})}
      onClose={() => {
        onCloseCalled?.();
        if (!dismissible) return;
        exportFlow.close();
        setOpen(false);
      }}
    />
  );
}

function renderModal(
  onEncoderChange?: (patch: Partial<EncodeSettings>) => void,
  settings?: RenderConfig,
  onCloseCalled?: () => void,
) {
  return render(
    <Harness
      onEncoderChange={onEncoderChange}
      settings={settings}
      onCloseCalled={onCloseCalled}
    />,
  );
}

async function reachPhase(phase: Scenario, emitDone: (outcome: ExportOutcome) => void) {
  renderModal();
  if (phase === 'form') return;
  fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
  await screen.findByRole('button', { name: 'Cancel export' });
  if (phase === 'running') return;
  if (phase === 'done') emitDone({ status: 'ok', summary: SUMMARY });
  if (phase === 'error') {
    emitDone({
      status: 'error',
      code: 'FS_EXISTS',
      params: { name: 'blocked-folder' },
      detail: "EEXIST: file already exists, mkdir '/exports/blocked-folder'",
    });
  }
  if (phase === 'canceled') emitDone({ status: 'canceled' });
}

function dialogFooter(): HTMLElement | null {
  return screen.getByRole('dialog', { name: 'Export map video' }).querySelector('.dialog-actions');
}

function headerClose(): HTMLButtonElement {
  const header = screen.getByRole('dialog', { name: 'Export map video' }).querySelector('.settings-header') as HTMLElement;
  return within(header).getByRole<HTMLButtonElement>('button', { name: 'Close' });
}

describe('ExportModal form memory', () => {
  it('offers no Export range fieldset', () => {
    render(<Harness />);
    expect(screen.queryByRole('group', { name: 'Export range' })).toBeNull();
  });

  it('seeds the sizes from the session', () => {
    render(<Harness initialSizes={{ width: 1024, height: 576 }} />);
    expect(screen.getByLabelText<HTMLInputElement>('Width').value).toBe('1024');
    expect(screen.getByLabelText<HTMLInputElement>('Height').value).toBe('576');
  });

  it('commits every size edit in its effective form', () => {
    render(<Harness />);
    const width = screen.getByLabelText<HTMLInputElement>('Width');
    fireEvent.change(width, { target: { value: '769' } });
    fireEvent.blur(width);
    expect(width.value).toBe('768');
  });
});

describe('ExportModal encoder choices', () => {
  it('starts the form from the persisted encoder settings', () => {
    renderModal(
      undefined,
      { ...SETTINGS, codec: 'h265', quality: 'low', preset: 'veryfast' },
    );
    expect(screen.getByLabelText<HTMLSelectElement>('Codec').value).toBe('h265');
    expect(screen.getByLabelText<HTMLSelectElement>('Quality').value).toBe('low');
    expect(screen.getByLabelText<HTMLSelectElement>('Encoding preset').value).toBe('veryfast');
  });

  it('reports encoder edits for the page to persist', () => {
    const onEncoderChange = vi.fn();
    renderModal(onEncoderChange);
    fireEvent.change(screen.getByLabelText('Codec'), { target: { value: 'h265' } });
    expect(onEncoderChange).toHaveBeenCalledWith({ codec: 'h265' });
  });

  it('clears a form error on an encoder edit', async () => {
    installBridge({
      startExport: vi.fn(async () => ({
        ok: false,
        code: 'EXPORT_ALREADY_RUNNING',
        detail: 'an export is already running',
      })),
    });
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await screen.findByRole('alert');
    fireEvent.change(screen.getByLabelText('Quality'), { target: { value: 'low' } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('carries the encoder settings into the export request', async () => {
    const { bridge } = installBridge();
    renderModal(
      undefined,
      { ...SETTINGS, codec: 'h265', quality: 'low', preset: 'veryfast' },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await waitFor(() => expect(bridge.startExport).toHaveBeenCalledTimes(1));
    expect(bridge.startExport.mock.calls[0][0].config).toMatchObject({
      codec: 'h265',
      quality: 'low',
      preset: 'veryfast',
    });
  });
});

describe('ExportModal save-first flow', () => {
  it('opens the save dialog on Start export and starts nothing when it is cancelled', async () => {
    const { bridge } = installBridge({
      pickExportOutput: vi.fn(async () => ({ ok: false, canceled: true })),
    });
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await waitFor(() => expect(bridge.pickExportOutput).toHaveBeenCalledTimes(1));
    expect(bridge.startExport).not.toHaveBeenCalled();
  });

  it('starts the export with the chosen path once the dialog returns one', async () => {
    const { bridge } = installBridge();
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await waitFor(() => expect(bridge.startExport).toHaveBeenCalledTimes(1));
    expect(bridge.startExport.mock.calls[0][0]).toMatchObject({
      outPath: '/exports/a.mp4',
    });
    expect(bridge.startExport.mock.calls[0][0]).not.toHaveProperty('range');
  });
});

describe.each<Phase>(['form', 'running', 'done'])(
  'ExportModal footer in the %s phase',
  (phase) => {
    it('offers exactly the actions of that phase', async () => {
      const { emitDone } = installBridge();
      await reachPhase(phase, emitDone);
      const footer = dialogFooter();
      const labels = footer
        ? [...footer.querySelectorAll('button')].map((b) => b.textContent?.trim())
        : [];
      expect(labels).toEqual(FOOTERS[phase]);
      const dialog = screen.getByRole('dialog', { name: 'Export map video' });
      expect(footer).toBe(dialog.lastElementChild);
      expect(footer?.previousElementSibling?.classList.contains('export-body')).toBe(true);
      const primaryLabels = [...(footer?.querySelectorAll('.dialog-primary') ?? [])].map(
        (button) => button.textContent?.trim(),
      );
      expect(primaryLabels).toEqual(
        phase === 'form' ? ['Start export'] : phase === 'done' ? ['Reveal in folder'] : [],
      );
    });
  },
);

describe.each<Outcome>(['error', 'canceled'])(
  'ExportModal footer after a %s run',
  (outcome) => {
    it('returns to the form actions instead of dead-ending (#282)', async () => {
      const { emitDone } = installBridge();
      await reachPhase(outcome, emitDone);
      const footer = dialogFooter();
      const labels = footer
        ? [...footer.querySelectorAll('button')].map((b) => b.textContent?.trim())
        : [];
      expect(labels).toEqual(OUTCOME_FOOTERS[outcome]);
    });
  },
);

describe.each<Scenario>(['form', 'done', 'error', 'canceled'])(
  'ExportModal header Close in the %s state',
  (scenario) => {
    it('stays enabled', async () => {
      const { emitDone } = installBridge();
      await reachPhase(scenario, emitDone);
      expect(headerClose().disabled).toBe(false);
    });
  },
);

describe('ExportModal while an export runs', () => {
  it('requests cancellation once and keeps the last progress level while waiting', async () => {
    const { bridge, emitCapture, emitDone } = installBridge();
    await reachPhase('running', emitDone);
    emitCapture({ done: 1, total: 2 });
    const cancel = screen.getByRole<HTMLButtonElement>('button', { name: 'Cancel export' });
    fireEvent.click(cancel);

    expect(bridge.cancelExport).toHaveBeenCalledTimes(1);
    expect(cancel.disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('Canceling…');
    expect(document.querySelector('.phase-status')?.textContent).toBe('Canceling…');
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('50');
  });

  it('disables the header Close and says why', async () => {
    const { emitDone } = installBridge();
    await reachPhase('running', emitDone);
    await waitFor(() => expect(headerClose().disabled).toBe(true));
    expect(headerClose().getAttribute('title')).toBe('Export is running. Cancel it to close.');
  });
});

describe('ExportModal dismissal', () => {
  it('closes the form through Cancel', () => {
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Export map video' })).toBeNull();
  });

  it('ignores a backdrop click while the job runs', async () => {
    const { emitDone } = installBridge();
    await reachPhase('running', emitDone);
    await waitFor(() => expect(headerClose().disabled).toBe(true));
    fireEvent.click(screen.getByRole('dialog', { name: 'Export map video' }).parentElement as HTMLElement);
    expect(screen.getByRole('dialog', { name: 'Export map video' })).toBeTruthy();
  });

  it('closes on a backdrop click once the job has settled', async () => {
    const { emitDone } = installBridge();
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await screen.findByRole('button', { name: 'Cancel export' });
    expect(headerClose().disabled).toBe(true);
    emitDone({ status: 'canceled' });
    await screen.findByRole('button', { name: 'Start export' });
    expect(headerClose().disabled).toBe(false);
    fireEvent.click(screen.getByRole('dialog', { name: 'Export map video' }).parentElement as HTMLElement);
    expect(screen.queryByRole('dialog', { name: 'Export map video' })).toBeNull();
  });
});

describe('ExportModal busy locking', () => {
  it('derives dismissible directly from the running phase without effect lag', async () => {
    const { emitDone } = installBridge();
    renderModal();
    expect(headerClose().disabled).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await screen.findByRole('button', { name: 'Cancel export' });
    expect(headerClose().disabled).toBe(true);
    emitDone({ status: 'canceled' });
    await screen.findByRole('button', { name: 'Start export' });
    expect(headerClose().disabled).toBe(false);
  });
});

describe('ExportModal outcomes', () => {
  it('reports a finished export with its frame rate in decimal fps', async () => {
    const { emitDone } = installBridge();
    await reachPhase('done', emitDone);
    expect(screen.getByText('120 frames @ 29.97 fps · 4 s · 1280×720')).toBeTruthy();
  });

  it('shows the media duration, never the encode wall time (#284)', async () => {
    const { emitDone } = installBridge();
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await screen.findByRole('button', { name: 'Cancel export' });
    emitDone({ status: 'ok', summary: { ...SUMMARY, frames: 361, elapsedSec: 9 } });
    expect(screen.getByText('361 frames @ 29.97 fps · 12 s · 1280×720')).toBeTruthy();
    expect(screen.queryByText(/9 s/)).toBeNull();
  });

  it('drops the rate and duration clauses when the summary carries no frame rate', async () => {
    const { emitDone } = installBridge();
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await screen.findByRole('button', { name: 'Cancel export' });
    emitDone({ status: 'ok', summary: { ...SUMMARY, fps: undefined } });
    expect(screen.getByText('120 frames · 1280×720')).toBeTruthy();
  });

  it('turns a raw Node error into a sentence and keeps the original as details', async () => {
    const { emitDone } = installBridge();
    await reachPhase('error', emitDone);
    expect(screen.getByText(/A file named "blocked-folder" already exists there\./)).toBeTruthy();
    expect(screen.getByText('Technical details')).toBeTruthy();
    expect(screen.getByText("EEXIST: file already exists, mkdir '/exports/blocked-folder'")).toBeTruthy();
  });

  it('says a canceled export removed its working file', async () => {
    const { emitDone } = installBridge();
    await reachPhase('canceled', emitDone);
    expect(screen.getByText('Export canceled; its unfinished file was removed.')).toBeTruthy();
  });
});

describe('ExportModal done action payloads', () => {
  it('sends Reveal in folder the exported path of the kept render', async () => {
    const { bridge, emitDone } = installBridge();
    await reachPhase('done', emitDone);
    fireEvent.click(screen.getByRole('button', { name: 'Reveal in folder' }));
    expect(bridge.revealExportOutput.mock.calls[0][0]).toEqual({ out: '/exports/a.mp4' });
  });

  it('sends Open video the exported path of the kept render', async () => {
    const { bridge, emitDone } = installBridge();
    await reachPhase('done', emitDone);
    fireEvent.click(screen.getByRole('button', { name: 'Open map video' }));
    expect(bridge.openExportOutput.mock.calls[0][0]).toEqual({ out: '/exports/a.mp4' });
  });

  it('shows a failed reveal in place until a retry clears it', async () => {
    const { bridge, emitDone } = installBridge({
      revealExportOutput: vi.fn(async () => ({
        ok: false,
        code: 'FS_ACCESS_DENIED',
        params: { name: 'a.mp4' },
        detail: "EACCES: permission denied, open '/exports/a.mp4'",
      })),
    });
    await reachPhase('done', emitDone);
    fireEvent.click(screen.getByRole('button', { name: 'Reveal in folder' }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('Access to "a.mp4" was denied.');
    bridge.revealExportOutput.mockResolvedValue({ ok: true });
    fireEvent.click(screen.getByRole('button', { name: 'Reveal in folder' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});

describe('ExportModal dimension fields commit the effective size (#94)', () => {
  it.for<{ label: string; typed: string; committed: string }>([
    { label: 'Width', typed: '769', committed: '768' },
    { label: 'Height', typed: '765', committed: '764' },
  ])('$label: typing $typed and blurring shows $committed', ({ label, typed, committed }) => {
    installBridge();
    renderModal();
    const input = screen.getByLabelText<HTMLInputElement>(label, { exact: true });
    fireEvent.change(input, { target: { value: typed } });
    fireEvent.blur(input);
    expect(input.value).toBe(committed);
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(screen.queryByText('Must be at least 64 px.')).toBeNull();
  });

  it('sends the committed sizes in the export request', async () => {
    const { bridge } = installBridge();
    renderModal();
    const width = screen.getByLabelText<HTMLInputElement>('Width', { exact: true });
    const height = screen.getByLabelText<HTMLInputElement>('Height', { exact: true });
    fireEvent.change(width, { target: { value: '769' } });
    fireEvent.change(height, { target: { value: '765' } });
    fireEvent.blur(width);
    fireEvent.blur(height);
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await waitFor(() => expect(bridge.startExport).toHaveBeenCalledTimes(1));
    expect(bridge.startExport.mock.calls[0][0].config).toMatchObject({ width: 768, height: 764 });
  });

  it('keeps the done summary consistent with the committed size', async () => {
    const { emitDone } = installBridge();
    renderModal();
    const width = screen.getByLabelText<HTMLInputElement>('Width', { exact: true });
    fireEvent.change(width, { target: { value: '769' } });
    fireEvent.blur(width);
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await screen.findByRole('button', { name: 'Cancel export' });
    emitDone({ status: 'ok', summary: { ...SUMMARY, width: 768, height: 768 } });
    expect(screen.getByText('120 frames @ 29.97 fps · 4 s · 768×768')).toBeTruthy();
  });

  it.for([
    { label: 'Width', typed: '63' },
    { label: 'Height', typed: '63' },
    { label: 'Width', typed: '' },
  ])('blocks export while $label has invalid draft "$typed"', async ({ label, typed }) => {
    const { bridge } = installBridge();
    renderModal();
    const input = screen.getByLabelText<HTMLInputElement>(label, { exact: true });
    const start = screen.getByRole<HTMLButtonElement>('button', { name: 'Start export' });
    fireEvent.change(input, { target: { value: typed } });
    expect(screen.getByText('Must be at least 64 px.')).toBeTruthy();
    expect(start.disabled).toBe(true);

    fireEvent.blur(input);
    fireEvent.click(start);
    expect(input.value).toBe(typed);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(start.disabled).toBe(true);
    expect(bridge.pickExportOutput).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '64' } });
    expect(screen.queryByText('Must be at least 64 px.')).toBeNull();
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(start.disabled).toBe(false);
    fireEvent.click(start);
    await waitFor(() => expect(bridge.startExport).toHaveBeenCalledTimes(1));
    expect(bridge.startExport.mock.calls[0][0].config).toMatchObject({ [label.toLowerCase()]: 64 });
  });
});

describe('ExportModal rainy paths', () => {
  it('shows a start failure in the form and keeps the form usable', async () => {
    installBridge({
      startExport: vi.fn(async () => ({
        ok: false,
        code: 'EXPORT_ALREADY_RUNNING',
        detail: 'an export is already running',
      })),
    });
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    expect(
      await screen.findByText('An export is already running. Wait for it to finish or cancel it.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start export' })).toBeTruthy();
  });

  it('marks a width below the minimum with a message that names the rule', () => {
    installBridge();
    renderModal();
    const width = screen.getByLabelText<HTMLInputElement>('Width', { exact: true });
    fireEvent.change(width, { target: { value: '10' } });
    expect(screen.getByText('Must be at least 64 px.')).toBeTruthy();
    expect(width.getAttribute('aria-invalid')).toBe('true');
  });

  it('shows a failed Reveal in folder in the done phase', async () => {
    const { emitDone } = installBridge({
      revealExportOutput: vi.fn(async () => ({
        ok: false,
        code: 'FS_ACCESS_DENIED',
        params: { name: 'a.mp4' },
        detail: "EACCES: permission denied, open '/exports/a.mp4'",
      })),
    });
    await reachPhase('done', emitDone);
    fireEvent.click(screen.getByRole('button', { name: 'Reveal in folder' }));
    expect(
      await screen.findByText('Access to "a.mp4" was denied. Choose a location you can write to.'),
    ).toBeTruthy();
  });

  it('re-enables Cancel export and says why when the cancel is refused', async () => {
    const { emitDone } = installBridge({
      cancelExport: vi.fn(async () => ({
        ok: false,
        code: 'EXPORT_COULD_NOT_BE_CANCELED',
        detail: 'export could not be canceled',
      })),
    });
    await reachPhase('running', emitDone);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel export' }));
    expect(await screen.findByText('The export could not be canceled. Try again.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cancel export' }).disabled).toBe(false);
  });

  it('shows the reason when the cancel request itself fails', async () => {
    const { emitDone } = installBridge({
      cancelExport: vi.fn(async () => {
        throw new Error('the app backend went away');
      }),
    });
    await reachPhase('running', emitDone);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel export' }));
    expect(await screen.findByText('BACKEND_ERROR: the app backend went away')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Cancel export' }).disabled).toBe(false);
  });
});

describe.each<Phase>(['form', 'running', 'done'])(
  'ExportModal output preview in the %s phase',
  (phase) => {
    it('shows what the export contains', async () => {
      const { emitDone } = installBridge();
      await reachPhase(phase, emitDone);
      expect(screen.getByTestId('export-preview')).toBeTruthy();
    });
  },
);

describe.each<Outcome>(['canceled', 'error'])(
  'ExportModal output preview after a %s run',
  (outcome) => {
    it('comes back with the returned form (#282)', async () => {
      const { emitDone } = installBridge();
      await reachPhase(outcome, emitDone);
      expect(screen.getByTestId('export-preview')).toBeTruthy();
    });
  },
);

describe('ExportModal output preview content', () => {
  it('stands on the middle of the full recording', () => {
    render(<Harness />);
    const preview = screen.getByTestId('export-preview');
    expect(preview.getAttribute('data-frame')).toBe('150');
  });

  it('previews the committed output size', () => {
    render(
      <Harness settings={{ ...SETTINGS, width: 1024, height: 576 }} />,
    );
    expect(screen.getByTestId('export-preview').getAttribute('data-size')).toBe('1024x576');
    fireEvent.change(screen.getByLabelText('Width'), { target: { value: '769' } });
    expect(screen.getByTestId('export-preview').getAttribute('data-size')).toBe('768x576');
  });

  it('freezes on the request look while the job runs', async () => {
    installBridge();
    const { rerender } = render(
      <Harness settings={{ ...SETTINGS, codec: 'h264' }} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await screen.findByRole('button', { name: 'Cancel export' });
    expect(screen.getByTestId('export-preview').getAttribute('data-codec')).toBe('h264');
    rerender(<Harness settings={{ ...SETTINGS, codec: 'h265' }} />);
    expect(screen.getByTestId('export-preview').getAttribute('data-codec')).toBe('h264');
  });
});

describe('ExportModal phase lead', () => {
  const liveStatus = (): HTMLElement =>
    document.querySelector('.export-phase > [role="status"]') as HTMLElement;

  it('leads the done dialog with the success sentence before the stats', async () => {
    const { emitDone } = installBridge();
    await reachPhase('done', emitDone);
    const column = document.querySelector('.export-phase') as HTMLElement;
    expect(liveStatus().textContent).toBe('Export finished.');
    expect(column.firstElementChild?.textContent).toBe('Export finished.');
  });

  it('announces the phase text in one persistent status region', async () => {
    const { emitDone } = installBridge();
    renderModal();
    const status = liveStatus();
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await screen.findByRole('button', { name: 'Cancel export' });
    expect(status.textContent).toBe('Preparing…');
    emitDone({ status: 'ok', summary: SUMMARY });
    await waitFor(() => expect(status.textContent).toBe('Export finished.'));
    expect(liveStatus()).toBe(status);
  });

  it('leaves the status line empty when the form carries the outcome notice', async () => {
    const { emitDone } = installBridge();
    await reachPhase('canceled', emitDone);
    const visible = document.querySelector('.phase-status') as HTMLElement;
    expect(visible.textContent).toBe('');
    expect(liveStatus().textContent).toBe('');
  });

  it('keeps visible percent continuous while throttling role="status" announcements to 25% quartiles (#408)', async () => {
    const { emitCapture, emitDone } = installBridge();
    renderModal();
    const visible = document.querySelector('.phase-status') as HTMLElement;
    const status = liveStatus();
    expect(visible.getAttribute('aria-hidden')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await screen.findByRole('button', { name: 'Cancel export' });
    expect(status.textContent).toBe('Preparing…');

    const observed: string[] = [];
    const observer = new MutationObserver(() => {
      observed.push(status.textContent ?? '');
    });
    observer.observe(status, { childList: true, characterData: true, subtree: true });

    emitCapture({ done: 12, total: 100 });
    await Promise.resolve();
    expect(visible.textContent).toBe('Exporting 12%');
    expect(status.textContent).toBe('Exporting 0%');

    for (const done of [0, 1, 10, 24]) {
      emitCapture({ done, total: 100 });
      await Promise.resolve();
      expect(visible.textContent).toBe(`Exporting ${done}%`);
      expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe(String(done));
    }
    expect(status.textContent).toBe('Exporting 0%');

    for (const done of [25, 49, 50, 83]) {
      emitCapture({ done, total: 100 });
      await Promise.resolve();
      expect(visible.textContent).toBe(`Exporting ${done}%`);
    }

    observer.disconnect();
    expect(observed).toEqual(['Exporting 0%', 'Exporting 25%', 'Exporting 50%', 'Exporting 75%']);
    emitDone({ status: 'ok', summary: SUMMARY });
    await waitFor(() => expect(status.textContent).toBe('Export finished.'));
    expect(visible.textContent).toBe('Export finished.');
  });
});

describe('ExportModal focus on phase changes', () => {
  it('moves focus to the new phase action and never to <body>', async () => {
    const { emitDone } = installBridge();
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    const cancel = await screen.findByRole('button', { name: 'Cancel export' });
    await waitFor(() => expect(document.activeElement).toBe(cancel));
    emitDone({ status: 'ok', summary: SUMMARY });
    const reveal = await screen.findByRole('button', { name: 'Reveal in folder' });
    await waitFor(() => expect(document.activeElement).toBe(reveal));
    expect(document.activeElement).not.toBe(document.body);
  });

  it.for<Outcome>(['error', 'canceled'])(
    'returns focus to Start export after a %s run (#282)',
    async (outcome) => {
      const { emitDone } = installBridge();
      await reachPhase(outcome, emitDone);
      await waitFor(() =>
        expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Start export' })),
      );
      expect(document.activeElement).not.toBe(document.body);
    },
  );

  it('returns focus to Start export when the job fails to start', async () => {
    installBridge({
      // The real IPC ack lands in a later task, so the running phase commits
      // before the failure returns the form.
      startExport: vi.fn(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        return {
          ok: false,
          code: 'EXPORT_ALREADY_RUNNING',
          detail: 'an export is already running',
        };
      }),
    });
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await screen.findByText('An export is already running. Wait for it to finish or cancel it.');
    await waitFor(() =>
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Start export' })),
    );
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe('ExportModal terminal outcomes return to the form (#282)', () => {
  it('keeps the failure sentence in place and retries on the next click', async () => {
    const { bridge, emitDone } = installBridge();
    await reachPhase('error', emitDone);
    expect(screen.getByText(/A file named "blocked-folder" already exists there\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await waitFor(() => expect(bridge.startExport).toHaveBeenCalledTimes(2));
  });

  it('carries the cancel sentence as a status notice, not an alert', async () => {
    const { emitDone } = installBridge();
    await reachPhase('canceled', emitDone);
    const notice = screen
      .getByText('Export canceled; its unfinished file was removed.')
      .closest('.notice');
    expect(notice?.getAttribute('role')).toBe('status');
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('ExportModal map-only note', () => {
  it('shows the rule under the header title during the form phase only without duplicating it under the preview', async () => {
    const { emitDone } = installBridge();
    renderModal();
    const dialog = screen.getByRole('dialog', { name: 'Export map video' });
    const headerTitles = dialog.querySelector('.settings-header-titles') as HTMLElement;
    expect(within(headerTitles).getByText('Export captures the map, not the source recording.')).toBeTruthy();
    expect(screen.getAllByText('Export captures the map, not the source recording.')).toHaveLength(1);
    expect(screen.getByTestId('export-preview').getAttribute('data-note')).toBe('0');
    expect(screen.getByTestId('export-preview').getAttribute('data-summary')).toBe('0');

    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await screen.findByRole('button', { name: 'Cancel export' });
    expect(screen.queryByText('Export captures the map, not the source recording.')).toBeNull();
    expect(screen.getByTestId('export-preview').getAttribute('data-note')).toBe('0');
    expect(screen.getByTestId('export-preview').getAttribute('data-summary')).toBe('1');

    emitDone({ status: 'ok', summary: SUMMARY });
    await screen.findByRole('button', { name: 'Reveal in folder' });
    expect(screen.queryByText('Export captures the map, not the source recording.')).toBeNull();
    expect(screen.getByTestId('export-preview').getAttribute('data-note')).toBe('0');
    expect(screen.getByTestId('export-preview').getAttribute('data-summary')).toBe('1');
  });
});

describe('ExportModal persistent footer summary (#859)', () => {
  it('shows committed size and codec in the form footer and updates on valid edits', () => {
    const { rerender } = render(
      <Harness settings={{ ...SETTINGS, width: 768, height: 768, codec: 'h264' }} />,
    );
    const footer = dialogFooter() as HTMLElement;
    const summary = footer.querySelector('.export-footer-summary') as HTMLElement;
    expect(summary).toBeTruthy();
    expect(summary.querySelectorAll('button')).toHaveLength(0);
    expect(summary.textContent).toBe('768×768 · H.264');
    expect(footer.firstElementChild).toBe(summary);

    const width = screen.getByLabelText<HTMLInputElement>('Width', { exact: true });
    fireEvent.change(width, { target: { value: '32' } });
    expect(screen.getByText('Must be at least 64 px.')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Start export' }).disabled).toBe(true);
    expect(summary.textContent).toBe('768×768 · H.264');

    fireEvent.change(width, { target: { value: '1280' } });
    expect(screen.queryByText('Must be at least 64 px.')).toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Start export' }).disabled).toBe(false);
    expect(summary.textContent).toBe('1280×768 · H.264');

    rerender(<Harness settings={{ ...SETTINGS, width: 768, height: 768, codec: 'h265' }} />);
    expect(summary.textContent).toBe('1280×768 · H.265');
  });

  it('omits the footer summary during running and done phases', async () => {
    const { emitDone } = installBridge();
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await screen.findByRole('button', { name: 'Cancel export' });
    expect(dialogFooter()?.querySelector('.export-footer-summary')).toBeNull();

    emitDone({ status: 'ok', summary: SUMMARY });
    await screen.findByRole('button', { name: 'Reveal in folder' });
    expect(dialogFooter()?.querySelector('.export-footer-summary')).toBeNull();
  });
});

describe('ExportModal save-picker guards (#313)', () => {
  it('ignores duplicate Start export triggers while the save picker is open and unlocks after cancel', async () => {
    let resolvePick: (result: { ok: boolean; canceled?: boolean; path?: string }) => void = () => {};
    const { bridge } = installBridge({
      pickExportOutput: vi.fn(
        () =>
          new Promise((resolve) => {
            resolvePick = resolve;
          }),
      ),
    });
    renderModal();
    const startButton = screen.getByRole('button', { name: 'Start export' });
    fireEvent.click(startButton);
    fireEvent.click(startButton);
    expect(bridge.pickExportOutput).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolvePick({ ok: false, canceled: true });
    });

    fireEvent.click(startButton);
    expect(bridge.pickExportOutput).toHaveBeenCalledTimes(2);
    await act(async () => {
      resolvePick({ ok: true, path: '/exports/a.mp4' });
    });
    expect(bridge.startExport).toHaveBeenCalledTimes(1);
  });

  it('aborts without starting an export if the modal closes while the save picker is open', async () => {
    let resolvePick: (result: { ok: boolean; path?: string }) => void = () => {};
    const { bridge } = installBridge({
      pickExportOutput: vi.fn(
        () =>
          new Promise((resolve) => {
            resolvePick = resolve;
          }),
      ),
    });
    renderModal();
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    expect(bridge.pickExportOutput).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Export map video' })).toBeNull();

    await act(async () => {
      resolvePick({ ok: true, path: '/exports/a.mp4' });
    });
    expect(bridge.startExport).not.toHaveBeenCalled();
  });
});

describe('ExportModal decoupled archive clip flow (#496)', () => {
  const ARCHIVE_CLIP: ArchiveClipDto = {
    path: 'E:\\Flights\\harbor-pass.mp4',
    size: 1000,
    mtimeMs: 1000,
    status: 'ok',
    availability: 'online',
    video: {
      fps: { num: 30, den: 1, value: 30, str: '30' },
      frames: 120,
      width: 1920,
      height: 1080,
      durationSec: 4,
    },
    cameraCreationTime: null,
    telemetry: { source: 'srt', method: 'srt-cues', fixCount: 3, noLock: 0, trackDistanceM: 120 },
    bbox: { minLat: 46.6, maxLat: 46.61, minLon: 14.2, maxLon: 14.21 },
    track: [[
      { lat: 46.6, lon: 14.2, tSec: 0 },
      { lat: 46.605, lon: 14.205, tSec: 2 },
      { lat: 46.61, lon: 14.21, tSec: 4 },
    ]],
    error: null,
  };

  function ArchiveHarness() {
    const exportFlow = useExport(initialExportState(SETTINGS.width, SETTINGS.height), ARCHIVE_CLIP);
    if (!exportFlow.state) return null;
    return (
      <ExportModal
        session={null}
        clip={exportFlow.targetClip}
        settings={SETTINGS}
        state={exportFlow.state}
        dismissible={!exportFlow.busy}
        replacePromptPath={exportFlow.replacePromptPath}
        onAnswerReplace={exportFlow.answerReplace}
        onDispatch={exportFlow.dispatch}
        onStart={() => exportFlow.start(SETTINGS)}
        onCancel={exportFlow.cancel}
        onRunDone={exportFlow.runDone}
        onEncoderChange={() => {}}
        onClose={exportFlow.close}
      />
    );
  }

  it('previews and starts export for an archive clip without a player session', async () => {
    const { bridge, emitDone } = installBridge();
    render(<ArchiveHarness />);
    expect(screen.getByTestId('export-preview').getAttribute('data-frame')).toBe('1');
    fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    await waitFor(() =>
      expect(bridge.pickExportOutput).toHaveBeenCalledWith(ARCHIVE_CLIP.path),
    );
    await waitFor(() =>
      expect(bridge.startExport).toHaveBeenCalledWith(
        expect.objectContaining({ outPath: '/exports/a.mp4' }),
        ARCHIVE_CLIP.path,
      ),
    );
    emitDone({ status: 'ok', summary: { ...SUMMARY, video: ARCHIVE_CLIP.path } });
    await screen.findByRole('button', { name: 'Reveal in folder' });
    expect(document.querySelector('.phase-status')?.textContent).toBe('Export finished.');
  });

  it('loads the archive clip preview once and hands it to the preview', async () => {
    const previewArchiveClip = vi.fn(async () => ({
      ...SESSION,
      fileName: 'harbor-pass.mp4',
      video: { ...SESSION.video, frames: 90 },
    }));
    installBridge({ previewArchiveClip });
    render(<ArchiveHarness />);
    await waitFor(() =>
      expect(screen.getByTestId('export-preview').getAttribute('data-preview-file')).toBe('harbor-pass.mp4'),
    );
    expect(previewArchiveClip).toHaveBeenCalledTimes(1);
    expect(previewArchiveClip).toHaveBeenCalledWith(
      expect.objectContaining({ path: ARCHIVE_CLIP.path }),
    );
  });

  it('asks for in-app replace confirmation before starting export on an existing output path', async () => {
    const { bridge } = installBridge();
    bridge.pickExportOutput.mockResolvedValue({
      ok: true,
      path: '/exports/existing.mp4',
      exists: true,
    } as { ok: true; path: string; exists?: boolean });
    render(<ArchiveHarness />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Start export' }));
    });
    const confirm = screen.getByRole('dialog', { name: 'Replace existing file?' });
    expect(within(confirm).getByText('/exports/existing.mp4')).toBeTruthy();
    expect(bridge.startExport).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(within(confirm).getByRole('button', { name: 'Replace file' }));
    });
    await waitFor(() =>
      expect(bridge.startExport).toHaveBeenCalledWith(
        expect.objectContaining({ outPath: '/exports/existing.mp4' }),
        ARCHIVE_CLIP.path,
      ),
    );
  });
});
