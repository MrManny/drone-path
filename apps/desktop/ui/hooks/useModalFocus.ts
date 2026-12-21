'use client';

import { useLayoutEffect } from 'react';
import type { RefObject } from 'react';

import { enterModal, isTopModal } from '../lib/modalstack.js';
import { useLatestRef } from './useLatestRef.js';

// Everything a keyboard user can reach inside the panel; surfaces that manage
// their own roving focus (like menu rows) or inert credits opt out with tabindex="-1".
const FOCUSABLE =
  'a[href]:not([tabindex="-1"]), button:not([disabled]):not([tabindex="-1"]), input:not([disabled]):not([tabindex="-1"]), select:not([disabled]):not([tabindex="-1"]), textarea:not([disabled]):not([tabindex="-1"]), summary:not([tabindex="-1"]), [tabindex]:not([tabindex="-1"])';

/**
 * Modal focus for dialogs and overlays: focus moves in on open, returns to the
 * opener on close, and Tab wraps within the panel so focus cannot leave it.
 * When dialogs stack, only the topmost one traps Tab, and `onDismiss` lets
 * Escape close that one alone.
 */
export function useModalFocus(
  panelRef: RefObject<HTMLElement | null>,
  onDismiss?: () => void,
): void {
  const onDismissRef = useLatestRef(onDismiss);
  // Register on the modal stack and focus synchronously during commit so a
  // newly stacked dialog owns Tab/Escape immediately instead of leaving a
  // window where the dialog beneath still traps keyboard events.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const opener = document.activeElement as HTMLElement | null;
    const leaveModal = enterModal({ panel, dismiss: () => onDismissRef.current?.() });
    panel.focus();

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key !== 'Tab' || !isTopModal(panel)) return;
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const inside = active !== null && panel.contains(active) && active !== panel;
      if (e.shiftKey) {
        if (!inside || active === first) {
          e.preventDefault();
          (last ?? panel).focus();
        }
      } else if (!inside || active === last) {
        e.preventDefault();
        (first ?? panel).focus();
      }
    };

    // Listen on document so Tab stays trapped even when focus falls back to <body>.
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      leaveModal();
      opener?.focus();
    };
  }, [panelRef, onDismissRef]);
}
