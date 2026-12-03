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
