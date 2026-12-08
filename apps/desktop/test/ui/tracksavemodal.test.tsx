// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { TrackSaveModalProps } from '../../ui/components/TrackSaveModal.js';
import { TrackSaveModal } from '../../ui/components/TrackSaveModal.js';

afterEach(cleanup);

const DONE = {
  kind: 'done' as const,
  path: '/exports/flight.telemetry.json',
};

function renderModal(overrides: Partial<TrackSaveModalProps> = {}) {
  const onReveal = vi.fn();
  const onClose = vi.fn();
  render(
    <TrackSaveModal
      phase={DONE}
      dismissible
      {...overrides}
      onReveal={overrides.onReveal ?? onReveal}
      onClose={overrides.onClose ?? onClose}
    />,
  );
  return { onReveal, onClose };
}

function actions(): HTMLElement | null {
  return document.querySelector('.dialog-actions');
}

describe('TrackSaveModal saving phase', () => {
  it('shows indeterminate progress and keeps Reveal in folder disabled', () => {
    renderModal({ phase: { kind: 'saving' } });
    const status = document.querySelector('.phase-status') as HTMLElement;
    expect(status.getAttribute('role')).toBe('status');
    expect(status.textContent).toBe('Exporting telemetry…');
    const progress = screen.getByRole('progressbar', { name: 'Telemetry export progress' });
    expect(progress.getAttribute('aria-valuenow')).toBeNull();
    expect(progress.firstElementChild?.classList.contains('progress-shimmer')).toBe(true);
    expect(status.previousElementSibling).toBe(progress);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Reveal in folder' }).disabled)
      .toBe(true);
  });

  it('names the dialog', () => {
    renderModal({ phase: { kind: 'saving' } });
    expect(screen.getByRole('dialog', { name: 'Export telemetry' })).toBeTruthy();
  });

  it('refuses every dismissal while the machine pins the write', () => {
    const { onClose } = renderModal({ phase: { kind: 'saving' }, dismissible: false });
    const headerClose = screen.getByRole<HTMLButtonElement>('button', { name: 'Close' });
    expect(headerClose.disabled).toBe(true);
    expect(headerClose.title).toBe('Exporting telemetry. Wait for it to finish.');
    fireEvent.click(document.querySelector('.settings-overlay') as HTMLElement);
    expect(onClose).not.toHaveBeenCalled();
  });
});

describe('TrackSaveModal done phase', () => {
  it('reports the kept file with no scope hint', () => {
    renderModal();
    expect(screen.getByText('Telemetry exported.')).toBeTruthy();
    expect(screen.getByText('/exports/flight.telemetry.json')).toBeTruthy();
    expect(screen.queryByText(/Covers the/)).toBeNull();
  });

  it('keeps the file name visible and carries the full path as its tooltip', () => {
    renderModal();
    const out = screen.getByText('/exports/flight.telemetry.json');
    expect(out.getAttribute('title')).toBe('/exports/flight.telemetry.json');
  });

  it('offers Reveal in folder as the accent primary and Close in the footer', () => {
    const { onReveal, onClose } = renderModal();
    const footer = actions() as HTMLElement;
    const reveal = within(footer).getByRole('button', { name: 'Reveal in folder' });
    const closeBtn = within(footer).getByRole('button', { name: 'Close' });
    expect(reveal.className).toBe('dialog-primary');
    expect([...footer.querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual([
      'Close',
      'Reveal in folder',
    ]);
    fireEvent.click(reveal);
    expect(onReveal).toHaveBeenCalledTimes(1);
    fireEvent.click(closeBtn);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('offers header and footer dismissal controls in the done phase', () => {
    renderModal();
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(2);
  });

  it('surfaces a reveal failure above the done content', () => {
    renderModal({
      phase: { ...DONE, error: { code: 'BACKEND_ERROR', detail: 'the app backend went away' } },
    });
    expect(screen.getByText('BACKEND_ERROR: the app backend went away')).toBeTruthy();
    expect(screen.getByText('Telemetry exported.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reveal in folder' })).toBeTruthy();
  });

  it('moves focus to Reveal in folder when the write finishes', () => {
    const { rerender } = render(
      <TrackSaveModal phase={{ kind: 'saving' }} dismissible={false} onReveal={vi.fn()} onClose={vi.fn()} />,
    );
    rerender(<TrackSaveModal phase={DONE} dismissible onReveal={vi.fn()} onClose={vi.fn()} />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reveal in folder' }));
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe('TrackSaveModal error phase', () => {
  it('reports the failure and offers no footer', () => {
    renderModal({ phase: { kind: 'error', error: { code: 'FS_DISK_FULL', detail: 'disk full' } } });
    expect(screen.getByText('disk full')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reveal in folder' })).toBeNull();
    expect(actions()).toBeNull();
  });

  it('keeps exactly one dismissal control, the header ✕', () => {
    renderModal({ phase: { kind: 'error', error: { code: 'FS_DISK_FULL', detail: 'disk full' } } });
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(1);
  });

  it('drops focus to the dialog, never to <body>', () => {
    const { rerender } = render(
      <TrackSaveModal phase={{ kind: 'saving' }} dismissible={false} onReveal={vi.fn()} onClose={vi.fn()} />,
    );
    rerender(
      <TrackSaveModal
        phase={{ kind: 'error', error: { code: 'FS_DISK_FULL', detail: 'disk full' } }}
        dismissible
        onReveal={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(document.activeElement).toBe(
      screen.getByRole('dialog', { name: 'Export telemetry' }),
    );
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe('TrackSaveModal status region', () => {
  it('keeps one status region across the phase change', () => {
    const { rerender } = render(
      <TrackSaveModal phase={{ kind: 'saving' }} dismissible={false} onReveal={vi.fn()} onClose={vi.fn()} />,
    );
    const status = document.querySelector('.phase-status') as HTMLElement;
    rerender(<TrackSaveModal phase={DONE} dismissible onReveal={vi.fn()} onClose={vi.fn()} />);
    expect(document.querySelector('.phase-status')).toBe(status);
    expect(status.textContent).toBe('Telemetry exported.');
  });
});
