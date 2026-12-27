// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ArchiveEmptyState } from '../../ui/components/ArchiveEmptyState.js';

afterEach(cleanup);

function renderEmptyState(overrides: Partial<Parameters<typeof ArchiveEmptyState>[0]> = {}) {
  const props = {
    hasFolders: true,
    isFiltered: false,
    hasSearch: false,
    hasTagHints: false,
    scanning: false,
    opening: false,
    onOpen: vi.fn(),
    onOpenFolder: vi.fn(),
    onRescan: vi.fn(),
    onResetFilters: vi.fn(),
    ...overrides,
  };
  const { container } = render(<ArchiveEmptyState {...props} />);
  return { container, props };
}

describe('ArchiveEmptyState', () => {
  it('offers to add a folder or open a single file on first run', () => {
    const { props } = renderEmptyState({ hasFolders: false });
    expect(screen.getByRole('heading', { name: 'Start your flight archive' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Add folder…' }));
    fireEvent.click(screen.getByRole('button', { name: 'Open file…' }));
    expect(props.onOpenFolder).toHaveBeenCalledTimes(1);
    expect(props.onOpen).toHaveBeenCalledTimes(1);
  });

  it.each([
    { name: 'filters', hasSearch: false, hasTagHints: false, message: 'No flights match your filters.' },
    { name: 'a filename search', hasSearch: true, hasTagHints: false, message: 'No filenames match your search.' },
    { name: 'a tag search', hasSearch: true, hasTagHints: true, message: 'No recordings match your search.' },
  ])('explains empty results for $name and clears them', ({ hasSearch, hasTagHints, message }) => {
    const { props } = renderEmptyState({ isFiltered: true, hasSearch, hasTagHints });
    expect(screen.getByText(message)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(props.onResetFilters).toHaveBeenCalledTimes(1);
  });

  it('offers to add a folder or rescan when the watched folders hold no recordings', () => {
    const { props } = renderEmptyState();
    fireEvent.click(screen.getByRole('button', { name: 'Rescan' }));
    expect(props.onRescan).toHaveBeenCalledTimes(1);
  });

  it('stays hidden while the first scan of unfiltered folders runs', () => {
    const { container } = renderEmptyState({ scanning: true });
    expect(container.childElementCount).toBe(0);
  });
});
