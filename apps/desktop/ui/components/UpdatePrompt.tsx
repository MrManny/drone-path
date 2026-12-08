'use client';

import { RotateCw } from 'lucide-react';

import type { StructuredError } from '../../shared/errors.js';
import { useTranslation } from '../lib/i18n.js';
import { DialogShell } from './DialogShell.js';
import { Notice } from './Notice.js';
import { ProgressBar } from './ProgressBar.js';

interface UpdatePromptProps {
  restarting: boolean;
  /** Structured backend failure of a failed restart; null while none failed. */
  failure: StructuredError | null;
  onRestart: () => void;
  onLater: () => void;
}

function formatFailureDetails(failure: StructuredError): string {
  if (!failure.detail) return failure.code;
  if (failure.code === 'UPDATE_RESTART_FAILED' || failure.detail.startsWith(`${failure.code}:`)) {
    return failure.detail;
  }
  return `${failure.code}: ${failure.detail}`;
}

export function UpdatePrompt({ restarting, failure, onRestart, onLater }: UpdatePromptProps) {
  const t = useTranslation();
  return (
    <DialogShell
      title={t('updatePrompt.update')}
      onClose={onLater}
      blockedReason={restarting ? t('updatePrompt.busyClose') : undefined}
      closeOnBackdrop={!restarting}
    >
      {failure ? (
        <Notice tone="danger" details={formatFailureDetails(failure)}>
          {t('updatePrompt.restartFailure')}
        </Notice>
      ) : (
        <div className="dialog-status-row" role="status">
          <span className="dialog-status-badge" aria-hidden="true">
            <RotateCw size={18} />
          </span>
          <div className="dialog-status-copy">
            <p className="dialog-status-heading">{t('updatePrompt.readyHeading')}</p>
            <p className="dialog-status-desc">{t('updatePrompt.ready')}</p>
          </div>
        </div>
      )}
      <div className={restarting ? 'dialog-busy' : undefined}>
        {restarting ? <ProgressBar label={t('updatePrompt.restartProgress')} percent={null} /> : null}
        <p className="phase-status" role="status">
          {restarting ? t('updatePrompt.restarting') : ''}
        </p>
      </div>
      <div className="dialog-actions">
        <button type="button" className="dialog-ghost" onClick={onLater} disabled={restarting}>
          {t('updatePrompt.later')}
        </button>
        <button
          type="button"
          className="dialog-primary"
          onClick={onRestart}
          disabled={restarting}
        >
          {t('updatePrompt.restartNow')}
        </button>
      </div>
    </DialogShell>
  );
}
