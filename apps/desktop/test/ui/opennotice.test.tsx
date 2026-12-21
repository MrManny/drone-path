// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { OpenNotice } from '../../ui/components/OpenNotice.js';

afterEach(cleanup);

describe('OpenNotice', () => {
  it.each([
    { progress: { stage: 'probe' as const, done: 0, total: 3 }, label: 'Reading the recording…', percent: '0' },
    { progress: { stage: 'telemetry' as const, done: 1, total: 3 }, label: 'Loading telemetry…', percent: '33' },
    { progress: { stage: 'plan' as const, done: 2, total: 3 }, label: 'Setting up the map…', percent: '67' },
  ])('announces $progress.stage stage text and progress percent', ({ progress, label, percent }) => {
    render(<OpenNotice state={{ kind: 'preparing', progress }} />);
    expect(screen.getByRole('status').textContent).toBe(label);
    const bar = screen.getByRole('progressbar', { name: 'Preparation progress' });
    expect(bar.getAttribute('aria-valuenow')).toBe(percent);
  });

  it('renders a dismissible status when picking is canceled', () => {
    const onDismiss = vi.fn();
    render(<OpenNotice state={{ kind: 'canceled' }} onDismiss={onDismiss} />);
    expect(screen.getByRole('status').textContent).toContain('No recording picked.');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('renders an alert when opening fails', () => {
    render(<OpenNotice state={{ kind: 'error', error: { code: 'FFPROBE_FAILED', detail: 'broken file' } }} />);
    expect(screen.getByRole('alert').textContent).toContain('Could not open the recording');
  });

  it('renders nothing when idle', () => {
    const { container } = render(<OpenNotice state={{ kind: 'idle' }} />);
    expect(container.firstChild).toBeNull();
  });
});
