// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WorkspaceHeader } from '../../ui/components/WorkspaceHeader.js';

afterEach(cleanup);

describe('WorkspaceHeader', () => {
  it('shows the wordmark and the project identity as an h1 (#411)', () => {
    render(<WorkspaceHeader durationSec={3} />);
    expect(document.querySelector('.brand')?.textContent).toBe('drone / path');
    expect(screen.getByRole('heading', { level: 1, name: 'Flight workspace' })).toBeTruthy();
    expect(screen.getByText('Recording · 0:03')).toBeTruthy();
  });

  it('carries no commands when standalone: the menu bar owns them', () => {
    render(<WorkspaceHeader durationSec={3} />);
    expect(document.querySelectorAll('button')).toHaveLength(0);
  });

  it('carries no readiness text', () => {
    render(<WorkspaceHeader durationSec={3} />);
    expect(document.querySelector('.header-status')).toBeNull();
  });

  it.for([
    { name: 'a zero duration', durationSec: 0, line: 'Recording · 0:00' },
    { name: 'a loaded recording', durationSec: 3, line: 'Recording · 0:03' },
  ])('shows the recording line with $name', ({ durationSec, line }) => {
    render(<WorkspaceHeader durationSec={durationSec} />);
    expect(screen.getByText(line)).toBeTruthy();
  });

  it('hides the recording line while no recording is loaded', () => {
    render(<WorkspaceHeader durationSec={null} />);
    expect(screen.queryByText(/Recording/)).toBeNull();
  });

  it('renders the sidepane toggle button with aria-expanded and aria-controls', () => {
    const onToggleSidebar = vi.fn();
    const { rerender } = render(
      <WorkspaceHeader
        durationSec={null}
        sidebarCollapsed={false}
        sidebarId="archive-sidebar"
        onToggleSidebar={onToggleSidebar}
      />,
    );
    const collapseButton = screen.getByRole('button', { name: 'Collapse flights pane' });
    expect(collapseButton.getAttribute('aria-expanded')).toBe('true');
    expect(collapseButton.getAttribute('aria-controls')).toBe('archive-sidebar');
    fireEvent.click(collapseButton);
    expect(onToggleSidebar).toHaveBeenCalledTimes(1);

    rerender(
      <WorkspaceHeader
        durationSec={null}
        sidebarCollapsed
        sidebarId="archive-sidebar"
        onToggleSidebar={onToggleSidebar}
      />,
    );
    const expandButton = screen.getByRole('button', { name: 'Expand flights pane' });
    expect(expandButton.getAttribute('aria-expanded')).toBe('false');
    expect(expandButton.getAttribute('aria-controls')).toBe('archive-sidebar');
  });

  it('renders the Back to map control when a recording is open and calls onBackToMap', () => {
    const onBackToMap = vi.fn();
    render(<WorkspaceHeader durationSec={12} onBackToMap={onBackToMap} />);
    const backButton = screen.getByRole('button', { name: 'Back to map' });
    expect(backButton.className).toBe('header-back-to-map');
    fireEvent.click(backButton);
    expect(onBackToMap).toHaveBeenCalledTimes(1);
  });
});
