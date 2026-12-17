// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { IpcAck } from '../../shared/ipc.js';
import { ArchiveExportModal } from '../../ui/components/ArchiveExportModal.js';

const OUT = '/exports/archive.gpx';

function installBridge() {
  let resolveExport!: (ack: IpcAck) => void;
  const bridge = {
    pickArchiveExportOutput: vi.fn(async () => ({ ok: true as const, path: OUT })),
    exportArchive: vi.fn(
      () =>
        new Promise<IpcAck>((resolve) => {
          resolveExport = resolve;
        }),
    ),
    revealExportOutput: vi.fn(async (): Promise<IpcAck> => ({ ok: true })),
  };
  (window as { dronepath?: unknown }).dronepath = bridge;
  return { bridge, finish: (ack: IpcAck) => resolveExport(ack) };
}

function renderModal() {
  const onClose = vi.fn();
  const onBusyChange = vi.fn();
  render(<ArchiveExportModal onClose={onClose} onBusyChange={onBusyChange} />);
  return { onClose, onBusyChange, dialog: screen.getByRole('dialog', { name: 'Export archive' }) };
}

function footerButtons(dialog: HTMLElement): string[] {
  const footer = dialog.querySelector('.dialog-actions') as HTMLElement;
  return within(footer)
    .queryAllByRole('button')
    .map((button) => button.textContent ?? '');
}

async function startExport(dialog: HTMLElement): Promise<void> {
  await act(async () => {
    fireEvent.click(within(dialog).getByRole('button', { name: 'Export…' }));
  });
}

afterEach(() => {
  cleanup();
  delete (window as { dronepath?: unknown }).dronepath;
});

describe('ArchiveExportModal exporting phase', () => {
  it('replaces the form with indeterminate progress and a status line', async () => {
    installBridge();
    const { dialog, onBusyChange } = renderModal();
    await startExport(dialog);

    const progress = within(dialog).getByRole('progressbar', { name: 'Export progress' });
    expect(progress.hasAttribute('aria-valuenow')).toBe(false);
    const status = dialog.querySelector('.phase-status') as HTMLElement;
    expect(status.getAttribute('role')).toBe('status');
    expect(status.textContent).toBe('Exporting…');
    expect(within(dialog).queryByLabelText('Format')).toBeNull();
    expect(footerButtons(dialog)).toEqual([]);
    expect(onBusyChange).toHaveBeenLastCalledWith(true);
  });

  it('keeps the header Close blocked until the export finishes', async () => {
    const { finish } = installBridge();
    const { dialog, onClose } = renderModal();
    await startExport(dialog);

    const close = within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Close' });
    expect(close.disabled).toBe(true);
    expect(close.title).toBe('Archive export is running. Wait for it to finish.');

    await act(async () => {
      finish({ ok: true });
    });
    expect(close.disabled).toBe(false);
    fireEvent.click(close);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('returns to the form with the error when the export fails', async () => {
    const { finish } = installBridge();
    const { dialog } = renderModal();
    await startExport(dialog);
    await act(async () => {
      finish({ ok: false, code: 'ARCHIVE_EXPORT_FAILED', detail: 'archive export failed: disk full' });
    });

    expect(within(dialog).queryByRole('progressbar')).toBeNull();
    expect(within(dialog).getByLabelText('Format')).toBeTruthy();
    expect(footerButtons(dialog)).toEqual(['Cancel', 'Export…']);
  });
});

describe('ArchiveExportModal done phase', () => {
  it('shares the export done footer: Reveal in folder, dismissal via the header Close', async () => {
    const { bridge, finish } = installBridge();
    const { dialog } = renderModal();
    await startExport(dialog);
    await act(async () => {
      finish({ ok: true });
    });

    expect((dialog.querySelector('.phase-status') as HTMLElement).textContent).toBe('Archive exported.');
    expect(within(dialog).queryByRole('progressbar')).toBeNull();
    expect(within(dialog).getByText(OUT)).toBeTruthy();
    expect(footerButtons(dialog)).toEqual(['Reveal in folder']);
    expect(within(dialog).queryByRole('button', { name: 'Done' })).toBeNull();

    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Reveal in folder' }));
    });
    expect(bridge.revealExportOutput).toHaveBeenCalledWith({ out: OUT });
  });
});

