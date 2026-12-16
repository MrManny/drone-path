// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { InlineStatus } from '../../ui/components/InlineStatus.js';

afterEach(cleanup);

describe('InlineStatus', () => {
  it.for([
    { label: 'Finding matching recordings…', count: undefined, expected: 'Finding matching recordings…' },
    { label: 'Scanning…', count: '231 files', expected: 'Scanning… 231 files' },
  ])('renders status text "$expected" with a decorative spinner when busy', ({ label, count, expected }) => {
    const { container } = render(<InlineStatus label={label} count={count} />);
    expect(screen.getByRole('status').textContent).toBe(expected);
    expect(container.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('omits the spinner when busy is false and invokes the trailing action', () => {
    const onDismiss = vi.fn();
    const { container } = render(
      <InlineStatus
        busy={false}
        label="Scan canceled."
        action={{ ariaLabel: 'Dismiss', onClick: onDismiss }}
      />,
    );
    expect(screen.getByRole('status').textContent).toBe('Scan canceled.');
    expect(container.querySelector('svg.inline-status-spinner')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('keeps changing filename details out of the status live region and reveals them on hover or keyboard focus', () => {
    const onCancel = vi.fn();
    const longFirst = 'DJI_20260615_104218_0042_Harbor_Promenade_North_Breakwater_Pass_01.MP4';
    const longSecond = 'DJI_20260615_104219_0043_Harbor_Promenade_North_Breakwater_Pass_02.MP4';

    const onParentKeyDown = vi.fn();
    const { rerender } = render(
      <div onKeyDown={onParentKeyDown}>
        <InlineStatus
          label="Scanning…"
          count="42 files"
          detail={longFirst}
          action={{ label: 'Cancel scan', onClick: onCancel }}
        />
      </div>,
    );

    const status = screen.getByRole('status');
    expect(status.textContent).toBe('Scanning… 42 files');
    expect(screen.queryByRole('tooltip')).toBeNull();

    // Changing detail alone does not alter the status live region text.
    rerender(
      <div onKeyDown={onParentKeyDown}>
        <InlineStatus
          label="Scanning…"
          count="42 files"
          detail={longSecond}
          action={{ label: 'Cancel scan', onClick: onCancel }}
        />
      </div>,
    );
    expect(screen.getByRole('status').textContent).toBe('Scanning… 42 files');
    expect(screen.queryByRole('tooltip')).toBeNull();

    // Hover reveals the full filename detail without altering status text, and Escape dismisses it.
    const trigger = status.parentElement!;
    fireEvent.mouseEnter(trigger);
    expect(screen.getByRole('tooltip').textContent).toBe(longSecond);
    expect(screen.getByRole('status').textContent).toBe('Scanning… 42 files');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();

    fireEvent.mouseLeave(trigger);
    expect(screen.queryByRole('tooltip')).toBeNull();

    // Keyboard focus reveals the tooltip, links aria-describedby, and Escape dismisses without bubbling.
    expect(trigger.tabIndex).toBe(0);
    fireEvent.focus(trigger);
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.textContent).toBe(longSecond);
    expect(trigger.getAttribute('aria-describedby')).toBe(tooltip.id);

    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(onParentKeyDown).not.toHaveBeenCalled();

    fireEvent.blur(trigger);
    fireEvent.focus(trigger);
    expect(screen.getByRole('tooltip').textContent).toBe(longSecond);

    fireEvent.click(screen.getByRole('button', { name: 'Cancel scan' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
