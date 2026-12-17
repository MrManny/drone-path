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

const FAILED = {
  kind: 'error' as const,
  error: { code: 'FS_DISK_FULL', detail: 'disk full' },
};

function renderModal(overrides: Partial<TrackSaveModalProps> = {}) {
  const onReveal = vi.fn();
  const onRetry = vi.fn();
  const onClose = vi.fn();
  render(
    <TrackSaveModal
      phase={DONE}
      dismissible
      {...overrides}
      onReveal={overrides.onReveal ?? onReveal}
      onRetry={overrides.onRetry ?? onRetry}
      onClose={overrides.onClose ?? onClose}
    />,
  );
  return { onReveal, onRetry, onClose };
}

function footerLabels(): (string | undefined)[] {
  return [...(actions() as HTMLElement).querySelectorAll('button')].map((b) => b.textContent?.trim());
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

  it('ends on the shared export done footer with Reveal in folder as the accent primary', () => {
    const { onReveal } = renderModal();
    const reveal = within(actions() as HTMLElement).getByRole('button', { name: 'Reveal in folder' });
    expect(reveal.className).toBe('dialog-primary');
    expect(footerLabels()).toEqual(['Reveal in folder']);
    fireEvent.click(reveal);
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  it('leaves dismissal to the header Close in the done phase', () => {
    renderModal();
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(1);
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
      <TrackSaveModal phase={{ kind: 'saving' }} dismissible={false} onReveal={vi.fn()} onRetry={vi.fn()} onClose={vi.fn()} />,
    );
    rerender(<TrackSaveModal phase={DONE} dismissible onReveal={vi.fn()} onRetry={vi.fn()} onClose={vi.fn()} />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reveal in folder' }));
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe('TrackSaveModal error phase', () => {
  it('reports the failure and offers Try again as the footer primary', () => {
    const { onRetry } = renderModal({ phase: FAILED });
    expect(screen.getByText('disk full')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reveal in folder' })).toBeNull();
    expect(footerLabels()).toEqual(['Try again']);
    const retry = screen.getByRole('button', { name: 'Try again' });
    expect(retry.className).toBe('dialog-primary');
    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('keeps exactly one dismissal control, the header ✕', () => {
    renderModal({ phase: FAILED });
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(1);
  });

  it('moves focus to Try again when the write fails', () => {
    const { rerender } = render(
      <TrackSaveModal phase={{ kind: 'saving' }} dismissible={false} onReveal={vi.fn()} onRetry={vi.fn()} onClose={vi.fn()} />,
    );
    rerender(
      <TrackSaveModal
        phase={FAILED}
        dismissible
        onReveal={vi.fn()}
        onRetry={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Try again' }));
    expect(document.activeElement).not.toBe(document.body);
  });
});

describe('TrackSaveModal status region', () => {
  it('keeps one status region across the phase change', () => {
    const { rerender } = render(
      <TrackSaveModal phase={{ kind: 'saving' }} dismissible={false} onReveal={vi.fn()} onRetry={vi.fn()} onClose={vi.fn()} />,
    );
    const status = document.querySelector('.phase-status') as HTMLElement;
    rerender(<TrackSaveModal phase={DONE} dismissible onReveal={vi.fn()} onRetry={vi.fn()} onClose={vi.fn()} />);
    expect(document.querySelector('.phase-status')).toBe(status);
    expect(status.textContent).toBe('Telemetry exported.');
  });
});
