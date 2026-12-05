// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ArchiveFilterRail } from '../../ui/components/ArchiveFilterRail.js';
import { DEFAULT_ARCHIVE_FILTERS } from '../../ui/lib/archivefilters.js';
import { mountDesktopStyles } from './stylesheet.js';

afterEach(cleanup);

describe('ArchiveFilterRail', () => {
  it('renders condensed controls and notifies on filter changes', () => {
    const onChange = vi.fn();
    const onClear = vi.fn();

    render(
      <ArchiveFilterRail
        filters={DEFAULT_ARCHIVE_FILTERS}
        durationLimitSec={300}
        activeCount={0}
        onChange={onChange}
        onClear={onClear}
      />,
    );

    expect(screen.getByRole('region', { name: 'Archive filters' })).toBeTruthy();
    expect(screen.getByRole('group', { name: 'Flight duration' })).toBeTruthy();

    const clearButton = screen.getByRole('button', { name: 'Clear all' });
    expect((clearButton as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Minimum flight duration'), { target: { value: '30' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_ARCHIVE_FILTERS, minDurationSec: 30 });

    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-01-01' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_ARCHIVE_FILTERS, fromDate: '2026-01-01' });

    fireEvent.change(screen.getByLabelText('Location or folder'), { target: { value: 'Alpine' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_ARCHIVE_FILTERS, location: 'Alpine' });

    fireEvent.change(screen.getByLabelText('GPS'), { target: { value: 'yes' } });
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_ARCHIVE_FILTERS, gps: 'yes' });

    fireEvent.click(screen.getByLabelText('Only in current map view'));
    expect(onChange).toHaveBeenLastCalledWith({ ...DEFAULT_ARCHIVE_FILTERS, inMapView: true });
  });

  it('shows date order alert when fromDate is after toDate and enables Clear all when active', () => {
    const onClear = vi.fn();

    render(
      <ArchiveFilterRail
        filters={{ ...DEFAULT_ARCHIVE_FILTERS, fromDate: '2026-05-10', toDate: '2026-05-01' }}
        durationLimitSec={120}
        activeCount={2}
        onChange={vi.fn()}
        onClear={onClear}
      />,
    );

    expect(screen.getByRole('alert').textContent).toContain('on or after the start date');
    const clearButton = screen.getByRole('button', { name: 'Clear all' });
    expect((clearButton as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(clearButton);
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('keeps the compact CSS layout contract for the filter rail and action bar', () => {
    const styleEl = mountDesktopStyles();
    try {
      const { container } = render(
        <div className="archive-clips-summary">
          <div className="archive-clips-actions">
            <input type="search" aria-label="Search filenames" />
            <button type="button" className="archive-filter-toggle">Filters</button>
          </div>
          <div className="archive-clips-view-actions">
            <select aria-label="Sort flights"><option value="oldest">Oldest first</option></select>
            <select aria-label="Group flights"><option value="date">By date</option></select>
          </div>
          <ArchiveFilterRail
            filters={DEFAULT_ARCHIVE_FILTERS}
            durationLimitSec={120}
            activeCount={0}
            onChange={vi.fn()}
            onClear={vi.fn()}
          />
        </div>,
      );

      const summary = container.querySelector('.archive-clips-summary') as HTMLElement;
      expect(getComputedStyle(summary).gridTemplateColumns).toBe('minmax(0px, 1fr)');

      const actions = container.querySelector('.archive-clips-actions') as HTMLElement;
      expect(getComputedStyle(actions).display).toBe('flex');
      expect(getComputedStyle(actions).flexWrap).toBe('nowrap');
      expect(getComputedStyle(actions).minWidth).toBe('0px');

      const viewActions = container.querySelector('.archive-clips-view-actions') as HTMLElement;
      expect(getComputedStyle(viewActions).display).toBe('grid');
      expect(getComputedStyle(viewActions).gridTemplateColumns).toBe('minmax(0px, 1fr) minmax(0px, 1fr)');
      expect(getComputedStyle(viewActions).minWidth).toBe('0px');

      const twoCol = container.querySelector('.archive-filter-row-2col') as HTMLElement;
      expect(getComputedStyle(twoCol).display).toBe('grid');

      const footer = container.querySelector('.archive-filter-footer') as HTMLElement;
      expect(getComputedStyle(footer).display).toBe('flex');
      expect(getComputedStyle(footer).justifyContent).toBe('space-between');
    } finally {
      styleEl.remove();
    }
  });
});
