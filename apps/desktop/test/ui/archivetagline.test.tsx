// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ArchiveTagLine } from '../../ui/components/ArchiveTagLine.js';
import { installResizeObserverStub } from './harness.js';

let available: number;
let observers: ReturnType<typeof installResizeObserverStub>;

beforeEach(() => {
  available = 180;
  observers = installResizeObserverStub();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.matches('.archive-tag-line')) return { width: available } as DOMRect;
    if (this.matches('.archive-tag-line-measure > button')) return { width: 42 } as DOMRect;
    return { width: Number(this.firstElementChild?.getAttribute('data-width')) } as DOMRect;
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function renderTags(onParentClick = vi.fn()) {
  return render(
    <div onClick={onParentClick}>
      <ArchiveTagLine label="Tags">
        <button data-width="40">Castle</button>
        <button data-width="80">Golden hour</button>
        <button data-width="110">Location scout</button>
      </ArchiveTagLine>
    </div>,
  );
}

describe('ArchiveTagLine', () => {
  it('reserves room for a trailing toggle and expands and collapses without activating its parent', () => {
    const onParentClick = vi.fn();
    renderTags(onParentClick);
    const toggle = screen.getByRole('button', { name: '+1 more' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByRole('button', { name: 'Golden hour' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Location scout' })).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Show less' })).toBe(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'Location scout' })).toBeTruthy();
    fireEvent.click(toggle);
    expect(screen.queryByRole('button', { name: 'Location scout' })).toBeNull();
    expect(onParentClick).not.toHaveBeenCalled();
  });

  it('recomputes the hidden count as the row resizes and omits the toggle when everything fits', () => {
    renderTags();
    function resize(width: number) {
      available = width;
      act(() => observers[0].cb([], {} as ResizeObserver));
    }
    resize(100);
    expect(screen.getByRole('button', { name: '+2 more' })).toBeTruthy();
    resize(300);
    expect(screen.getAllByRole('button')).toHaveLength(3);
    expect(screen.queryByRole('button', { expanded: false })).toBeNull();
  });

  it('re-measures only when the tag set changes, not on every parent render', () => {
    const chips = (names: string[]) => names.map((name) => <button key={name} data-width="40">{name}</button>);
    const { rerender } = render(<ArchiveTagLine label="Tags">{chips(['Castle', 'Lake'])}</ArchiveTagLine>);
    rerender(<ArchiveTagLine label="Tags">{chips(['Castle', 'Lake'])}</ArchiveTagLine>);
    expect(observers).toHaveLength(1);
    expect(observers[0].disconnected).toBe(false);
    rerender(<ArchiveTagLine label="Tags">{chips(['Castle', 'Lake', 'Sunset'])}</ArchiveTagLine>);
    expect(observers).toHaveLength(2);
    expect(observers[0].disconnected).toBe(true);
  });
});
