'use client';

import { useTranslation } from '../lib/i18n.js';
import { X } from 'lucide-react';

interface DialogCloseProps {
  onClose: () => void;
  blockedReason?: string;
}

export function DialogClose({ onClose, blockedReason }: DialogCloseProps) {
  const t = useTranslation();
  return (
    <button
      type="button"
      className="dialog-close"
      aria-label={t('dialogClose.close')}
      title={blockedReason ?? t('dialogClose.close')}
      disabled={blockedReason !== undefined}
      onClick={onClose}
    >
      <X size={16} aria-hidden="true" />
    </button>
  );
}
