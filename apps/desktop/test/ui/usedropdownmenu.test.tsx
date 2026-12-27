// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useDropdownMenu } from '../../ui/hooks/useDropdownMenu.js';
import type { DropdownMenuOptions } from '../../ui/hooks/useDropdownMenu.js';

afterEach(cleanup);

const ROWS = ['One', 'Two', 'Three'];

function Menu(props: Partial<DropdownMenuOptions>) {
  const menu = useDropdownMenu({ rowCount: ROWS.length, ...props });
  const returnRef = useRef<HTMLButtonElement | null>(null);
  return (
    <div>
      <button type="button" ref={returnRef} onClick={() => menu.openAt(0, returnRef.current)}>Elsewhere</button>
      <div ref={menu.rootRef}>
        <button
          type="button"
          ref={menu.triggerRef}
          onClick={() => (menu.open ? menu.close(true) : menu.openAt(0))}
          onKeyDown={(event) => menu.onTriggerKeyDown(event, 1)}
        >
          Trigger
        </button>
        {menu.open ? (
          <div role="menu" onKeyDown={menu.onMenuKeyDown}>
            {ROWS.map((label, index) => (
              <button key={label} type="button" role="menuitem" tabIndex={-1} ref={menu.rowRef(index)}>
                {label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

const trigger = () => screen.getByRole('button', { name: 'Trigger' });
const row = (name: string) => screen.getByRole('menuitem', { name });
const press = (key: string) => fireEvent.keyDown(document.activeElement as Element, { key });

describe('useDropdownMenu', () => {
  it.each([
    { key: 'ArrowDown', focused: 'Two' },
    { key: 'Enter', focused: 'Two' },
    { key: ' ', focused: 'Two' },
    { key: 'ArrowUp', focused: 'Three' },
  ])('opens from the trigger on $key and focuses $focused', ({ key, focused }) => {
    render(<Menu />);
    fireEvent.keyDown(trigger(), { key });
    expect(document.activeElement).toBe(row(focused));
  });

  it('wraps arrows and jumps with Home and End', () => {
    render(<Menu />);
    fireEvent.click(trigger());
    for (const [key, focused] of [
      ['ArrowUp', 'Three'],
      ['ArrowDown', 'One'],
      ['ArrowDown', 'Two'],
      ['End', 'Three'],
      ['Home', 'One'],
    ] as const) {
      press(key);
      expect(document.activeElement).toBe(row(focused));
    }
  });

  it('closes on Escape and returns focus to the trigger', () => {
    render(<Menu />);
    fireEvent.click(trigger());
    press('Escape');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger());
  });

  it('returns focus to the element the menu was opened from', () => {
    render(<Menu />);
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
    fireEvent.click(elsewhere);
    press('Escape');
    expect(document.activeElement).toBe(elsewhere);
  });

  it('lets a custom Escape handler keep the menu open', () => {
    const onEscape = vi.fn();
    render(<Menu onEscape={onEscape} />);
    fireEvent.click(trigger());
    press('Escape');
    expect(onEscape).toHaveBeenCalledOnce();
    expect(screen.getByRole('menu')).toBeTruthy();
  });

  it('activates the active row on Enter and Space only when asked to', () => {
    const onActivate = vi.fn();
    render(<Menu onActivate={onActivate} />);
    fireEvent.click(trigger());
    press('ArrowDown');
    expect(press('Enter')).toBe(false);
    press(' ');
    expect(onActivate.mock.calls).toEqual([[1], [1]]);
    cleanup();

    render(<Menu />);
    fireEvent.click(trigger());
    expect(press('Enter')).toBe(true);
  });

  it.each([
    { how: 'Tab', close: () => press('Tab') },
    { how: 'an outside press', close: () => fireEvent.mouseDown(document.body) },
  ])('closes on $how without moving focus back and reports it', ({ close }) => {
    const onClose = vi.fn();
    render(<Menu onClose={onClose} />);
    fireEvent.click(trigger());
    close();
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onClose).toHaveBeenCalledOnce();
    expect(document.activeElement).not.toBe(trigger());
  });

  it('stays open for presses inside the menu root', () => {
    render(<Menu />);
    fireEvent.click(trigger());
    fireEvent.mouseDown(row('Two'));
    expect(screen.getByRole('menu')).toBeTruthy();
  });
});
