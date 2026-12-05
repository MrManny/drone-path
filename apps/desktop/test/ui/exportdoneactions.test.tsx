// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ExportDoneActions } from '../../ui/components/ExportDoneActions.js';

afterEach(cleanup);

describe('ExportDoneActions', () => {
  it('ends on a focused primary Reveal in folder after any secondary actions', () => {
    const onReveal = vi.fn();
    render(
      <div className="dialog-actions">
        <ExportDoneActions onReveal={onReveal}>
          <button type="button">Open map video</button>
        </ExportDoneActions>
      </div>,
    );

    const buttons = screen.getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['Open map video', 'Reveal in folder']);
    const reveal = buttons[1];
    expect(reveal.className).toBe('dialog-primary');
    expect(reveal.hasAttribute('data-phase-focus')).toBe(true);
    fireEvent.click(reveal);
    expect(onReveal).toHaveBeenCalledTimes(1);
  });

  it('renders only Reveal in folder without secondary actions', () => {
    render(<ExportDoneActions onReveal={vi.fn()} />);
    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual(['Reveal in folder']);
  });
});