describe('ArchiveExportModal guidance, scopes, and replace confirmation', () => {
  it('states scope subtitles near the title for archive, filtered archive, and flight exports', () => {
    installBridge();
    const { rerender } = render(<ArchiveExportModal onClose={vi.fn()} />);
    expect(screen.getByText('Exports the entire archive.')).toBeTruthy();

    rerender(<ArchiveExportModal scope="filtered" onClose={vi.fn()} />);
    expect(screen.getByText('Exports the recordings matching the active filters.')).toBeTruthy();

    rerender(<ArchiveExportModal scope="flight" scopeLabel="Morning Flight" onClose={vi.fn()} />);
    expect(screen.getByRole('dialog', { name: 'Export flight' })).toBeTruthy();
    expect(screen.getByText('Exports the selected flight (Morning Flight).')).toBeTruthy();
  });

  it('shows HTML-only options with guidance and disables gaze while redacting launch', () => {
    installBridge();
    const { dialog } = renderModal();
    expect(within(dialog).getByLabelText('Redact launch area')).toBeTruthy();
    expect(within(dialog).getByText(/Trims points near takeoff and landing/)).toBeTruthy();
    expect(within(dialog).queryByLabelText('Include camera gaze footprints')).toBeNull();
    expect(within(dialog).queryByLabelText('Offline map (no online basemaps)')).toBeNull();

    fireEvent.change(within(dialog).getByLabelText('Format'), { target: { value: 'html' } });
    expect(within(dialog).getByRole('group', { name: 'Privacy and map options' })).toBeTruthy();
    expect(within(dialog).getByText(/estimated camera ground coverage/)).toBeTruthy();
    expect(within(dialog).getByText(/Bundles offline vector terrain/)).toBeTruthy();

    const redact = within(dialog).getByLabelText<HTMLInputElement>('Redact launch area');
    const gaze = within(dialog).getByLabelText<HTMLInputElement>('Include camera gaze footprints');
    expect(gaze.disabled).toBe(false);
    expect(redact.getAttribute('aria-describedby')).toBeTruthy();
    expect(within(dialog).getByText(/omits camera view footprints and clip labels/)).toBeTruthy();
    fireEvent.click(redact);
    expect(gaze.disabled).toBe(true);
    const gazeReason = document.getElementById(gaze.getAttribute('aria-describedby') ?? '');
    expect(gazeReason?.textContent).toBe('Off while launch redaction is on, to keep the launch area private.');
    expect(within(dialog).queryByText(/estimated camera ground coverage/)).toBeNull();
    fireEvent.click(redact);
    expect(gaze.disabled).toBe(false);
    expect(document.getElementById(gaze.getAttribute('aria-describedby') ?? '')?.textContent).toMatch(
      /estimated camera ground coverage/,
    );

    fireEvent.change(within(dialog).getByLabelText('Format'), { target: { value: 'kml' } });
    expect(within(dialog).queryByText(/omits camera view footprints/)).toBeNull();
    expect(within(dialog).queryByLabelText('Include camera gaze footprints')).toBeNull();
    expect(within(dialog).queryByLabelText('Offline map (no online basemaps)')).toBeNull();
  });

  it('gates overwriting an existing file behind an in-app replace confirmation', async () => {
    const { bridge } = installBridge();
    bridge.pickArchiveExportOutput.mockResolvedValue({ ok: true, path: OUT, exists: true } as {
      ok: true;
      path: string;
      exists?: boolean;
    });
    const { dialog } = renderModal();

    await startExport(dialog);
    const confirm = screen.getByRole('dialog', { name: 'Replace existing file?' });
    expect(within(confirm).getByText(OUT)).toBeTruthy();
    expect(bridge.exportArchive).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.click(within(confirm).getByRole('button', { name: 'Cancel' }));
    });
    expect(screen.queryByRole('dialog', { name: 'Replace existing file?' })).toBeNull();
    expect(bridge.exportArchive).not.toHaveBeenCalled();

    await startExport(dialog);
    const reopened = screen.getByRole('dialog', { name: 'Replace existing file?' });
    await act(async () => {
      fireEvent.click(within(reopened).getByRole('button', { name: 'Replace file' }));
    });
    expect(bridge.exportArchive).toHaveBeenCalledTimes(1);
  });
});
