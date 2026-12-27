'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { Dispatch, KeyboardEvent, RefObject, SetStateAction } from 'react';

import { useLatestRef } from './useLatestRef.js';

export interface DropdownMenuOptions {
  /** Number of rows currently rendered in the menu. */
  rowCount: number;
  /** Runs Enter/Space on the active row; without it the focused row's native click handles them. */
  onActivate?: (index: number) => void;
  /** Replaces the default Escape (close and restore focus), e.g. to leave a nested row set. */
  onEscape?: () => void;
  /** Runs whenever the menu closes. */
  onClose?: () => void;
  /** Changes when the menu swaps its rows, so the active row regains focus even at the same index. */
  rowsKey?: unknown;
}

export interface DropdownMenu {
  open: boolean;
  active: number;
  setActive: Dispatch<SetStateAction<number>>;
  /** Opens with `index` active; Escape later returns focus to `returnFocusTo`, else the trigger. */
  openAt: (index: number, returnFocusTo?: HTMLElement | null) => void;
  close: (restoreFocus: boolean) => void;
  /** Wraps the trigger and the menu; presses outside it close the menu. */
  rootRef: RefObject<HTMLDivElement | null>;
  triggerRef: RefObject<HTMLButtonElement | null>;
  rowRef: (index: number) => (node: HTMLButtonElement | null) => void;
  /** ArrowDown/Enter/Space open at `initial`, ArrowUp opens at the last row. */
  onTriggerKeyDown: (event: KeyboardEvent<HTMLElement>, initial?: number) => void;
  onMenuKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
}

/** Roving-focus popup menu: focus follows the active row, arrows wrap, and Tab or an outside press closes it. */
export function useDropdownMenu(options: DropdownMenuOptions): DropdownMenu {
  const { rowCount, rowsKey } = options;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const returnRef = useRef<HTMLElement | null>(null);
  const optionsRef = useLatestRef(options);

  const close = useCallback((restoreFocus: boolean) => {
    setOpen(false);
    optionsRef.current.onClose?.();
    if (restoreFocus) (returnRef.current ?? triggerRef.current)?.focus();
  }, [optionsRef]);

  const openAt = useCallback((index: number, returnFocusTo: HTMLElement | null = null) => {
    returnRef.current = returnFocusTo;
    setActive(index);
    setOpen(true);
  }, []);

  useEffect(() => {
    if (open) rowRefs.current[active]?.focus();
  }, [open, active, rowsKey]);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close(false);
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [open, close]);

  function rowRef(index: number) {
    return (node: HTMLButtonElement | null) => {
      rowRefs.current[index] = node;
    };
  }

  function onTriggerKeyDown(event: KeyboardEvent<HTMLElement>, initial = 0) {
    if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') openAt(initial);
    else if (event.key === 'ArrowUp') openAt(rowCount - 1);
    else return;
    event.preventDefault();
  }

  function onMenuKeyDown(event: KeyboardEvent<HTMLElement>) {
    const last = rowCount - 1;
    const { onActivate, onEscape } = optionsRef.current;
    switch (event.key) {
      case 'ArrowDown':
        setActive((index) => (index >= last ? 0 : index + 1));
        break;
      case 'ArrowUp':
        setActive((index) => (index <= 0 ? last : index - 1));
        break;
      case 'Home':
        setActive(0);
        break;
      case 'End':
        setActive(last);
        break;
      case 'Escape':
        if (onEscape) onEscape();
        else close(true);
        break;
      case 'Enter':
      case ' ':
        if (!onActivate) return;
        onActivate(active);
        break;
      case 'Tab':
        close(false);
        return;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  }

  return { open, active, setActive, openAt, close, rootRef, triggerRef, rowRef, onTriggerKeyDown, onMenuKeyDown };
}
