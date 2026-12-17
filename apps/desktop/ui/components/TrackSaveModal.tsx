'use client';

import { Check } from 'lucide-react';

import { useTranslation } from '../lib/i18n.js';

import type { TrackSavePhase } from '../lib/tracksave.js';
import { trackPhaseText } from '../lib/tracksave.js';
import { DialogShell } from './DialogShell.js';
import { ErrorNotice } from './ErrorNotice.js';
import { ExportDoneActions } from './ExportDoneActions.js';
import { ProgressBar } from './ProgressBar.js';

export interface TrackSaveModalProps {
  phase: TrackSavePhase;
  dismissible: boolean;
  onReveal: () => void;
  onRetry: () => void;
  onClose: () => void;
}

export function TrackSaveModal({
  phase,
  dismissible,
  onReveal,
  onRetry,
  onClose,
}: TrackSaveModalProps) {
  const t = useTranslation();

  return (
    <DialogShell
      title={t('trackSaveModal.exportTelemetry')}
      onClose={onClose}
      closeOnBackdrop={dismissible}
      blockedReason={dismissible ? undefined : t('trackSaveModal.busyClose')}
      focusKey={phase.kind}
    >
      <div>
        {phase.kind === 'done' && phase.error ? <ErrorNotice error={phase.error} /> : null}

        <div className={phase.kind === 'done' ? 'dialog-status-row' : undefined}>
          {phase.kind === 'done' ? (
            <span className="dialog-status-badge" aria-hidden="true">
              <Check size={18} />
            </span>
          ) : null}
          <div className={phase.kind === 'done' ? 'dialog-status-copy' : undefined}>
            {phase.kind === 'saving' ? (
              <ProgressBar label={t('trackSaveModal.telemetryExportProgress')} percent={null} />
            ) : null}
            <p
              className={phase.kind === 'done' ? 'phase-status dialog-status-heading' : 'phase-status'}
              role="status"
            >
              {trackPhaseText(phase, t)}
            </p>
            {phase.kind === 'done' ? (
              <p className="dialog-status-desc">{t('trackSaveModal.savedToFolder')}</p>
            ) : null}
          </div>
        </div>

        {phase.kind === 'done' ? (
          <p className="export-path dialog-path-box" title={phase.path}>
            {phase.path}
          </p>
        ) : null}

        {phase.kind === 'error' ? <ErrorNotice error={phase.error} /> : null}

        <div className="dialog-actions">
          {phase.kind === 'saving' ? (
            <button type="button" className="dialog-primary" disabled>
              {t('exportDone.revealInFolder')}
            </button>
          ) : null}
          {phase.kind === 'done' ? <ExportDoneActions onReveal={onReveal} /> : null}
          {phase.kind === 'error' ? (
            <button type="button" className="dialog-primary" data-phase-focus onClick={onRetry}>
              {t('trackSaveModal.tryAgain')}
            </button>
          ) : null}
        </div>
      </div>
    </DialogShell>
  );
}
