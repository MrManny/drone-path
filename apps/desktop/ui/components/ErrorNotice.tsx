'use client';

import type { StructuredError } from '../../shared/errors.js';
import { useTranslation } from '../lib/i18n.js';
import { describeError } from '../lib/errortext.js';
import { Notice } from './Notice.js';
import type { NoticeAction } from './Notice.js';

interface ErrorNoticeProps {
  error: StructuredError;
  lead?: string;
  action?: NoticeAction;
  onDismiss?: () => void;
}

export function ErrorNotice({ error, lead, action, onDismiss }: ErrorNoticeProps) {
  const t = useTranslation();
  const { text, technical } = describeError(error, t);
  return (
    <Notice tone="danger" details={technical} action={action} onDismiss={onDismiss}>
      {`${lead ? `${lead} ` : ''}${text}`}
    </Notice>
  );
}
