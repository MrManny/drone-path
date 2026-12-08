// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WorkspaceHeader } from '../../ui/components/WorkspaceHeader.js';

afterEach(cleanup);

const dateFormat = new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' });
const recording = {
  fileName: 'flight.mp4',
  filePath: '/clips/flight.mp4',
  durationSec: 3,
};

describe('WorkspaceHeader', () => {
  it('shows the wordmark and the project identity as an h1 (#411)', () => {
    render(<WorkspaceHeader recording={recording} dateFormat={dateFormat} />);
    expect(document.querySelector('.brand')?.textContent).toBe('drone / path');
    const heading = screen.getByRole('heading', { level: 1, name: 'flight.mp4' });
    expect(heading.getAttribute('title')).toBe('/clips/flight.mp4');
    expect(screen.getByText('Recording · 0:03')).toBeTruthy();
  });

  it('updates the title, path, and localized date and duration when another recording opens', () => {
    const germanDateFormat = new Intl.DateTimeFormat('de', { dateStyle: 'long', timeZone: 'UTC' });
    const { rerender } = render(<WorkspaceHeader recording={recording} dateFormat={germanDateFormat} />);

    const next = {
      fileName: 'second.mp4',
      filePath: '/other/second.mp4',
      recordingDate: '2026-06-15T10:00:00Z',
      durationSec: 12,
    };
    rerender(<WorkspaceHeader recording={next} dateFormat={germanDateFormat} />);

    expect(screen.queryByRole('heading', { level: 1, name: 'flight.mp4' })).toBeNull();
    const heading = screen.getByRole('heading', { level: 1, name: 'second.mp4' });
    expect(heading.getAttribute('title')).toBe('/other/second.mp4');
    expect(screen.getByText('15. Juni 2026 · 0:12')).toBeTruthy();
  });

  it.for([
    'invalid',
    '2026-06-15T10:00:00',
    '2026-02-30T10:00:00Z',
  ])('shows the duration without an unreadable recording date (%s)', (recordingDate) => {
    render(<WorkspaceHeader recording={{ ...recording, recordingDate }} dateFormat={dateFormat} />);
    expect(screen.getByText('Recording · 0:03')).toBeTruthy();
  });

  it('carries no commands when standalone: the menu bar owns them', () => {
    render(<WorkspaceHeader recording={recording} dateFormat={dateFormat} />);
    expect(document.querySelectorAll('button')).toHaveLength(0);
  });

  it('carries no readiness text', () => {
    render(<WorkspaceHeader recording={recording} dateFormat={dateFormat} />);
    expect(document.querySelector('.header-status')).toBeNull();
  });

  it.for([
    { name: 'a zero duration', durationSec: 0, line: 'Recording · 0:00' },
    { name: 'a loaded recording', durationSec: 3, line: 'Recording · 0:03' },
  ])('shows the recording line with $name', ({ durationSec, line }) => {
    render(<WorkspaceHeader recording={{ ...recording, durationSec }} dateFormat={dateFormat} />);
    expect(screen.getByText(line)).toBeTruthy();
  });

  it('hides the recording line while no recording is loaded', () => {
    render(<WorkspaceHeader recording={null} dateFormat={dateFormat} />);
    const heading = screen.getByRole('heading', { level: 1, name: 'Flight workspace' });
    expect(heading.hasAttribute('title')).toBe(false);
    expect(screen.queryByText(/Recording/)).toBeNull();
  });

  it('renders the sidepane toggle button with aria-expanded and aria-controls', () => {
    const onToggleSidebar = vi.fn();
    const { rerender } = render(
      <WorkspaceHeader
        recording={null}
        dateFormat={dateFormat}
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
        recording={null}
        dateFormat={dateFormat}
        sidebarCollapsed
        sidebarId="archive-sidebar"
        onToggleSidebar={onToggleSidebar}
      />,
    );
    const expandButton = screen.getByRole('button', { name: 'Expand flights pane' });
    expect(expandButton.getAttribute('aria-expanded')).toBe('false');
    expect(expandButton.getAttribute('aria-controls')).toBe('archive-sidebar');
  });

  it('renders the Back to Overview control when a recording is open and calls onBackToMap', () => {
    const onBackToMap = vi.fn();
    render(
      <WorkspaceHeader recording={{ ...recording, durationSec: 12 }} dateFormat={dateFormat} onBackToMap={onBackToMap} />,
    );
    const backButton = screen.getByRole('button', { name: 'Back to Overview' });
    expect(backButton.className).toBe('header-back-to-map');
    fireEvent.click(backButton);
    expect(onBackToMap).toHaveBeenCalledTimes(1);
  });
});
