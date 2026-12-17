'use client';

import { useTranslation } from '../lib/i18n.js';
import { ConfirmDialog } from './ConfirmDialog.js';

export interface ConfirmReplaceDialogProps {
  path: string;
  onAnswer: (replace: boolean) => void;
}

export function ConfirmReplaceDialog({ path, onAnswer }: ConfirmReplaceDialogProps) {
  const t = useTranslation();
  return (
    <ConfirmDialog
      title={t('confirmReplace.title')}
      message={t('confirmReplace.message')}
      detailPath={path}
      confirmLabel={t('confirmReplace.action')}
      cancelLabel={t('confirmReplace.cancel')}
      confirmTone="danger"
      onConfirm={() => onAnswer(true)}
      onCancel={() => onAnswer(false)}
    />
  );
}
