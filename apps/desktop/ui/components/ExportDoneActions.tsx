'use client';

import type { ReactNode } from 'react';

import { useTranslation } from '../lib/i18n.js';

export interface ExportDoneActionsProps {
  onReveal: () => void;
  /** Secondary actions placed before the primary reveal. */
  children?: ReactNode;
}

// Finished exports end on the output itself; dismissal stays with the header
// Close so every export dialog shares one done footer.
export function ExportDoneActions({ onReveal, children }: ExportDoneActionsProps) {
  const t = useTranslation();
  return (
    <>
      {children}
      <button type="button" className="dialog-primary" data-phase-focus onClick={onReveal}>
        {t('exportDone.revealInFolder')}
      </button>
    </>
  );
}
